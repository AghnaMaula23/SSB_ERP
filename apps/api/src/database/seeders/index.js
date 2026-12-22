const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const prisma = new PrismaClient();
const { seedDivisiAlatDemo } = require('./divisi-alat.seed.js');
const { seedProjectDemo } = require('./project.seed.js');
const { seedMaterialDemo } = require('./material.seed.js');
const { seedWorkflowDemo } = require('./workflow.seed.js');
const { seedIncomeDemo } = require('./income.seed.js');
const { seedPayrollDemo } = require('./payroll.seed.js');
const { seedManualExpenseDemo } = require('./manual-expense.seed.js');
// divisi-alat.seed.js jalan lewat service module, yang memakai singleton
// Prisma di src/config/database.js — koneksi terpisah dari `prisma` di atas,
// jadi ikut ditutup manual saat proses seed selesai (lihat main().finally di bawah).
const appPrisma = require('../../config/database.js');
const { CHART_OF_ACCOUNTS } = require('../../modules/finance-accounting/accounts.js');

const ROLES = [
  { code: 'super_admin',  name: 'Super Admin' },
  { code: 'admin',        name: 'Admin Kantor' },
  { code: 'finance',      name: 'Finance' },
  { code: 'divisi_alat',  name: 'Divisi Alat' },
  { code: 'lapangan',     name: 'Divisi Lapangan' },
];

