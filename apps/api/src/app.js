require('dotenv').config();
require('./config/security.js').assertSecurityConfig();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { errorHandler, notFound } = require('./middleware/error.js');
const setupSwagger = require('./config/swagger-setup.js');

const app = express();

// Swagger API Docs
setupSwagger(app);

// Global Middleware
app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
// inflate: false — body terkompresi (gzip/deflate/br) ditolak 415 sebelum menyentuh
// dekoder zlib. FE tidak pernah mengirimnya, dan parser ini berjalan SEBELUM login,
// jadi dekoder yang rentan (mis. CVE-2026-111497, Brotli, Node < 24.22.1) tidak
// bisa dijangkau dari luar tanpa token.
app.use(express.json({ inflate: false }));
app.use(express.urlencoded({ extended: true, inflate: false }));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Module Routes — uncomment as you build each module
app.use('/api/auth',               require('./modules/auth/auth.routes.js'));
app.use('/api/users',              require('./modules/user/user.routes.js'));
app.use('/api/roles',              require('./modules/role/role.routes.js'));
app.use('/api/permissions',        require('./modules/permission/permission.routes.js'));
app.use('/api/projects',           require('./modules/project/project.routes.js'));
app.use('/api/materials',          require('./modules/material/material.routes.js'));
app.use('/api/request-alat',       require('./modules/request-alat/request-alat.routes.js'));
app.use('/api/request-material',   require('./modules/request-material/request-material.routes.js'));
app.use('/api/material-deliveries', require('./modules/request-material/material-delivery.routes.js'));
app.use('/api/material-receipts',  require('./modules/request-material/material-receipt.routes.js'));
app.use('/api/material-stock',     require('./modules/request-material/material-stock.routes.js'));
app.use('/api/files',              require('./modules/file/file.routes.js'));
app.use('/api/project-files',      require('./modules/project-file/project-file.routes.js'));
app.use('/api/approval-queue',       require('./modules/approval-center/approval-queue.routes.js'));
// Akses tahapan: Admin mengajukan, Lapangan menyetujui; lalu Admin menulis data lapangan tahapan itu
app.use('/api/stage-access-grants', require('./modules/stage-access/stage-access.routes.js'));
app.use('/api/workers',            require('./modules/labor/worker.routes.js'));
app.use('/api/worker-assignments', require('./modules/labor/worker-assignment.routes.js'));
app.use('/api/labor-logs',         require('./modules/labor/labor-log.routes.js'));
app.use('/api/field-expense-categories',   require('./modules/finance-field/field-expense-category.routes.js'));
app.use('/api/field-operational-requests', require('./modules/finance-field/field-operational-request.routes.js'));
app.use('/api/field-expense-reports',      require('./modules/finance-field/field-expense-report.routes.js'));
app.use('/api/labor-wage-claims',          require('./modules/labor/labor-wage-claim.routes.js'));
app.use('/api/labor-payment-proofs',       require('./modules/labor/labor-payment-proof.routes.js'));
// Didaftarkan SEBELUM /api/equipment supaya jelas mana yang menangani
// /purchase-requests — bukan bergantung pada fall-through router.
app.use('/api/equipment/purchase-requests', require('./modules/divisi-alat/purchase-request.routes.js'));
app.use('/api/equipment/cash',      require('./modules/divisi-alat/cash.routes.js'));
app.use('/api/equipment',          require('./modules/divisi-alat/divisi-alat.routes.js'));
// Divisi Finance — docs/claude_knowledge/plan-divisi-finance.md (G1: inti GL)
app.use('/api/chart-of-accounts',  require('./modules/finance-accounting/chart-of-account.routes.js'));
app.use('/api/journal-entries',    require('./modules/finance-accounting/journal.routes.js'));
app.use('/api/accounting-periods', require('./modules/finance-accounting/accounting-period.routes.js'));
// G8: laporan GL & pengeluaran manual Finance
app.use('/api/general-ledger',     require('./modules/finance-accounting/general-ledger.routes.js'));
app.use('/api/manual-expenses',    require('./modules/finance-accounting/manual-expense.routes.js'));
// G2: Income — tagihan klien & pembayaran
app.use('/api/income-records',     require('./modules/income/income-record.routes.js'));
app.use('/api/income-payments',    require('./modules/income/income-payment.routes.js'));
// G4: Klaim pendapatan alat — Divisi Alat → Finance → Kas Alat
app.use('/api/equipment-income-claims', require('./modules/income/equipment-income-claim.routes.js'));
// G6: Payroll karyawan tetap
app.use('/api/employees',              require('./modules/payroll/employee.routes.js'));
app.use('/api/employee-compensations', require('./modules/payroll/employee-compensation.routes.js'));
app.use('/api/payrolls',               require('./modules/payroll/payroll.routes.js'));
app.use('/api/cash-advances',          require('./modules/cash-advance/cash-advance.routes.js'));

// Error Handling
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.API_PORT || 3000;
app.listen(PORT, () => console.log(`[API] http://localhost:${PORT}`));

module.exports = app;
