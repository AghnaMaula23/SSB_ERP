const prisma = require('../../config/database.js');
const { httpError } = require('../../utils/error.js');
const { nextDocumentNumber } = require('../../utils/document-number.js');
const { claimTransition } = require('../../utils/status-transition.js');
const { mapPrismaError } = require('../../middleware/error.js');
const registry = require('./project-change.registry.js');

/**
 * Approval Center Lapangan — pengajuan perubahan data project oleh Admin.
 *
 * Alur: route tulis yang terdaftar di registry → pemegang `project-change:request`
 * tidak menulis langsung, isi request (params + body yang SUDAH lolos validator)
 * disimpan sebagai pengajuan `pending` → Lapangan menyetujui → handler route yang
 * sama dijalankan ulang dengan Lapangan sebagai pelaku. Data yang lahir tercatat
 * atas nama penyetuju (penanggung jawab realisasi lapangan); pengajunya tersimpan
 * di pengajuan ini.
 *
 * Kalau handler menolak saat disetujui (data sudah berubah, tanggal sudah dicatat,
 * tahapan sudah selesai, dst.), pengajuan TETAP pending dengan `lastError`, supaya
 * Lapangan bisa menolaknya dengan alasan atau Admin membatalkan & mengajukan ulang.
 */

const REQUEST_PERMISSION = 'project-change:request';
const APPROVE_PERMISSION = 'project-change:approve';
const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

const USER_SELECT = { select: { id: true, fullName: true, username: true } };
const INCLUDE = { requestedByUser: USER_SELECT, decidedByUser: USER_SELECT };

const shape = (row) => ({
  id: row.id,
  requestCode: row.requestCode,
  operation: row.operation,
  operationLabel: registry.OPERATIONS[row.operation]?.label || row.operation,
  actionType: row.actionType,
  status: row.status,
  projectKind: row.projectKind,
  constructionProjectId: row.constructionProjectId,
  externalRentalProjectId: row.externalRentalProjectId,
  externalSupplyProjectId: row.externalSupplyProjectId,
  subProjectId: row.subProjectId,
  title: row.title,
  contextLabel: row.contextLabel,
  requestParams: row.requestParams,
  requestBody: row.requestBody,
  beforeData: row.beforeData,
  resultData: row.resultData,
  requestNotes: row.requestNotes,
  requestedBy: row.requestedByUser ? { id: row.requestedByUser.id, fullName: row.requestedByUser.fullName } : { id: row.requestedBy },
  requestedAt: row.requestedAt,
  decidedBy: row.decidedByUser ? { id: row.decidedByUser.id, fullName: row.decidedByUser.fullName } : null,
  decidedAt: row.decidedAt,
  decisionNotes: row.decisionNotes,
  lastError: row.lastError,
});

// ------------------------------------------------------------
// Mengajukan
// ------------------------------------------------------------

/** Dipanggil wrapper route saat pemegang `project-change:request` menulis. */
async function propose(opKey, req) {
  const op = registry.operation(opKey);
  const ctx = await op.resolve(req);
  const body = { ...(req.body || {}) };
  // Catatan pengaju untuk Lapangan — bukan bagian payload route aslinya
  const requestNotes = typeof req.get === 'function' ? (req.get('x-change-notes') || null) : null;

  const row = await prisma.$transaction(async (tx) => {
    const requestCode = await nextDocumentNumber(tx, 'PCR');
    return tx.projectChangeRequest.create({
      data: {
        requestCode,
        operation: opKey,
        actionType: op.action,
        projectKind: ctx.projectKind || req.projectKind || null,
        constructionProjectId: ctx.constructionProjectId ?? null,
        externalRentalProjectId: ctx.externalRentalProjectId ?? null,
        externalSupplyProjectId: ctx.externalSupplyProjectId ?? null,
        subProjectId: ctx.subProjectId ?? null,
        title: String(ctx.title || op.label).slice(0, 255),
        contextLabel: ctx.contextLabel ? String(ctx.contextLabel).slice(0, 255) : null,
        requestParams: registry.toPlain({ ...req.params, ...(req.projectKind && { projectKind: req.projectKind }) }) || {},
        requestBody: registry.toPlain(body) || {},
        beforeData: registry.toPlain(ctx.before),
        requestNotes: requestNotes ? decodeURIComponent(requestNotes).slice(0, 2000) : null,
        requestedBy: req.user.id,
      },
      include: INCLUDE,
    });
  });
  return shape(row);
}

// ------------------------------------------------------------
// Membaca
// ------------------------------------------------------------

const canDecide = (user) => user.permissions.includes(APPROVE_PERMISSION);

/** Penyetuju & pemantau melihat semua; pengaju (Admin) hanya pengajuannya sendiri. */
const visibilityWhere = (user) => (canDecide(user) || !user.permissions.includes(REQUEST_PERMISSION)
  ? {}
  : { requestedBy: user.id });