// Permission untuk modul yang sudah jalan (access control).
// Tambahkan permission modul lain saat modulnya dibangun.
const PERMISSIONS = [
  { module: 'user',       action: 'read',   label: 'Lihat daftar user' },
  { module: 'user',       action: 'update', label: 'Kelola role user' },
  { module: 'user',       action: 'create', label: 'Buat akun user baru' },
  { module: 'role',       action: 'read',   label: 'Lihat daftar role' },
  { module: 'role',       action: 'create', label: 'Tambah role' },
  { module: 'role',       action: 'update', label: 'Ubah role dan permission-nya' },
  { module: 'role',       action: 'delete', label: 'Hapus role' },
  { module: 'permission', action: 'read',   label: 'Lihat daftar permission' },
  { module: 'permission', action: 'create', label: 'Tambah permission' },
  { module: 'permission', action: 'delete', label: 'Hapus permission' },
  // MODUL PROJECT — fondasi hampir semua modul lain.
  // Dipisah tiga modul permission karena aktornya beda: Admin memiliki header
  // project dan kontrak tahapan, Lapangan mencatat realisasi harian, dan
  // validasi progress adalah wewenang Admin yang TIDAK boleh dipegang pencatatnya.
  { module: 'project',     action: 'read',     label: 'Lihat project (construction, rental, supply)' },
  { module: 'project',     action: 'create',   label: 'Buat project baru' },
  { module: 'project',     action: 'update',   label: 'Ubah data dan status project' },
  { module: 'sub-project', action: 'read',     label: 'Lihat tahapan dan progress billing' },
  { module: 'sub-project', action: 'create',   label: 'Buat tahapan beserta kontraknya' },
  { module: 'sub-project', action: 'update',   label: 'Ubah kontrak dan status tahapan' },
  { module: 'progress',    action: 'read',     label: 'Lihat progress harian' },
  { module: 'progress',    action: 'create',   label: 'Catat dan ubah progress harian' },
  { module: 'progress',    action: 'validate', label: 'Validasi progress harian (Admin) — dasar tagihan klien' },
  { module: 'equipment-pool', action: 'read',    label: 'Lihat pool alat dan isinya' },
  { module: 'equipment-pool', action: 'create',  label: 'Buat pool alat baru' },
  { module: 'equipment-pool', action: 'update',  label: 'Ubah status pool, tambah/ikat/tutup item pool' },
  { module: 'allocation',     action: 'read',    label: 'Lihat alokasi alat ke tahapan' },
  { module: 'allocation',     action: 'create',  label: 'Alokasikan alat ke tahapan (Divisi Alat)' },
  { module: 'allocation',     action: 'receive', label: 'Konfirmasi alat diterima di lokasi (Lapangan)' },
  { module: 'allocation',     action: 'update',  label: 'Tutup alokasi: completed, returned, atau cancelled' },
  { module: 'equipment-request', action: 'read',    label: 'Lihat request alat' },
  { module: 'equipment-request', action: 'create',  label: 'Ajukan dan batalkan request alat' },
  { module: 'equipment-request', action: 'review',  label: 'Review Admin: teruskan atau tolak request alat internal' },
  { module: 'equipment-request', action: 'approve', label: 'Putuskan kuantitas request alat (Divisi Alat)' },
  { module: 'material',      action: 'read',   label: 'Lihat master jenis material' },
  { module: 'material',      action: 'create', label: 'Tambah jenis material' },
  { module: 'material',      action: 'update', label: 'Ubah atau nonaktifkan jenis material' },
  { module: 'supplier',      action: 'read',   label: 'Lihat master supplier' },
  { module: 'supplier',      action: 'create', label: 'Tambah supplier' },
  { module: 'supplier',      action: 'update', label: 'Ubah atau nonaktifkan supplier' },
  { module: 'material-pool', action: 'read',   label: 'Lihat material pool project' },
  { module: 'material-pool', action: 'create', label: 'Buat material pool' },
  { module: 'material-pool', action: 'update', label: 'Ubah status dan isi material pool' },
  { module: 'material-request', action: 'read',     label: 'Lihat request material' },
  { module: 'material-request', action: 'create',   label: 'Ajukan dan batalkan request material' },
  { module: 'material-request', action: 'validate', label: 'Validasi Admin: sesuaikan kuantitas atau tolak request material' },
  { module: 'material-request', action: 'approve',  label: 'Approval Finance: setujui atau tolak paket dana request material' },
  { module: 'material-delivery', action: 'create', label: 'Catat delivery + surat jalan, ganti file, batalkan' },
  { module: 'material-receipt', action: 'create', label: 'Catat penerimaan material + bukti, batalkan' },
  { module: 'material-stock', action: 'read',   label: 'Lihat stok material per tahapan' },
  { module: 'material-stock', action: 'create', label: 'Catat pemakaian & koreksi stok material, batalkan' },
  // Berkas project (L8). Folder sistem & arsip penutupan ikut dibaca dengan :read
  { module: 'project-file', action: 'read',   label: 'Lihat berkas project, folder sistem, dan arsip penutupan' },
  { module: 'project-file', action: 'create', label: 'Buat folder dan unggah berkas project' },
  { module: 'project-file', action: 'update', label: 'Ubah nama folder, ubah nama/deskripsi berkas, pindah folder' },
  { module: 'project-file', action: 'delete', label: 'Buang berkas ke sampah, pulihkan, hapus folder kosong' },
  { module: 'equipment',  action: 'read',   label: 'Lihat master alat' },
  { module: 'equipment',  action: 'create', label: 'Tambah jenis/unit alat' },
  { module: 'equipment',  action: 'update', label: 'Ubah data dan status alat' },
  { module: 'equipment',  action: 'delete', label: 'Hapus jenis alat / nonaktifkan unit alat' },
  { module: 'workhour',   action: 'read',   label: 'Lihat log jam kerja alat' },
  { module: 'workhour',   action: 'create', label: 'Catat jam kerja alat' },
  { module: 'workhour',   action: 'update', label: 'Batalkan log jam kerja yang salah input (jam alat & counter servis ikut ditarik)' },
  { module: 'maintenance', action: 'read',   label: 'Lihat aspek, setting, dan riwayat maintenance' },
  { module: 'maintenance', action: 'create', label: 'Tambah aspek, setting, dan riwayat maintenance' },
  { module: 'maintenance', action: 'update', label: 'Ubah setting maintenance dan batalkan riwayat' },
  { module: 'maintenance', action: 'delete', label: 'Hapus aspek dan setting maintenance' },
  { module: 'damage',      action: 'read',   label: 'Lihat laporan kerusakan alat' },
  { module: 'damage',      action: 'create', label: 'Catat laporan kerusakan alat' },
  { module: 'damage',      action: 'update', label: 'Ubah, selesaikan, dan batalkan laporan kerusakan' },
  // Purchase request: tiga aksi pertama milik Divisi Alat sebagai pengaju.
  // `validate` dan `approve` sengaja dipisah karena pemiliknya divisi berbeda —
  // dan super_admin tidak memegang keduanya (super_admin read-only).
  { module: 'purchase-request', action: 'read',     label: 'Lihat purchase request alat' },
  { module: 'purchase-request', action: 'create',   label: 'Ajukan purchase request alat' },
  { module: 'purchase-request', action: 'update',   label: 'Ubah dan batalkan purchase request sendiri' },
  { module: 'purchase-request', action: 'validate', label: 'Validasi purchase request (Admin)' },
  { module: 'purchase-request', action: 'approve',  label: 'Setujui dan cairkan purchase request (Finance)' },
  // Kas Alat. Pencatatan, bukan persetujuan — cash-out order lahir sendiri saat
  // Finance approve, jadi permission ini tidak memberi wewenang mencairkan dana.
  { module: 'cash', action: 'read',   label: 'Lihat saldo, kategori, dan transaksi Kas Alat' },
  { module: 'cash', action: 'create', label: 'Catat transaksi kas manual dan tambah kategori kas' },
  { module: 'cash', action: 'update', label: 'Ubah dan batalkan transaksi kas manual, ubah kategori kas' },
  { module: 'cash', action: 'delete', label: 'Hapus kategori kas yang belum terpakai' },
  // Pekerja & log tenaga kerja (docs/skema-tenaga-kerja-harian.md P4). Master
  // pekerja + penugasan satu modul permission; log tanpa validate — pemeriksaan
  // Admin terjadi di klaim upah (P1).
  { module: 'worker',    action: 'read',   label: 'Lihat master pekerja dan penugasan per tahapan' },
  { module: 'worker',    action: 'create', label: 'Daftarkan pekerja dan tugaskan ke tahapan' },
  { module: 'worker',    action: 'update', label: 'Ubah identitas pekerja dan penugasan (termasuk mengeluarkan)' },
  { module: 'worker',    action: 'delete', label: 'Hapus pekerja/penugasan salah input yang belum tercatat di log' },
  { module: 'labor-log', action: 'read',   label: 'Lihat log tenaga kerja harian' },
  { module: 'labor-log', action: 'create', label: 'Catat log tenaga kerja harian' },
  { module: 'labor-log', action: 'update', label: 'Ubah log tenaga kerja harian' },
  { module: 'labor-log', action: 'delete', label: 'Hapus log tenaga kerja harian' },
  // Kas lapangan (docs/plan-divisi-lapangan.md L1–L4). `approve` dipakai juga
  // untuk validasi laporan realisasi (T12) — satu wewenang Finance, jangan dibelah.
  { module: 'field-cash', action: 'read',     label: 'Lihat kategori biaya, pengajuan dana, dan laporan realisasi lapangan' },
  { module: 'field-cash', action: 'create',   label: 'Ajukan dana operasional & laporkan realisasi, batalkan milik sendiri' },
  { module: 'field-cash', action: 'validate', label: 'Validasi Admin: teruskan atau tolak pengajuan dana lapangan' },
  { module: 'field-cash', action: 'approve',  label: 'Finance: setujui/tolak pengajuan dana, validasi/tolak laporan realisasi' },
  // Upah pekerja (L5–L8). `approve` dipakai juga validasi bukti bayar — satu
  // wewenang Finance, pola field-cash.
  { module: 'labor-claim', action: 'read',     label: 'Lihat klaim upah pekerja dan bukti bayarnya' },
  { module: 'labor-claim', action: 'create',   label: 'Ajukan klaim upah & unggah bukti bayar, batalkan milik sendiri' },
  { module: 'labor-claim', action: 'validate', label: 'Validasi Admin: periksa kehadiran & upah, teruskan atau tolak klaim' },
  { module: 'labor-claim', action: 'approve',  label: 'Finance: setujui/tolak klaim upah, validasi/tolak bukti bayar' },
  // Finance Accounting / GL (docs/claude_knowledge/plan-divisi-finance.md G1). Jurnal
  // lahir dari aksi sumber — tidak ada permission "buat jurnal".
  { module: 'coa',               action: 'read',   label: 'Lihat daftar akun (COA)' },
  { module: 'coa',               action: 'create', label: 'Tambah akun COA (akun sistem tidak bisa dibuat dari layar)' },
  { module: 'coa',               action: 'update', label: 'Ubah & nonaktifkan akun COA non-sistem' },
  { module: 'journal',           action: 'read',   label: 'Lihat jurnal, buku besar, dan status tutup buku' },
  { module: 'journal',           action: 'adjust', label: 'Catat selisih biaya aktual pada jurnal request material' },
  { module: 'accounting-period', action: 'close',  label: 'Tutup dan buka kembali buku bulanan' },
  { module: 'manual-expense',    action: 'read',   label: 'Lihat pengeluaran manual Finance' },
  { module: 'manual-expense',    action: 'create', label: 'Catat & batalkan pengeluaran manual Finance — menjurnal beban' },
  // Income — tagihan klien (plan Finance G2). Admin membuat, Finance memverifikasi & mencatat bayar
  { module: 'income',         action: 'read',   label: 'Lihat tagihan klien dan pembayarannya' },
  { module: 'income',         action: 'create', label: 'Buat, ubah, dan batalkan tagihan klien (Admin)' },
  { module: 'income',         action: 'verify', label: 'Verifikasi/tolak/batalkan tagihan klien (Finance) — menjurnal piutang' },
  { module: 'income-payment', action: 'create', label: 'Catat dan batalkan pembayaran klien (Finance) — menjurnal kas' },
  // Klaim pendapatan alat (plan Finance G4): Divisi Alat mengajukan, Finance memutuskan
  { module: 'equipment-claim', action: 'read',    label: 'Lihat klaim pendapatan alat' },
  { module: 'equipment-claim', action: 'create',  label: 'Ajukan dan batalkan klaim pendapatan alat (Divisi Alat)' },
  { module: 'equipment-claim', action: 'approve', label: 'Setujui/tolak klaim pendapatan alat (Finance) — Kas Alat masuk + jurnal' },
  // Payroll karyawan tetap (plan Finance G6). Admin mengelola master karyawan; nominal gaji
  // hanya Finance + super_admin (F29 — super_admin lewat kebijakan :read)
  { module: 'employee',     action: 'read',   label: 'Lihat master karyawan tetap (tanpa nominal gaji)' },
  { module: 'employee',     action: 'create', label: 'Tambah karyawan tetap (Admin & Finance)' },
  { module: 'employee',     action: 'update', label: 'Ubah data karyawan & catat karyawan keluar (Admin & Finance)' },
  { module: 'compensation', action: 'read',   label: 'Lihat riwayat gaji pokok karyawan' },
  { module: 'compensation', action: 'create', label: 'Tetapkan gaji pokok baru karyawan (Finance)' },
  { module: 'payroll',      action: 'read',   label: 'Lihat payroll bulanan karyawan tetap' },
  { module: 'payroll',      action: 'create', label: 'Buat, susun komponen, finalisasi, dan batalkan payroll (Finance)' },
  { module: 'payroll',      action: 'pay',    label: 'Tandai payroll dibayar & void (Finance) — menjurnal beban gaji' },
  // Kasbon karyawan tetap (26 Nov 2026): Admin mengajukan, Finance menyetujui = dana cair
  { module: 'cash-advance', action: 'read',    label: 'Lihat kasbon karyawan dan sisa utangnya' },
  { module: 'cash-advance', action: 'create',  label: 'Ajukan dan batalkan kasbon karyawan (Admin)' },
  { module: 'cash-advance', action: 'approve', label: 'Setujui/tolak/void kasbon (Finance) — menjurnal piutang karyawan' },
  // Akses tahapan (21 Des 2026, menggantikan project-change:*): Admin mengajukan akses ke satu
  // tahapan; setelah Lapangan setuju, Admin menulis langsung data lapangan tahapan itu
  { module: 'stage-access', action: 'read',    label: 'Lihat pengajuan & akses tahapan' },
  { module: 'stage-access', action: 'request', label: 'Ajukan/lepas akses ke data lapangan satu tahapan (Admin)' },
  { module: 'stage-access', action: 'approve', label: 'Setujui/tolak/cabut akses tahapan (Lapangan)' },
  // Rekening pekerja harian = data Finance (21 Des 2026, pola F29): tidak tampil ke role lain
  { module: 'worker-bank',  action: 'read',   label: 'Lihat rekening pekerja harian (Finance)' },
  { module: 'worker-bank',  action: 'update', label: 'Isi/ubah rekening pekerja harian (Finance)' },
  // Timesheet rental EXTERNAL oleh Admin (22 Des 2026) — sempit: hanya rental-sheet & batal log rental
  { module: 'rental-workhour', action: 'create', label: 'Catat & batalkan timesheet unit rental external (Admin)' },
];

