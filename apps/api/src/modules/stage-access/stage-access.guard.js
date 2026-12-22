const prisma = require('../../config/database.js');
const { authorize } = require('../../middleware/auth.js');
const { REQUEST_PERMISSION, hasActiveGrant } = require('./stage-access.service.js');

/**
 * Pengganti `authorize(permission)` di route tulis DATA LAPANGAN per tahapan.
 *
 *   router.post('/', authorizeStage('labor-log:create', stageOf.body('subProjectId')), ...)
 *
 * - Pemegang permission aslinya (Lapangan, Divisi Alat untuk jam kerja) lolos seperti biasa.
 * - Pemegang `stage-access:request` (Admin) lolos HANYA kalau memegang akses aktif ke
 *   tahapan yang disentuh request ini. Admin menulis langsung atas namanya sendiri.
 * - Selain itu: jawaban 403 standar `authorize`.
 *
 * `resolve(req)` mengembalikan id tahapan yang disentuh, atau null kalau request itu tidak
 * menyentuh tahapan (mis. jam kerja rental) — null berarti akses tahapan tidak berlaku.
 * Dijalankan sebelum validator, jadi id dibaca toleran; input rusak cukup ditolak 403 di sini.
 */
const authorizeStage = (permission, resolve) => {
  const byPermission = authorize(permission);
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Tidak terautentikasi' });
    if (req.user.permissions.includes(permission) || !req.user.permissions.includes(REQUEST_PERMISSION)) {
      return byPermission(req, res, next);
    }
    try {
      const subProjectId = await resolve(req);
      if (subProjectId && await hasActiveGrant(req.user.id, subProjectId)) return next();
    } catch (err) { return next(err); }
    return res.status(403).json({
      success: false,
      message: 'Butuh akses ke tahapan ini dari Divisi Lapangan — ajukan lewat Akses Tahapan',
    });
  };
};

const toId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const subProjectOfRow = (model) => async (req) => {
  const id = toId(req.params.id);
  if (!id) return null;
  const row = await prisma[model].findUnique({ where: { id }, select: { subProjectId: true } });
  return row?.subProjectId ?? null;
};

const subProjectOfAllocation = async (allocationId) => {
  const id = toId(allocationId);
  if (!id) return null;
  const row = await prisma.subProjectEquipmentAllocation.findUnique({ where: { id }, select: { subProjectId: true } });
  return row?.subProjectId ?? null;
};

/** Cara membaca "tahapan mana yang disentuh" per bentuk route. */
const stageOf = {
  param: (name) => (req) => toId(req.params[name]),
  body: (name) => (req) => toId(req.body?.[name]),
  row: subProjectOfRow,
  // Jam kerja internal_project menempel ke alokasi; rental & manual tidak punya tahapan
  workhourBody: (req) => subProjectOfAllocation(req.body?.subProjectEquipmentAllocationId),
  workhourLog: async (req) => {
    const id = toId(req.params.id);
    if (!id) return null;
    const log = await prisma.equipmentWorkhourLog.findUnique({ where: { id }, select: { subProjectEquipmentAllocationId: true } });
    return subProjectOfAllocation(log?.subProjectEquipmentAllocationId);
  },
};

module.exports = { authorizeStage, stageOf };