async function list(user, { page, limit, status, search, constructionProjectId, subProjectId, mine }) {
  const where = {
    ...visibilityWhere(user),
    ...(mine && { requestedBy: user.id }),
    ...(status && { status }),
    ...(constructionProjectId && { constructionProjectId }),
    ...(subProjectId && { subProjectId }),
    ...(search && {
      OR: [
        { requestCode: { contains: search, mode: 'insensitive' } },
        { title: { contains: search, mode: 'insensitive' } },
        { contextLabel: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };
  const [rows, total, pendingCount] = await Promise.all([
    prisma.projectChangeRequest.findMany({
      where,
      include: INCLUDE,
      // Menunggu: yang paling lama dulu (antrean). Selebihnya: terbaru dulu.
      orderBy: status === 'pending' ? [{ requestedAt: 'asc' }, { id: 'asc' }] : [{ requestedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.projectChangeRequest.count({ where }),
    prisma.projectChangeRequest.count({ where: { ...visibilityWhere(user), status: 'pending' } }),
  ]);
  return { data: rows.map(shape), total, page, limit, summary: { pendingCount } };
}

async function detail(user, id) {
  const row = await prisma.projectChangeRequest.findFirst({ where: { id, ...visibilityWhere(user) }, include: INCLUDE });
  if (!row) throw httpError('Pengajuan perubahan tidak ditemukan', 404);
  return shape(row);
}

async function summary(user) {
  const pendingCount = await prisma.projectChangeRequest.count({ where: { ...visibilityWhere(user), status: 'pending' } });
  return { pendingCount, canDecide: canDecide(user), canRequest: user.permissions.includes(REQUEST_PERMISSION) };
}

// ------------------------------------------------------------
// Memutuskan
// ------------------------------------------------------------

/**
 * Jalankan handler route dengan req/res tiruan. Validator route sudah berjalan
 * saat diajukan (isi body yang disimpan adalah hasil sanitasinya).
 */
const replay = (handler, row, user) => new Promise((resolve, reject) => {
  const { projectKind, ...params } = row.requestParams || {};
  const req = {
    params,
    body: JSON.parse(JSON.stringify(row.requestBody || {})),
    query: {},
    user,
    projectKind,
    method: 'REPLAY',
    headers: {},
    get: () => undefined,
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(payload) { resolve({ statusCode: this.statusCode, payload }); return this; },
    send(payload) { resolve({ statusCode: this.statusCode, payload }); return this; },
    end() { resolve({ statusCode: this.statusCode, payload: null }); return this; },
  };
  Promise.resolve(handler(req, res, (err) => reject(err || new Error('Handler berhenti tanpa jawaban'))))
    .catch(reject);
});

const errorMessage = (err) => {
  const mapped = mapPrismaError(err);
  if (mapped) return { message: mapped.message, statusCode: mapped.statusCode };
  if (err.statusCode && err.statusCode < 500) return { message: err.message, statusCode: err.statusCode };
  return { message: 'Terjadi kesalahan di server saat menerapkan perubahan', statusCode: 500 };
};

async function loadPending(id, user) {
  const row = await prisma.projectChangeRequest.findUnique({ where: { id } });
  if (!row) throw httpError('Pengajuan perubahan tidak ditemukan', 404);
  if (row.status !== 'pending') throw httpError(`Pengajuan ini sudah berstatus "${row.status}"`, 409);
  if (row.requestedBy === user.id) throw httpError('Pengaju tidak boleh memutuskan pengajuannya sendiri', 403);
  return row;
}

async function approve(id, user, notes) {
  const row = await loadPending(id, user);
  const handler = registry.handlerFor(row.operation);
  if (!handler) throw httpError(`Operasi "${row.operation}" tidak lagi didukung — tolak pengajuan ini`, 409);

  // Kunci dulu (pending → approved) supaya dua penyetuju tidak menjalankannya dua kali
  const decidedAt = new Date();
  await claimTransition(prisma.projectChangeRequest, { id, status: 'pending' },
    { status: 'approved', decidedBy: user.id, decidedAt, decisionNotes: notes || null, lastError: null });

  try {
    const { statusCode, payload } = await replay(handler, row, user);
    if (statusCode >= 400) throw Object.assign(new Error(payload?.message || 'Perubahan ditolak sistem'), { statusCode });
    const updated = await prisma.projectChangeRequest.update({
      where: { id },
      data: { resultData: registry.toPlain({ message: payload?.message || null, data: payload?.data ?? null }) },
      include: INCLUDE,
    });
    return shape(updated);
  } catch (err) {
    const { message, statusCode } = errorMessage(err);
    // Kembalikan ke antrean, simpan alasannya untuk ditampilkan
    await prisma.projectChangeRequest.update({
      where: { id },
      data: { status: 'pending', decidedBy: null, decidedAt: null, decisionNotes: null, lastError: message },
    });
    throw httpError(`Perubahan tidak bisa diterapkan: ${message}`, statusCode >= 500 ? 500 : 409);
  }
}

async function reject(id, user, notes) {
  await loadPending(id, user);
  await claimTransition(prisma.projectChangeRequest, { id, status: 'pending' },
    { status: 'rejected', decidedBy: user.id, decidedAt: new Date(), decisionNotes: notes });
  return detail(user, id);
}

/** Pengaju menarik pengajuannya sendiri selama masih menunggu. */
async function cancel(id, user) {
  const row = await prisma.projectChangeRequest.findUnique({ where: { id } });
  if (!row) throw httpError('Pengajuan perubahan tidak ditemukan', 404);
  if (row.requestedBy !== user.id) throw httpError('Hanya pengaju yang boleh membatalkan pengajuan ini', 403);
  if (row.status !== 'pending') throw httpError(`Pengajuan ini sudah berstatus "${row.status}"`, 409);
  await claimTransition(prisma.projectChangeRequest, { id, status: 'pending' },
    { status: 'cancelled', decidedBy: user.id, decidedAt: new Date() });
  return detail(user, id);
}

module.exports = {
  REQUEST_PERMISSION, APPROVE_PERMISSION, STATUSES,
  propose, list, detail, summary, approve, reject, cancel,
};