// Kategori kas Divisi Alat. Data master, bukan data demo — sistem tidak bisa
// membuat cash-out otomatis tanpa pemetaan orderCategory di bawah.
// Divisi Alat boleh menambah atau menonaktifkan kategori lain lewat API.
const CASH_CATEGORIES = [
  // Cash-in — tidak ada yang berasal dari purchase request
  { categoryName: 'Alokasi Dana dari Klaim Pendapatan', transactionType: 'cash_in',  orderCategory: null,          description: 'Dibuat sistem saat klaim pendapatan alat disetujui Finance' },
  { categoryName: 'Saldo Awal / Injeksi Dana',          transactionType: 'cash_in',  orderCategory: null,          description: 'Saldo pembuka dan penambahan dana langsung dari Finance' },
  { categoryName: 'Koreksi Masuk',                      transactionType: 'cash_in',  orderCategory: null,          description: 'Pengembalian dana order batal, koreksi selisih kas' },

  // Cash-out — tiga pertama dipetakan dari kategori order purchase request,
  // sehingga cash-out-nya terbentuk otomatis tanpa dipilih manual.
  { categoryName: 'Perbaikan Alat',                     transactionType: 'cash_out', orderCategory: 'repair',      description: 'Sparepart dan jasa untuk menangani kerusakan' },
  { categoryName: 'Perawatan Berkala',                  transactionType: 'cash_out', orderCategory: 'maintenance', description: 'Biaya servis terjadwal per aspek maintenance' },
  { categoryName: 'Stok Gudang',                        transactionType: 'cash_out', orderCategory: 'stock',       description: 'Pembelian persediaan gudang yang belum terikat unit' },
  { categoryName: 'Operasional Divisi',                 transactionType: 'cash_out', orderCategory: null,          description: 'Bukan biaya alat: perkakas, kebutuhan gudang, ATK. Sementara lewat manual_expense' },
  { categoryName: 'Koreksi Keluar',                     transactionType: 'cash_out', orderCategory: null,          description: 'Koreksi saldo yang tercatat kelebihan' },
];

