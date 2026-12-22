const { success, created, paginated } = require('../../utils/response.js');
const { pageParams } = require('../../utils/query.js');
const service = require('./worker.service.js');

// Rekening ikut di respons hanya untuk pemegang worker-bank:read (Finance) — permission, bukan role
const bankOpts = (req) => ({ canSeeBank: service.canSeeBank(req.user) });

const list = async (req, res, next) => {
  try {
    return paginated(res, await service.list({ ...pageParams(req), search: req.query.search }, bankOpts(req)));
  } catch (err) { next(err); }
};

const detail = async (req, res, next) => {
  try {
    return success(res, await service.getById(req.params.id, bankOpts(req)));
  } catch (err) { next(err); }
};

const create = async (req, res, next) => {
  try {
    return created(res, await service.create(req.body, req.user.id, bankOpts(req)), 'Pekerja didaftarkan');
  } catch (err) { next(err); }
};

const update = async (req, res, next) => {
  try {
    return success(res, await service.update(req.params.id, req.body, bankOpts(req)), 'Data pekerja diperbarui');
  } catch (err) { next(err); }
};

const remove = async (req, res, next) => {
  try {
    return success(res, await service.remove(req.params.id), 'Pekerja dihapus');
  } catch (err) { next(err); }
};

const updateBankAccount = async (req, res, next) => {
  try {
    return success(res, await service.updateBankAccount(req.params.id, req.body), 'Rekening pekerja diperbarui');
  } catch (err) { next(err); }
};

module.exports = { list, detail, create, update, updateBankAccount, remove };
