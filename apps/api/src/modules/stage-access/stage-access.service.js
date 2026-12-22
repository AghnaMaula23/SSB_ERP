const prisma = require('../../config/database.js');
const { httpError } = require('../../utils/error.js');
const { claimTransition } = require('../../utils/status-transition.js');
const { shapeActor, ACTOR_SELECT } = require('../../utils/shape.js');
const { CLOSED_STATUSES } = require('../project/context-lock.js');

// ============================================================
// AKSES TAHAPAN ADMIN (21 Des 2026, menggantikan project-change).
// Data lapangan milik Divisi Lapangan. Admin mengajukan akses ke SATU tahapan;
// Lapangan (siapa saja — tidak ada penugasan user ke project) menyetujui/menolak/
// mencabut. Selama akses aktif, Admin menulis LANGSUNG data lapangan tahapan itu
// atas namanya sendiri (dijaga stage-access.guard.js). Aktif = `approved` DAN
// tahapan belum ditutup — penutupan tidak mengubah baris ini, aktifnya diturunkan.
// ============================================================

const REQUEST_PERMISSION = 'stage-access:request';
const APPROVE_PERMISSION = 'stage-access:approve';
const STATUSES = ['requested', 'approved', 'rejected', 'cancelled', 'revoked'];

const INCLUDE = {
  subProject: {
    select: {
      id: true, subProjectType: true, status: true,
      constructionProject: { select: { id: true, projectCode: true, projectName: true } },
    },
  },
  user: { select: ACTOR_SELECT },
  decidedByUser: { select: ACTOR_SELECT },
  revokedByUser: { select: ACTOR_SELECT },
};

const isStageOpen = (subProject) => !CLOSED_STATUSES.includes(subProject.status);

const shape = (row) => ({
  id: row.id,
  subProjectId: row.subProjectId,
  subProject: row.subProject,
  status: row.status,
  // Turunan: akses yang disetujui berhenti berlaku begitu tahapannya ditutup
  isActive: row.status === 'approved' && isStageOpen(row.subProject),
  requestedBy: shapeActor(row.user),
  requestedAt: row.requestedAt,
  requestNotes: row.requestNotes,
  decidedBy: shapeActor(row.decidedByUser),
  decidedAt: row.decidedAt,
  decisionNotes: row.decisionNotes,
  revokedBy: shapeActor(row.revokedByUser),
  revokedAt: row.revokedAt,
  revokeReason: row.revokeReason,
});

/** Dipakai guard: apakah user memegang akses aktif ke tahapan ini. */
const hasActiveGrant = async (userId, subProjectId) => Boolean(await prisma.subProjectAccessGrant.findFirst({
  where: { userId, subProjectId, status: 'approved', subProject: { status: { notIn: CLOSED_STATUSES } } },
  select: { id: true },
}));

const canDecide = (user) => user.permissions.includes(APPROVE_PERMISSION);

/** Penyetuju & pembaca lain melihat semua; pengaju (Admin) hanya miliknya sendiri. */
const visibilityWhere = (user) => (canDecide(user) || !user.permissions.includes(REQUEST_PERMISSION)
  ? {}
  : { userId: user.id });

