const { authorize } = require('../../middleware/auth.js');
const registry = require('./project-change.registry.js');
const service = require('./project-change.service.js');

/**
 * Pasangan middleware untuk route tulis di dalam project:
 *
 *   router.put('/:id', changeGate('labor-log.update'), validate(rules),
 *     changeHandler('labor-log.update', controller.update));
 *
 * - `changeGate` menggantikan `authorize(permission)`. Pemegang
 *   `project-change:request` (Admin) lolos dan ditandai "mengajukan"; selain itu
 *   tetap diperiksa permission route aslinya (Lapangan menulis langsung).
 * - `changeHandler` mendaftarkan handler asli ke registry (dipakai saat disetujui)
 *   dan, untuk pengaju, menyimpan pengajuan lalu menjawab 202 — validator route
 *   sudah berjalan di antaranya, jadi yang tersimpan adalah body yang sah.
 */
const changeGate = (opKey) => {
  const op = registry.operation(opKey);
  const fallback = authorize(op.permission);
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Tidak terautentikasi' });
    if (req.user.permissions.includes(service.REQUEST_PERMISSION)) {
      req.changeOperation = opKey;
      return next();
    }
    return fallback(req, res, next);
  };
};

const changeHandler = (opKey, handler) => {
  registry.register(opKey, handler);
  return async (req, res, next) => {
    if (req.changeOperation !== opKey) return handler(req, res, next);
    try {
      const data = await service.propose(opKey, req);
      return res.status(202).json({
        success: true,
        message: `Perubahan diajukan ke Divisi Lapangan (${data.requestCode}). Data baru berubah setelah disetujui.`,
        data,
        meta: { pendingApproval: true },
      });
    } catch (err) { return next(err); }
  };
};

module.exports = { changeGate, changeHandler };
