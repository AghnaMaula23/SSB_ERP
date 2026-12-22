const service = require('./stage-access.service.js');
const { success, created, paginated } = require('../../utils/response.js');
const { pageParams, numQuery } = require('../../utils/query.js');

const list = async (req, res, next) => {
  try {
    return paginated(res, await service.list(req.user, {
      ...pageParams(req),
      status: req.query.status,
      subProjectId: numQuery(req.query.subProjectId),
      constructionProjectId: numQuery(req.query.constructionProjectId),
      mine: req.query.mine === 'true',
    }));
  } catch (err) { next(err); }
};

const detail = async (req, res, next) => {
  try { return success(res, await service.detail(req.user, req.params.id)); } catch (err) { next(err); }
};

const request = async (req, res, next) => {
  try {
    return created(res, await service.request(req.user, req.body), 'Akses tahapan diajukan ke Divisi Lapangan');
  } catch (err) { next(err); }
};

const approve = async (req, res, next) => {
  try { return success(res, await service.approve(req.params.id, req.user, req.body.notes), 'Akses tahapan disetujui'); } catch (err) { next(err); }
};

const reject = async (req, res, next) => {
  try { return success(res, await service.reject(req.params.id, req.user, req.body.notes), 'Pengajuan akses ditolak'); } catch (err) { next(err); }
};

const cancel = async (req, res, next) => {
  try { return success(res, await service.cancel(req.params.id, req.user), 'Pengajuan akses dibatalkan'); } catch (err) { next(err); }
};

const revoke = async (req, res, next) => {
  try { return success(res, await service.revoke(req.params.id, req.user, req.body.reason), 'Akses tahapan dicabut'); } catch (err) { next(err); }
};

module.exports = { list, detail, request, approve, reject, cancel, revoke };