const list = async (user, { page, limit, status, subProjectId, constructionProjectId, mine }) => {
  const where = {
    ...visibilityWhere(user),
    ...(mine && { userId: user.id }),
    ...(status && { status }),
    ...(subProjectId && { subProjectId }),
    ...(constructionProjectId && { subProject: { constructionProjectId } }),
  };
  const [rows, total] = await Promise.all([
    prisma.subProjectAccessGrant.findMany({
      where,
      include: INCLUDE,
      // Menunggu: antrean, terlama dulu. Selebihnya terbaru dulu.
      orderBy: status === 'requested' ? [{ requestedAt: 'asc' }, { id: 'asc' }] : [{ requestedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.subProjectAccessGrant.count({ where }),
  ]);
  return { data: rows.map(shape), total, page, limit };
};

const findOrFail = async (id, user, client = prisma) => {
  const row = await client.subProjectAccessGrant.findFirst({ where: { id, ...(user && visibilityWhere(user)) }, include: INCLUDE });
  if (!row) throw httpError('Pengajuan akses tahapan tidak ditemukan', 404);
  return row;
};

const detail = async (user, id) => shape(await findOrFail(id, user));

const assertStageOpen = (subProject) => {
  if (!isStageOpen(subProject)) {
    throw httpError(`Tahapan berstatus "${subProject.status}" — akses tidak bisa diajukan atau disetujui`, 409);
  }
};

const request = async (user, { subProjectId, notes }) => {
  const created = await prisma.$transaction(async (tx) => {
    // FOR SHARE: penutupan tahapan (FOR UPDATE) menunggu, jadi tidak lahir akses di tahapan yang baru ditutup
    const [stage] = await tx.$queryRaw`SELECT id, status::text FROM sub_projects WHERE id = ${subProjectId} FOR SHARE`;
    if (!stage) throw httpError('Tahapan tidak ditemukan', 404);
    assertStageOpen(stage);
    const live = await tx.subProjectAccessGrant.findFirst({
      where: { subProjectId, userId: user.id, status: { in: ['requested', 'approved'] } },
      select: { status: true },
    });
    if (live) {
      throw httpError(live.status === 'approved'
        ? 'Anda sudah memegang akses ke tahapan ini'
        : 'Pengajuan akses ke tahapan ini masih menunggu keputusan Lapangan', 409);
    }
    // Partial unique index sub_project_access_grants_live_key menjaga pengajuan bersamaan
    return tx.subProjectAccessGrant.create({
      data: { subProjectId, userId: user.id, requestNotes: notes?.trim() || null },
      select: { id: true },
    });
  });
  return detail(user, created.id);
};

const decide = async (id, user, nextStatus, notes) => {
  const row = await findOrFail(id);
  if (row.status !== 'requested') throw httpError(`Pengajuan ini sudah berstatus "${row.status}"`, 409);
  if (row.userId === user.id) throw httpError('Pengaju tidak boleh memutuskan pengajuannya sendiri', 403);
  if (nextStatus === 'approved') assertStageOpen(row.subProject);
  await prisma.$transaction(async (tx) => {
    if (nextStatus === 'approved') {
      const [stage] = await tx.$queryRaw`SELECT status::text FROM sub_projects WHERE id = ${row.subProjectId} FOR SHARE`;
      assertStageOpen(stage);
    }
    await claimTransition(tx.subProjectAccessGrant, { id, status: 'requested' },
      { status: nextStatus, decidedBy: user.id, decidedAt: new Date(), decisionNotes: notes?.trim() || null });
  });
  return detail(user, id);
};

const approve = (id, user, notes) => decide(id, user, 'approved', notes);
const reject = (id, user, notes) => decide(id, user, 'rejected', notes);

/** Pengaju menarik pengajuannya sendiri selama masih menunggu. */
const cancel = async (id, user) => {
  const row = await findOrFail(id, user);
  if (row.userId !== user.id) throw httpError('Hanya pengaju yang boleh membatalkan pengajuan ini', 403);
  if (row.status !== 'requested') throw httpError(`Pengajuan ini sudah berstatus "${row.status}"`, 409);
  await claimTransition(prisma.subProjectAccessGrant, { id, status: 'requested' }, { status: 'cancelled' });
  return detail(user, id);
};

/** Lapangan mencabut, atau pemegang melepas aksesnya sendiri. Alasan wajib. */
const revoke = async (id, user, reason) => {
  const row = await findOrFail(id, user);
  if (!canDecide(user) && row.userId !== user.id) throw httpError('Hanya Divisi Lapangan atau pemegang akses yang boleh mencabut akses ini', 403);
  if (row.status !== 'approved') throw httpError(`Hanya akses yang disetujui yang bisa dicabut (status: "${row.status}")`, 409);
  await claimTransition(prisma.subProjectAccessGrant, { id, status: 'approved' },
    { status: 'revoked', revokedBy: user.id, revokedAt: new Date(), revokeReason: reason.trim() });
  return detail(user, id);
};

module.exports = {
  REQUEST_PERMISSION, APPROVE_PERMISSION, STATUSES,
  hasActiveGrant, list, detail, request, approve, reject, cancel, revoke,
};
