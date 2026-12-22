const { Router } = require('express');
const { body, param, query } = require('express-validator');
const validate = require('../../middleware/validate.js');
const { uploadMany } = require('../../middleware/upload.js');
const { authenticate, authorize } = require('../../middleware/auth.js');
const controller = require('./cash-advance.controller.js');
const { MAX_PROOFS } = require('./cash-advance.service.js');

// ============================================================
// Kasbon karyawan tetap & pekerja harian (plan Finance F30–F35). Admin mengajukan (`cash-advance:create`),
// Finance menyetujui = mencairkan dengan bukti wajib (`cash-advance:approve`).
// ============================================================

const router = Router();
router.use(authenticate);

const STATUSES = ['submitted', 'approved', 'rejected', 'cancelled', 'voided'];
const METHODS = ['transfer', 'cash', 'giro', 'other'];
const idParam = param('id').isInt({ min: 1 }).withMessage('ID tidak valid').toInt();
const reasonRule = (field, label) => body(field).isString().trim().notEmpty().withMessage(`${label} wajib diisi`).isLength({ max: 5000 });

// TANPA .toInt() di query() — tidak berfungsi pada req.query di Express 5
const listRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page harus angka >= 1'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit 1-100'),
  query('status').optional().isIn(STATUSES).withMessage(`status harus salah satu dari: ${STATUSES.join(', ')}`),
  query('employeeId').optional().isInt({ min: 1 }).withMessage('employeeId tidak valid'),
  query('projectWorkerId').optional().isInt({ min: 1 }).withMessage('projectWorkerId tidak valid'),
  query('borrowerType').optional().isIn(['employee', 'worker']).withMessage('borrowerType harus employee atau worker'),
  query('outstanding').optional().isIn(['true', 'false']).withMessage('outstanding harus true atau false'),
  query('search').optional().isString().isLength({ max: 100 }),
];

const SYSTEM_FIELDS = ['advanceCode', 'status', 'requestedBy', 'financeReviewedBy', 'financeReviewedAt', 'financeNotes',
  'disbursementDate', 'paymentMethod', 'paymentReference', 'cancelledBy', 'cancelledAt', 'cancelReason', 'voidedBy', 'voidedAt', 'voidReason'];

const createRules = [
  // Tepat satu peminjam — karyawan tetap XOR pekerja harian (dicek ulang service & CHECK)
  body('employeeId').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('employeeId tidak valid').toInt(),
  body('projectWorkerId').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('projectWorkerId tidak valid').toInt(),
  body().custom((b) => {
    if (Boolean(b.employeeId) === Boolean(b.projectWorkerId)) throw new Error('Isi tepat satu peminjam: employeeId atau projectWorkerId');
    return true;
  }),
  body('amount').isFloat({ gt: 0, max: 9999999999999 }).withMessage('amount harus angka lebih dari 0').toFloat(),
  reasonRule('reason', 'Alasan kasbon'),
  ...SYSTEM_FIELDS.map((f) => body(f).not().exists().withMessage(`${f} dikelola sistem dan tidak bisa dikirim lewat request`)),
];

const approveRules = [
  idParam,
  body('disbursementDate').isISO8601().withMessage('disbursementDate wajib tanggal ISO (YYYY-MM-DD)'),
  body('paymentMethod').optional({ values: 'falsy' }).isIn(METHODS).withMessage(`paymentMethod harus salah satu dari: ${METHODS.join(', ')}`),
  body('paymentReference').optional({ values: 'falsy' }).isString().isLength({ max: 100 }).withMessage('paymentReference maksimal 100 karakter'),
  body('notes').optional({ values: 'falsy' }).isString().isLength({ max: 5000 }),
  // Nominal milik pengajuan — Finance hanya setuju atau tolak (F31)
  body('amount').not().exists().withMessage('Nominal kasbon tidak bisa diubah saat persetujuan — tolak bila tidak sesuai'),
];

router.get('/', authorize('cash-advance:read'), validate(listRules), controller.list);
router.get('/:id', authorize('cash-advance:read'), validate([idParam]), controller.detail);
router.post('/', authorize('cash-advance:create'), validate(createRules), controller.create);
router.put('/:id/cancel', authorize('cash-advance:create'), validate([idParam, reasonRule('reason', 'Alasan pembatalan')]), controller.cancel);
// Urutan: authorize dulu (tolak sebelum file dibaca), lalu multipart, baru validator field teks
router.put('/:id/approve', authorize('cash-advance:approve'), uploadMany('proofs', 'evidence', { min: 1, max: MAX_PROOFS }),
  validate(approveRules), controller.approve);
router.put('/:id/reject', authorize('cash-advance:approve'), validate([idParam, reasonRule('notes', 'Alasan penolakan')]), controller.reject);
router.put('/:id/void', authorize('cash-advance:approve'), validate([idParam, reasonRule('reason', 'Alasan void')]), controller.voidAdvance);

module.exports = router;
