const service = require('./project-change.service.js');
const { success, paginated } = require('../../utils/response.js');
const { pageParams, numQuery } = require('../../utils/query.js');

const list = async (req, res, next) => {
  try {
    return paginated(res, await service.list(req.user, {
      ...pageParams(req),
      status: req.query.status,
      search: req.query.search ? String(req.query.search).trim() : undefined,
      constructionProjectId: numQuery(req.query.constructionProjectId),
      subProjectId: numQuery(req.query.subProjectId),
      mine: req.query.mine === 'true',
    }));
  } catch (err) { next(err); }
};

const summary = async (req, res, next) => {
  try { return success(res, await service.summary(req.user)); } catch (err) { next(err); }
};

const detail = async (req, res, next) => {
  try { return success(res, await service.detail(req.user, req.params.id)); } catch (err) { next(err); }
};

const approve = async (req, res, next) => {
  try {
    const data = await service.approve(req.params.id, req.user, req.body.notes);
    return success(res, data, `Disetujui — ${data.resultData?.message || 'perubahan diterapkan'}`);
  } catch (err) { next(err); }
};

const reject = async (req, res, next) => {
  try { return success(res, await service.reject(req.params.id, req.user, req.body.notes), 'Pengajuan ditolak'); } catch (err) { next(err); }
};

const cancel = async (req, res, next) => {
  try { return success(res, await service.cancel(req.params.id, req.user), 'Pengajuan dibatalkan'); } catch (err) { next(err); }
};

module.exports = { list, summary, detail, approve, reject, cancel };