// Kategori biaya kas lapangan (L3) — data master, HANYA dari sini (tanpa endpoint
// kelola). Kategori tidak dihapus: yang tidak dipakai lagi diberi isActive: false.
const FIELD_EXPENSE_CATEGORIES = [
  { categoryCode: 'BBM',            categoryName: 'BBM',            description: 'Solar/bensin untuk genset, pompa, kendaraan operasional lapangan' },
  { categoryCode: 'KONSUMSI',       categoryName: 'Konsumsi',       description: 'Makan, minum, dan snack pekerja di lokasi' },
  { categoryCode: 'TRANSPORT',      categoryName: 'Transport',      description: 'Ongkos angkut orang/barang kecil, tol, parkir' },
  { categoryCode: 'SEWA',           categoryName: 'Sewa',           description: 'Sewa alat bantu kecil, lahan, atau tempat tinggal sementara' },
  { categoryCode: 'PERBAIKAN',      categoryName: 'Perbaikan',      description: 'Perbaikan kecil fasilitas lapangan (bukan alat berat — itu Divisi Alat)' },
  { categoryCode: 'K3',             categoryName: 'K3',             description: 'APD, rambu, P3K, dan perlengkapan keselamatan kerja' },
  { categoryCode: 'MATERIAL-KECIL', categoryName: 'Material Kecil', description: 'Paku, kawat, terpal, dan bahan habis pakai di luar request material' },
  { categoryCode: 'LAIN-LAIN',      categoryName: 'Lain-lain',      description: 'Pengeluaran operasional yang tidak masuk kategori lain — jelaskan di nama baris' },
].map((c) => ({ isActive: true, ...c }));

