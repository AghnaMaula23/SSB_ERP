const prisma = require('../../config/database.js');
const { httpError } = require('../../utils/error.js');

/**
 * Daftar perubahan data project yang Admin AJUKAN (bukan langsung tulis) ke
 * Divisi Lapangan. Satu entri = satu route tulis yang sudah ada.
 *
 * - `permission`: permission route aslinya. Pemegangnya (mis. Lapangan) tetap
 *   menulis langsung; pemegang `project-change:request` (Admin) masuk antrean.
 * - `resolve(req)`: konteks untuk tampilan & filter — project/tahapan, judul, dan
 *   `before` (data saat diajukan) untuk ubah/hapus. Sekaligus memastikan data yang
 *   mau diubah masih ada (404 saat mengajukan, bukan saat disetujui).
 *
 * Handler route didaftarkan lewat `register()` saat file route dimuat, jadi saat
 * disetujui pengajuannya dijalankan ulang lewat handler yang SAMA persis.
 */

const STAGE_LABEL = { galian: 'Galian', timbunan: 'Timbunan', line_clearing: 'Line Clearing', aspal: 'Aspal' };
const MOVEMENT_LABEL = { used: 'pemakaian', adjustment_in: 'koreksi masuk', adjustment_out: 'koreksi keluar' };
const KIND_LABEL = { construction: 'Konstruksi', 'external-rental': 'Rental', 'external-supply': 'Supply' };

const toPlain = (value) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));

const notFound = (what) => httpError(`${what} tidak ditemukan`, 404);

// ------------------------------------------------------------
// Pembaca konteks
// ------------------------------------------------------------

const projectLabel = (code, name) => [code, name].filter(Boolean).join(' · ');

async function constructionCtx(projectId) {
  const row = await prisma.constructionProject.findUnique({ where: { id: Number(projectId) }, select: { id: true, projectCode: true, projectName: true } });
  if (!row) throw notFound('Project');
  return { projectKind: 'construction', constructionProjectId: row.id, contextLabel: projectLabel(row.projectCode, row.projectName) };
}

async function subProjectCtx(subProjectId) {
  const row = await prisma.subProject.findUnique({
    where: { id: Number(subProjectId) },
    select: { id: true, subProjectType: true, constructionProject: { select: { id: true, projectCode: true, projectName: true } } },
  });
  if (!row) throw notFound('Tahapan');
  const project = row.constructionProject;
  return {
    projectKind: 'construction',
    constructionProjectId: project.id,
    subProjectId: row.id,
    contextLabel: `${projectLabel(project.projectCode, project.projectName)} › ${STAGE_LABEL[row.subProjectType] || row.subProjectType}`,
  };
}

async function anyProjectCtx(kind, id) {
  if (kind === 'construction') return constructionCtx(id);
  if (kind === 'external-rental') {
    const row = await prisma.externalRentalProject.findUnique({ where: { id: Number(id) }, select: { id: true, rentalProjectCode: true, rentalProjectName: true } });
    if (!row) throw notFound('Project rental');
    return { projectKind: kind, externalRentalProjectId: row.id, contextLabel: projectLabel(row.rentalProjectCode, row.rentalProjectName) };
  }
  const row = await prisma.externalSupplyProject.findUnique({ where: { id: Number(id) }, select: { id: true, supplyProjectCode: true, supplyProjectName: true } });
  if (!row) throw notFound('Project supply');
  return { projectKind: kind, externalSupplyProjectId: row.id, contextLabel: projectLabel(row.supplyProjectCode, row.supplyProjectName) };
}

async function rentalPoolItemCtx(poolItemId) {
  const item = await prisma.equipmentPoolItem.findUnique({
    where: { id: Number(poolItemId) },
    select: { equipmentPool: { select: { constructionProjectId: true, externalRentalProjectId: true } } },
  });
  if (!item) throw notFound('Unit pool');
  const pool = item.equipmentPool;
  return pool.externalRentalProjectId ? anyProjectCtx('external-rental', pool.externalRentalProjectId) : constructionCtx(pool.constructionProjectId);
}

async function workhourTargetCtx({ subProjectEquipmentAllocationId, equipmentPoolItemId }) {
  if (subProjectEquipmentAllocationId) {
    const allocation = await prisma.subProjectEquipmentAllocation.findUnique({ where: { id: Number(subProjectEquipmentAllocationId) }, select: { subProjectId: true } });
    if (!allocation) throw notFound('Alokasi alat');
    return subProjectCtx(allocation.subProjectId);
  }
  if (equipmentPoolItemId) return rentalPoolItemCtx(equipmentPoolItemId);
  return { contextLabel: 'Penyesuaian manual' };
}

