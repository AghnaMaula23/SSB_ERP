const { success, created, paginated } = require('../../utils/response.js');
// Konversi angka dari query string WAJIB di sini — lihat utils/query.js.
const { pageParams, numQuery, boolQuery } = require('../../utils/query.js');
const service = require('./cash-advance.service.js');

const list = async (req, res, next) => {
  try {
    return paginated(res, await service.list({
      ...pageParams(req),
      status: req.query.status,
      employeeId: numQuery(req.query.employeeId),
      projectWorkerId: numQuery(req.query.projectWorkerId),
      borrowerType: req.query.borrowerType,
      outstanding: boolQuery(req.query.outstanding),
      search: req.query.search,
    }));
  } catch (err) { next(err); }
};

const detail = async (req, res, next) => {
  try {
    return success(res, await service.getById(req.params.id, req.user.permissions));
  } catch (err) { next(err); }
};

const create = async (req, res, next) => {
  try {
    return created(res, await service.create(req.body, req.user.id), 'Kasbon diajukan ke Finance');
  } catch (err) { next(err); }
};

const cancel = async (req, res, next) => {
  try {
    return success(res, await service.cancel(req.params.id, req.body, req.user.id), 'Pengajuan kasbon dibatalkan');
  } catch (err) { next(err); }
};

// `req.uploads` diisi middleware upload (bukti yang sudah diperiksa jenis & ukurannya)
const approve = async (req, res, next) => {
  try {
    return success(res, await service.approve(req.params.id, req.body, req.uploads, req.user), 'Kasbon disetujui dan dicairkan');
  } catch (err) { next(err); }
};

const reject = async (req, res, next) => {
  try {
    return success(res, await service.reject(req.params.id, req.body, req.user), 'Kasbon ditolak');
  } catch (err) { next(err); }
};

const voidAdvance = async (req, res, next) => {
  try {
    return success(res, await service.voidAdvance(req.params.id, req.body, req.user), 'Kasbon di-void (jurnal dibalik)');
  } catch (err) { next(err); }
};

module.exports = { list, detail, create, cancel, approve, reject, voidAdvance };
