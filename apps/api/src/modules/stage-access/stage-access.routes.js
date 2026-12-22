const { Router } = require('express');
const { body, param, query } = require('express-validator');
const validate = require('../../middleware/validate.js');
const { authenticate, authorize } = require('../../middleware/auth.js');
const controller = require('./stage-access.controller.js');
const { STATUSES } = require('./stage-access.service.js');

const router = Router();
router.use(authenticate);

const idParam = param('id').isInt({ min: 1 }).withMessage('id tidak valid').toInt();
const reasonRule = (field, label) => body(field).isString().withMessage(`${label} wajib diisi`).trim()
  .notEmpty().withMessage(`${label} wajib diisi`).isLength({ max: 2000 }).withMessage(`${label} maksimal 2000 karakter`);

router.get('/', authorize('stage-access:read'), validate([
  query('page').optional().isInt({ min: 1 }).withMessage('page harus angka >= 1'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit 1-100'),
  query('status').optional().isIn(STATUSES).withMessage(`status harus salah satu dari: ${STATUSES.join(', ')}`),
  query('subProjectId').optional().isInt({ min: 1 }).withMessage('subProjectId harus angka'),
  query('constructionProjectId').optional().isInt({ min: 1 }).withMessage('constructionProjectId harus angka'),
  query('mine').optional().isIn(['true', 'false']).withMessage('mine harus true/false'),
]), controller.list);

router.get('/:id', authorize('stage-access:read'), validate([idParam]), controller.detail);

router.post('/', authorize('stage-access:request'), validate([
  body('subProjectId').isInt({ min: 1 }).withMessage('subProjectId wajib diisi').toInt(),
  body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('Catatan maksimal 2000 karakter'),
  ...['status', 'userId', 'decidedBy', 'decidedAt', 'revokedBy', 'revokedAt']
    .map((f) => body(f).not().exists().withMessage(`${f} dikelola sistem`)),
]), controller.request);

router.put('/:id/approve', authorize('stage-access:approve'), validate([idParam,
  body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('Catatan maksimal 2000 karakter'),
]), controller.approve);
router.put('/:id/reject', authorize('stage-access:approve'), validate([idParam, reasonRule('notes', 'Alasan penolakan')]), controller.reject);
router.put('/:id/cancel', authorize('stage-access:request'), validate([idParam]), controller.cancel);
// Lapangan mencabut, atau pemegang (Admin) melepas aksesnya sendiri — service memeriksa siapa
router.put('/:id/revoke', authorize('stage-access:approve', 'stage-access:request'),
  validate([idParam, reasonRule('reason', 'Alasan pencabutan')]), controller.revoke);

module.exports = router;