const loadOr404 = async (delegate, id, what, extra = {}) => {
  const row = await delegate.findUnique({ where: { id: Number(id) }, ...extra });
  if (!row) throw notFound(what);
  return row;
};

// ------------------------------------------------------------
// Operasi
// ------------------------------------------------------------

const projectOps = {
  'project.update': {
    permission: 'project:update', action: 'update', label: 'Ubah data project',
    async resolve(req) {
      const ctx = await anyProjectCtx(req.projectKind, req.params.id);
      const delegate = { construction: prisma.constructionProject, 'external-rental': prisma.externalRentalProject, 'external-supply': prisma.externalSupplyProject }[req.projectKind];
      const before = await delegate.findUnique({ where: { id: Number(req.params.id) } });
      return { ...ctx, title: `Ubah data project ${KIND_LABEL[req.projectKind]}`, before };
    },
  },
  'project.status': {
    permission: 'project:update', action: 'update', label: 'Ubah status project',
    async resolve(req) {
      const ctx = await anyProjectCtx(req.projectKind, req.params.id);
      return { ...ctx, title: `Ubah status project menjadi "${req.body.status}"` };
    },
  },
  'sub-project.create': {
    permission: 'sub-project:create', action: 'create', label: 'Tambah tahapan',
    async resolve(req) {
      const ctx = await constructionCtx(req.params.projectId);
      return { ...ctx, title: `Tambah tahapan ${STAGE_LABEL[req.body.subProjectType] || req.body.subProjectType}` };
    },
  },
  'sub-project.update': {
    permission: 'sub-project:update', action: 'update', label: 'Ubah kontrak tahapan',
    async resolve(req) {
      const before = await loadOr404(prisma.subProject, req.params.id, 'Tahapan');
      return { ...(await subProjectCtx(before.id)), title: 'Ubah kontrak tahapan', before };
    },
  },
  'sub-project.status': {
    permission: 'sub-project:update', action: 'update', label: 'Ubah status tahapan',
    async resolve(req) {
      return { ...(await subProjectCtx(req.params.id)), title: `Ubah status tahapan menjadi "${req.body.status}"` };
    },
  },
};

const fieldOps = {
  'progress.create': {
    permission: 'progress:create', action: 'create', label: 'Catat progress harian',
    async resolve(req) {
      return { ...(await subProjectCtx(req.params.subProjectId)), title: `Catat progress ${req.body.progressDate}` };
    },
  },
  'progress.update': {
    permission: 'progress:create', action: 'update', label: 'Ubah progress harian',
    async resolve(req) {
      const before = await loadOr404(prisma.dailyProgressLog, req.params.id, 'Progress harian');
      return { ...(await subProjectCtx(before.subProjectId)), title: `Ubah progress ${before.progressDate.toISOString().slice(0, 10)}`, before };
    },
  },
  'labor-log.create': {
    permission: 'labor-log:create', action: 'create', label: 'Catat log tenaga kerja',
    async resolve(req) {
      return { ...(await subProjectCtx(req.body.subProjectId)), title: `Catat log tenaga kerja ${req.body.workDate}` };
    },
  },
  'labor-log.update': {
    permission: 'labor-log:update', action: 'update', label: 'Ubah log tenaga kerja',
    async resolve(req) {
      const before = await loadOr404(prisma.dailyLaborLog, req.params.id, 'Log tenaga kerja', { include: { items: true } });
      return { ...(await subProjectCtx(before.subProjectId)), title: `Ubah log tenaga kerja ${before.workDate.toISOString().slice(0, 10)}`, before };
    },
  },
  'labor-log.delete': {
    permission: 'labor-log:delete', action: 'delete', label: 'Hapus log tenaga kerja',
    async resolve(req) {
      const before = await loadOr404(prisma.dailyLaborLog, req.params.id, 'Log tenaga kerja', { include: { items: true } });
      return { ...(await subProjectCtx(before.subProjectId)), title: `Hapus log tenaga kerja ${before.workDate.toISOString().slice(0, 10)}`, before };
    },
  },
  'workhour.create': {
    permission: 'workhour:create', action: 'create', label: 'Catat jam kerja alat',
    async resolve(req) {
      return { ...(await workhourTargetCtx(req.body)), title: `Catat jam kerja alat ${req.body.workDate} (${req.body.totalWorkhour} jam)` };
    },
  },
  'workhour.rental-sheet': {
    permission: 'workhour:create', action: 'create', label: 'Catat timesheet rental',
    async resolve(req) {
      return { ...(await rentalPoolItemCtx(req.body.equipmentPoolItemId)), title: `Catat timesheet rental ${req.body.workDate} (${req.body.sessions.length} sesi)` };
    },
  },
  'workhour.void': {
    permission: 'workhour:update', action: 'delete', label: 'Batalkan jam kerja alat',
    async resolve(req) {
      const before = await loadOr404(prisma.equipmentWorkhourLog, req.params.id, 'Log jam kerja');
      const ctx = await workhourTargetCtx(before);
      return { ...ctx, title: `Batalkan jam kerja alat ${before.workDate.toISOString().slice(0, 10)} (${before.totalWorkhour} jam)`, before };
    },
  },
  'material-stock.create': {
    permission: 'material-stock:create', action: 'create', label: 'Catat mutasi stok material',
    async resolve(req) {
      return { ...(await subProjectCtx(req.body.subProjectId)), title: `Catat ${MOVEMENT_LABEL[req.body.movementType] || 'mutasi'} material ${req.body.movementDate || ''}`.trim() };
    },
  },
  'material-stock.cancel': {
    permission: 'material-stock:create', action: 'delete', label: 'Batalkan mutasi stok material',
    async resolve(req) {
      const before = await loadOr404(prisma.materialStockMovement, req.params.id, 'Mutasi stok', { include: { materialType: { select: { materialName: true, unit: true } } } });
      return { ...(await subProjectCtx(before.subProjectId)), title: `Batalkan mutasi ${before.materialType?.materialName || 'material'} ${before.quantity} ${before.materialType?.unit || ''}`.trim(), before };
    },
  },
};