// Modul manajemen akun — satu-satunya tempat super_admin boleh menulis.
const ACCOUNT_MODULES = ['user', 'role', 'permission'];

// Tidak ada role yang mem-bypass authorize() — hak akses sepenuhnya dari daftar
// ini, sehingga GET /auth/me memantulkan hak akses yang sebenarnya ke frontend.
const ROLE_PERMISSIONS = {
  // Kebijakan 15 Okt 2026: super_admin MEMANTAU. Read di semua modul, CRUD hanya
  // di manajemen akun. Permission role ini dikunci dari API (role.service) dan
  // DISINKRONKAN di bawah — permission tulis yang terlanjur terpetakan dicabut.
  super_admin: PERMISSIONS
    .filter((p) => p.action === 'read' || ACCOUNT_MODULES.includes(p.module))
    .map((p) => `${p.module}:${p.action}`),
  admin: [
    'user:read', 'role:read', 'permission:read',
    'equipment:read', 'workhour:read', 'maintenance:read', 'damage:read',
    'purchase-request:read', 'purchase-request:validate',
    'cash:read',
    // Admin pemilik project dan kontrak tahapan, dan satu-satunya yang boleh
    // memvalidasi progress — sengaja TANPA progress:create supaya pemeriksa
    // tidak bisa mengarang angka yang dia periksa sendiri.
    'project:read', 'project:create', 'project:update',
    'sub-project:read', 'sub-project:create', 'sub-project:update',
    'progress:read', 'progress:validate',
    'equipment-pool:read', 'allocation:read',
    // Admin mereview request internal, dan membuat sendiri request external
    // rental (yang karena itu melewati review Admin). Sengaja TANPA approve —
    // keputusan kuantitas milik Divisi Alat yang tahu ketersediaan unit.
    'equipment-request:read', 'equipment-request:create', 'equipment-request:review',
    // Admin pemilik master material, supplier, dan material pool (Request
    // Material RM-1) — ERD: Admin yang memvalidasi kebutuhan dan menentukan supplier.
    'material:read', 'material:create', 'material:update',
    'supplier:read', 'supplier:create', 'supplier:update',
    'material-pool:read', 'material-pool:create', 'material-pool:update',
    // Admin di meja validasi request material (RM-2/RM-3): kuantitas, rincian
    // biaya, teruskan ke Finance. Tanpa create (pengaju = Lapangan) dan
    // tanpa approve (milik Finance)
    'material-request:read', 'material-request:validate',
    // Admin memantau stok material tahapan (RM-5) — tanpa mencatat mutasi
    'material-stock:read',
    // Pemilik halaman Files (L8) — dokumen project dikelola Admin kantor
    'project-file:read', 'project-file:create', 'project-file:update', 'project-file:delete',
    // Admin mengelola pekerja & penugasan, tapi TIDAK menulis log — dia yang akan
    // memeriksanya di klaim upah (P4)
    'worker:read', 'worker:create', 'worker:update', 'worker:delete', 'labor-log:read',
    // Admin memeriksa pengajuan dana lapangan lalu meneruskan/menolak — tanpa approve
    'field-cash:read', 'field-cash:validate',
    // Admin memeriksa kehadiran & upah di klaim (P1) lalu meneruskan — tanpa approve
    'labor-claim:read', 'labor-claim:validate',
    // Admin pemilik project & kontrak membuat tagihan klien — tanpa verify (milik Finance)
    'income:read', 'income:create',
    // Admin pemilik master karyawan tetap (F26) — TANPA compensation/payroll: nominal gaji milik Finance (F29)
    'employee:read', 'employee:create', 'employee:update',
    // Admin mengajukan kasbon karyawan — keputusan & pencairan milik Finance
    'cash-advance:read', 'cash-advance:create',
    // Data lapangan tahapan (progress, log tenaga kerja, jam kerja, stok) hanya lewat akses
    // tahapan yang disetujui Lapangan — dijaga stage-access.guard.js
    'stage-access:read', 'stage-access:request',
    // Timesheet rental external dicatat Admin (kontrak sewa milik Admin); jam kerja tahapan tetap lewat akses
    'rental-workhour:create',
  ],
  // Finance hanya menyentuh sisi persetujuan dana, bukan operasional alat
  // `cash:read` dipakai layar approval untuk menampilkan proyeksi saldo setelah
  // pencairan. Finance tidak mencatat kas manual — itu milik Divisi Alat.
  // Finance perlu membaca kontrak dan progress karena keduanya dasar tagihan
  // klien yang akan dia proses di modul Income (Build Order langkah 6).
  finance: ['purchase-request:read', 'purchase-request:approve', 'equipment:read', 'cash:read',
    'project:read', 'sub-project:read', 'progress:read',
    // Finance menyetujui dana material (RM-3), jadi perlu membaca master & pool
    'material:read', 'supplier:read', 'material-pool:read', 'material-request:read',
    // Finance memutuskan paket dana request material (RM-3) — super_admin TIDAK
    'material-request:approve',
    // Pemakaian material = biaya proyek yang akan dibaca GL
    'material-stock:read',
    // Upah pekerja = biaya proyek yang akan Finance setujui di klaim upah
    'worker:read', 'labor-log:read',
    // Finance memutuskan izin belanja lapangan (dan kelak memvalidasi laporannya)
    'field-cash:read', 'field-cash:approve',
    // Finance menyetujui klaim upah dan memvalidasi bukti bayarnya (sumber jurnal GL)
    'labor-claim:read', 'labor-claim:approve',
    // Pemilik GL: membaca jurnal, mencatat selisih biaya material, menutup buku bulanan
    'coa:read', 'journal:read', 'journal:adjust', 'accounting-period:close',
    // Finance mengelola akun tambahan; akun sistem (dipakai jurnal otomatis) terkunci di service
    'coa:create', 'coa:update',
    // Pengeluaran yang belum punya modul sendiri (F9) — dibuat = sah + jurnal, koreksi lewat void
    'manual-expense:read', 'manual-expense:create',
    // Finance memverifikasi tagihan klien dan mencatat pembayarannya — tidak membuat tagihan
    'income:read', 'income:verify', 'income-payment:create',
    // Finance memutuskan klaim pendapatan alat — cash-in Kas Alat + jurnal alokasi
    'equipment-claim:read', 'equipment-claim:approve',
    // Finance menggaji karyawan tetap: master karyawan (dikelola bersama Admin), gaji, payroll + jurnal
    'employee:read', 'employee:create', 'employee:update', 'compensation:read', 'compensation:create', 'payroll:read', 'payroll:create', 'payroll:pay',
    // Finance memutuskan kasbon (= mencairkan, bukti wajib) — tidak mengajukan
    'cash-advance:read', 'cash-advance:approve',
    // Rekening pekerja harian hanya terlihat & diisi Finance
    'worker-bank:read', 'worker-bank:update'],
  // Divisi Alat pemilik master alat; workhour hariannya diinput Lapangan
  divisi_alat: [
    'equipment:read', 'equipment:create', 'equipment:update', 'equipment:delete',
    'workhour:read', 'workhour:create', 'workhour:update',
    'maintenance:read', 'maintenance:create', 'maintenance:update', 'maintenance:delete',
    'damage:read', 'damage:create', 'damage:update',
    // Sengaja tanpa validate/approve — pengaju tidak boleh menyetujui sendiri
    'purchase-request:read', 'purchase-request:create', 'purchase-request:update',
    // Divisi Alat pemilik Kas Alat: mencatat pengeluaran tak terduga, membuka
    // saldo, dan mengoreksi. Prerogatifnya, tanpa approval — keputusan 25 Sep.
    'cash:read', 'cash:create', 'cash:update', 'cash:delete',
    // Divisi Alat perlu melihat project dan tahapannya untuk menempatkan alat
    'project:read', 'sub-project:read',
    // Divisi Alat pemilik equipment pool dan yang mengalokasikan ke tahapan —
    // sengaja TANPA allocation:receive, itu wewenang Lapangan yang menerima
    // fisik unitnya di lokasi.
    'equipment-pool:read', 'equipment-pool:create', 'equipment-pool:update',
    'allocation:read', 'allocation:create', 'allocation:update',
    // Divisi Alat memutuskan kuantitas; tidak mengajukan dan tidak mereview Admin
    'equipment-request:read', 'equipment-request:approve',
    // Divisi Alat mengklaim pendapatan jam kerja alatnya setelah tagihan klien lunas
    'equipment-claim:read', 'equipment-claim:create',
  ],
  // Lapangan boleh melihat jadwal servis alat yang mereka pakai, tapi tidak mengelolanya
  // Lapangan belum boleh mencatat kerusakan — laporan masuk lewat telepon ke
  // Divisi Alat. Membuka aksesnya nanti cukup menambah 'damage:create' di sini.
  // Lapangan pencatat realisasi harian — TANPA progress:validate. Yang mencatat
  // tidak memvalidasi; pemisahan yang sama dengan pengaju purchase request yang
  // tidak boleh menyetujui pengajuannya sendiri.
  // Pencatat jam kerja boleh membatalkan log salah ketik (wajib alasan, tercatat siapa)
  lapangan: ['equipment:read', 'workhour:read', 'workhour:create', 'workhour:update', 'maintenance:read', 'damage:read',
    'project:read', 'sub-project:read', 'progress:read', 'progress:create',
    // Lapangan yang menerima unit di lokasi — sengaja TANPA allocation:create,
    // yang mengalokasikan adalah Divisi Alat.
    'equipment-pool:read', 'allocation:read', 'allocation:receive',
    // Lapangan pengaju request internal — tanpa review/approve
    'equipment-request:read', 'equipment-request:create',
    // Lapangan memilih material saat mengajukan request (RM-2) — baca saja
    'material:read', 'supplier:read', 'material-pool:read',
    // Lapangan mengajukan request material (konstruksi & supply) — tanpa validate
    'material-request:read', 'material-request:create',
    // Lapangan memegang surat jalan, jadi mencatat delivery untuk semua jenis
    // request (RM-4, G3). Admin cukup melihat lewat material-request:read.
    'material-delivery:create',
    // Lapangan yang menerima material dan memakainya di lokasi (RM-5)
    'material-receipt:create', 'material-stock:read', 'material-stock:create',
    // Lapangan bertemu orangnya: mendaftarkan, menugaskan, mencatat kehadiran harian.
    // Tanpa worker:delete — mengeluarkan pekerja cukup lewat endDate (P4/P5)
    'worker:read', 'worker:create', 'worker:update',
    'labor-log:read', 'labor-log:create', 'labor-log:update', 'labor-log:delete',
    // Lapangan pengaju dana operasional — tanpa validate/approve
    'field-cash:read', 'field-cash:create',
    // Lapangan mengajukan klaim upah, membayar pekerja, lalu mengunggah bukti
    'labor-claim:read', 'labor-claim:create',
    // Lapangan memutuskan akses tahapan yang diajukan Admin
    'stage-access:read', 'stage-access:approve'],
};

