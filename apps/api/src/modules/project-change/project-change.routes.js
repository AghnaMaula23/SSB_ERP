const { Router } = require('express');
const { body, param, query } = require('express-validator');
const validate = require('../../middleware/validate.js');
const { authenticate, authorize } = require('../../middleware/auth.js');
const controller = require('./project-change.controller.js');
const { STATUSES } = require('./project-change.service.js');

const router = Router();
router.use(authenticate);

const idParam = param('id').isInt({ min: 1 }).withMessage('id tidak valid').toInt();
const notes = body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('Catatan maksimal 2000 karakter');

router.get('/', authorize('project-change:read'), validate([
  query('page').optional().isInt({ min: 1 }).withMessage('page harus angka >= 1'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit 1-100'),
  query('status').optional().isIn(STATUSES).withMessage(`status harus salah satu dari: ${STATUSES.join(', ')}`),
  query('constructionProjectId').optional().isInt({ min: 1 }).withMessage('constructionProjectId harus angka'),
  query('subProjectId').optional().isInt({ min: 1 }).withMessage('subProjectId harus angka'),
  query('mine').optional().isIn(['true', 'false']).withMessage('mine harus true/false'),
  query('search').optional().isString(),
]), controller.list);

router.get('/summary', authorize('project-change:read'), controller.summary);
router.get('/:id', authorize('project-change:read'), validate([idParam]), controller.detail);

router.put('/:id/approve', authorize('project-change:approve'), validate([idParam, notes]), controller.approve);
router.put('/:id/reject', authorize('project-change:approve'), validate([idParam,
  body('notes').isString().trim().notEmpty().withMessage('Alasan penolakan wajib diisi')
    .isLength({ max: 2000 }).withMessage('Catatan maksimal 2000 karakter')]), controller.reject);
router.put('/:id/cancel', authorize('project-change:request'), validate([idParam]), controller.cancel);

module.exports = router;