const workerOps = {
  'worker.create': {
    permission: 'worker:create', action: 'create', label: 'Daftarkan pekerja',
    async resolve(req) { return { contextLabel: 'Master pekerja', title: `Daftarkan pekerja ${req.body.fullName}` }; },
  },
  'worker.update': {
    permission: 'worker:update', action: 'update', label: 'Ubah data pekerja',
    async resolve(req) {
      const before = await loadOr404(prisma.projectWorker, req.params.id, 'Pekerja');
      return { contextLabel: 'Master pekerja', title: `Ubah data pekerja ${before.fullName}`, before };
    },
  },
  'worker.delete': {
    permission: 'worker:delete', action: 'delete', label: 'Hapus pekerja',
    async resolve(req) {
      const before = await loadOr404(prisma.projectWorker, req.params.id, 'Pekerja');
      return { contextLabel: 'Master pekerja', title: `Hapus pekerja ${before.fullName}`, before };
    },
  },
  'assignment.create': {
    permission: 'worker:create', action: 'create', label: 'Tugaskan pekerja ke tahapan',
    async resolve(req) {
      const worker = await loadOr404(prisma.projectWorker, req.body.projectWorkerId, 'Pekerja');
      return { ...(await subProjectCtx(req.body.subProjectId)), title: `Tugaskan ${worker.fullName}` };
    },
  },
  'assignment.update': {
    permission: 'worker:update', action: 'update', label: 'Ubah penugasan pekerja',
    async resolve(req) {
      const before = await loadOr404(prisma.subProjectWorkerAssignment, req.params.id, 'Penugasan', { include: { projectWorker: { select: { fullName: true } } } });
      return { ...(await subProjectCtx(before.subProjectId)), title: `Ubah penugasan ${before.projectWorker.fullName}`, before };
    },
  },
  'assignment.delete': {
    permission: 'worker:delete', action: 'delete', label: 'Hapus penugasan pekerja',
    async resolve(req) {
      const before = await loadOr404(prisma.subProjectWorkerAssignment, req.params.id, 'Penugasan', { include: { projectWorker: { select: { fullName: true } } } });
      return { ...(await subProjectCtx(before.subProjectId)), title: `Hapus penugasan ${before.projectWorker.fullName}`, before };
    },
  },
};

const OPERATIONS = { ...projectOps, ...fieldOps, ...workerOps };

const handlers = new Map();

const register = (key, handler) => {
  if (!OPERATIONS[key]) throw new Error(`Operasi project-change tidak dikenal: ${key}`);
  handlers.set(key, handler);
};

const operation = (key) => {
  const op = OPERATIONS[key];
  if (!op) throw new Error(`Operasi project-change tidak dikenal: ${key}`);
  return op;
};

const handlerFor = (key) => handlers.get(key);

module.exports = { OPERATIONS, operation, register, handlerFor, toPlain, STAGE_LABEL, KIND_LABEL };