async function main() {
  console.log('Seeding roles...');
  for (const role of ROLES) {
    await prisma.role.upsert({ where: { code: role.code }, update: {}, create: role });
  }

  console.log('Seeding permissions...');
  for (const permission of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { module_action: { module: permission.module, action: permission.action } },
      update: { label: permission.label },
      create: permission,
    });
  }

  console.log('Mapping permissions to roles...');
  const allPermissions = await prisma.permission.findMany();
  const permissionByKey = new Map(allPermissions.map((p) => [`${p.module}:${p.action}`, p]));

  for (const [roleCode, keys] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await prisma.role.findUnique({ where: { code: roleCode } });

    // Role lain hanya ditambah (Admin boleh menambah permission lewat API).
    // super_admin DISINKRONKAN: permission-nya dikunci dari API, jadi daftar di
    // atas adalah satu-satunya sumber — sisanya dicabut.
    if (roleCode === 'super_admin') {
      const allowedIds = keys.map((k) => permissionByKey.get(k)?.id).filter(Boolean);
      const { count } = await prisma.rolePermission.deleteMany({
        where: { roleId: role.id, permissionId: { notIn: allowedIds } },
      });
      if (count) console.log(`  super_admin: ${count} permission di luar kebijakan dicabut`);
    }

    for (const key of keys) {
      const permission = permissionByKey.get(key);
      if (!permission) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
    }
  }

  console.log('Seeding super admin user...');
  const password = await bcrypt.hash('admin123', 12);
  const admin = await prisma.user.upsert({
    where: { username: 'superadmin' },
    update: {},
    create: {
      username: 'superadmin',
      email: 'admin@ssb-inc.com',
      password,
      fullName: 'Super Administrator',
    },
  });

  const superRole = await prisma.role.findUnique({ where: { code: 'super_admin' } });
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: superRole.id } },
    update: {},
    create: { userId: admin.id, roleId: superRole.id },
  });

  // User demo per role. Tanpa ini alur operasional TIDAK BISA diuji sama
  // sekali: super_admin read-only, jadi semua aksi tulis dijalankan role-nya.
  console.log('Seeding user demo per role...');
  const DEMO_USERS = [
    { username: 'admin',   fullName: 'Admin Kantor',      email: 'admin.kantor@ssb-inc.com', role: 'admin' },
    { username: 'finance', fullName: 'Staf Finance',      email: 'finance@ssb-inc.com',      role: 'finance' },
    { username: 'alat',    fullName: 'Staf Divisi Alat',  email: 'divisi.alat@ssb-inc.com',  role: 'divisi_alat' },
    { username: 'lapangan',fullName: 'Staf Lapangan',     email: 'lapangan@ssb-inc.com',     role: 'lapangan' },
  ];

  for (const demo of DEMO_USERS) {
    const user = await prisma.user.upsert({
      where: { username: demo.username },
      update: {},
      create: {
        username: demo.username,
        email: demo.email,
        password,
        fullName: demo.fullName,
      },
    });
    const role = await prisma.role.findUnique({ where: { code: demo.role } });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      update: {},
      create: { userId: user.id, roleId: role.id },
    });
  }

  console.log('Seeding kategori kas...');
  for (const category of CASH_CATEGORIES) {
    await prisma.equipmentCashCategory.upsert({
      where: {
        categoryName_transactionType: {
          categoryName: category.categoryName,
          transactionType: category.transactionType,
        },
      },
      update: { description: category.description, orderCategory: category.orderCategory },
      create: category,
    });
  }

  console.log('Seeding kategori biaya lapangan...');
  for (const category of FIELD_EXPENSE_CATEGORIES) {
    const { categoryCode, ...fields } = category;
    await prisma.fieldExpenseCategory.upsert({ where: { categoryCode }, update: fields, create: category });
  }

  // Sebelum seeder alur kerja: validasi/approve demo di bawah langsung menjurnal
  console.log('Seeding chart of accounts...');
  for (const account of CHART_OF_ACCOUNTS) {
    const { accountCode, ...fields } = account;
    await prisma.chartOfAccount.upsert({ where: { accountCode }, update: fields, create: account });
  }

  console.log('Seeding demo data Divisi Alat...');
  await seedDivisiAlatDemo(admin.id);

  // Dijalankan SETELAH Divisi Alat: seeder Project memasukkan unit alat ke pool
  // dan mencatat jam kerjanya, jadi butuh master alat sudah ada.
  await seedProjectDemo(admin.id);
  await seedMaterialDemo(admin.id);
  // Terakhir: butuh project, alat, material, dan user demo per role di atas.
  await seedWorkflowDemo();
  // Setelah alur kerja: tagihan dibaca dari progress tervalidasi & jam kerja rental
  await seedIncomeDemo();
  await seedPayrollDemo();
  await seedManualExpenseDemo();

  console.log('Seed complete.');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(async () => {
    await prisma.$disconnect();
    await appPrisma.$disconnect();
  });
