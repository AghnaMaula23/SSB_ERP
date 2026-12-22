# Keputusan Desain — Approval Center Lapangan

> **DIGANTI 21 Desember 2026 — lihat bagian A di bawah.** Bagian L1–L… sesudahnya adalah
> rancangan 7 Des (pengajuan per perubahan + jalankan ulang handler) yang tidak dipakai lagi;
> disimpan sebagai riwayat. Tabel `project_change_requests` masih ada di DB sampai FE pindah
> (DROP tertunda, backlog-fe E40).

## A. Akses tahapan Admin (berlaku sejak 21 Des 2026)

Kode `apps/api/src/modules/stage-access/`, endpoint `/api/stage-access-grants`, migrasi
`20261221100000_sub_project_access_grants`.

**Model bisnis (keputusan pemilik):** Admin membuat project dan mengelola header, kontrak, dan
status project/tahapan **langsung**. Data lapangan (progress, log tenaga kerja, jam kerja alat,
mutasi stok) milik Divisi Lapangan. Admin boleh **meminta akses ke satu tahapan**; setelah
Lapangan menyetujui, Admin menginput data lapangan tahapan itu **langsung, atas namanya
sendiri**, menggantikan Lapangan. Alur validasi tetap: progress yang diinput Admin tetap divalidasi
Admin seperti biasa (validator boleh orang yang sama — diterima sadar).

| Keputusan | Pilihan |
|---|---|
| A1 Cakupan | Per **tahapan** |
| A2 Masa berlaku | Sampai **dicabut** Lapangan (atau dilepas Admin) **atau tahapan ditutup** — yang kedua diturunkan dari status tahapan (`isActive`), tidak disimpan |
| A3 Isi akses | Progress (create/update), log tenaga kerja (create/update/delete), jam kerja alat internal_project (create/void), mutasi stok (create/cancel) |
| A4 Tanpa akses | Header/kontrak/status project & tahapan, master pekerja, penugasan pekerja (Admin memegang `worker:*` sejak sebelum 7 Des), lampiran supply. Jam kerja rental/manual tidak punya tahapan → akses tidak berlaku. **Timesheet rental external dicatat Admin** (22 Des 2026) lewat permission sempit `rental-workhour:create` (route rental-sheet + batal log `external_rental`), bukan `workhour:create` |
| A5 Penyetuju | **Semua** user Lapangan (`stage-access:approve`) — sistem tidak punya penugasan user ke project (`field_pic_id` dibuang 16 Okt 2026). Pengaju tidak boleh memutuskan sendiri |

**Mekanisme:** `authorizeStage(permission, stageOf.x)` (`stage-access.guard.js`) menggantikan
`authorize` di route data lapangan. Pemegang permission aslinya lolos seperti biasa; pemegang
`stage-access:request` lolos hanya dengan akses aktif ke tahapan yang disentuh request (dibaca dari
param/body/baris lama). Tidak ada penyimpanan request dan tidak ada replay, jadi temuan review
9bfb06c hilang dengan sendirinya: eskalasi hak akses (replay tanpa `authorize`), approval tidak
atomik, dan pelaku tercatat = penyetuju.

**Status:** `requested → approved | rejected | cancelled`, `approved → revoked`. Satu pengajuan/akses
hidup per (tahapan, user) — partial unique `sub_project_access_grants_live_key`. CHECK: keputusan
lengkap, tolak & cabut wajib beralasan. Pengajuan & persetujuan mengunci baris `sub_projects` FOR
SHARE (penutupan tahapan memakai FOR UPDATE), jadi tidak lahir akses di tahapan yang baru ditutup.
Pengajuan yang masih `requested` TIDAK menahan penutupan tahapan.

**Konsekuensi yang diterima:** aturan service yang sudah ada tetap berlaku untuk Admin, mis. mutasi
stok hanya bisa dibatalkan pencatatnya sendiri.

---

Dibangun 7 Desember 2026 (migrasi `20261207090000_project_change_requests`, kode
`apps/api/src/modules/project-change/`, FE `lapangan/pages/ChangeRequest*Page.jsx`).

## L1. Apa yang diatur

Admin boleh menambah/mengubah/menghapus data **di dalam project**, tetapi tidak langsung
tersimpan: perubahan menjadi **pengajuan** yang menunggu persetujuan Divisi Lapangan.

| Kelompok | Operasi (kunci registry) |
|---|---|
| Header project (konstruksi, rental, supply) | `project.update`, `project.status` |
| Tahapan | `sub-project.create`, `sub-project.update`, `sub-project.status` |
| Pekerja & penugasan | `worker.create/update/delete`, `assignment.create/update/delete` |
| Progress harian | `progress.create`, `progress.update` |
| Log tenaga kerja | `labor-log.create/update/delete` |
| Jam kerja alat | `workhour.create`, `workhour.rental-sheet`, `workhour.void` |
| Stok material | `material-stock.create`, `material-stock.cancel` |

**Tidak** lewat pengajuan: membuat project baru (belum ada "di dalam project"), unggah/hapus
foto surat supply (lampiran — multipart tidak bisa disimpan sebagai JSON), equipment/material
pool, alokasi alat, request material/alat.

## L2. Cara kerja — "jalankan ulang handler route yang sama"

- Route tulis memakai `changeGate(op)` (pengganti `authorize`) dan `changeHandler(op, controller.x)`.
- Pemegang `project-change:request` (Admin) lolos gerbang, **validator route tetap berjalan**,
  lalu `params` + `body` hasil sanitasi disimpan ke `project_change_requests` → jawaban **202**
  `{ meta: { pendingApproval: true } }`.
- Pemegang permission aslinya (Lapangan) tetap menulis langsung — tidak ada perubahan perilaku.
- Saat Lapangan menyetujui, handler controller yang sama dipanggil dengan req/res tiruan.
  Aturan bisnis tetap hidup di service modul sumber; tidak ada validator yang digandakan.
- Data yang lahir tercatat **atas nama penyetuju** (Lapangan, penanggung jawab realisasi);
  pengajunya tersimpan di pengajuan. Konsekuensi: pembatalan mutasi stok hanya berhasil bila
  yang menyetujui adalah pencatat mutasinya (aturan `material-stock.service` tidak diubah).

## L3. Status & konkurensi

`pending → approved | rejected | cancelled`. Menyetujui = `claimTransition` pending→approved
dulu (dua penyetuju tidak menjalankan dua kali), baru handler dijalankan. Kalau handler menolak
(data sudah berubah, tahapan sudah selesai, dst.), status **kembali `pending`** dengan
`last_error`, supaya Lapangan menolak dengan alasan atau Admin membatalkan & mengajukan ulang.
Menolak wajib alasan (validator + CHECK). Pengaju tidak boleh memutuskan pengajuannya sendiri.

## L4. Permission

| Permission | Role |
|---|---|
| `project-change:read` | admin, lapangan, super_admin (read) |
| `project-change:request` | admin |
| `project-change:approve` | lapangan |

Ditambahkan di seeder **dan** di migrasi (database berjalan langsung aktif tanpa seed ulang).

## L5. Frontend

- `api.js` melempar `PendingApprovalError` untuk 202 + event global; `PendingChangeToast`
  menampilkan notifikasi. Layar yang mengenalnya kembali ke halaman sebelumnya — isi pengajuan
  tidak pernah diperlakukan sebagai data project.
- `canChange(permission)` membuka tombol tulis untuk Admin; `FormPage needsApproval` mengganti
  tombol jadi "Ajukan ke Lapangan" dengan keterangan.
- Lapangan: menu **Approval Center** (`#/lapangan/approval`). Admin: Pusat Approval › tab
  **Pengajuan ke Lapangan** (`#/admin/approvals/lapangan`) untuk memantau & membatalkan.

## L6. Pengujian (7 Des 2026, database bersama, API lokal)

24 cek API lulus: 202 tanpa menulis data, 403 untuk finance/admin-approve/lapangan-cancel,
approve → data lahir, approve ulang 409, reject tanpa alasan 400, data tetap setelah ditolak,
cancel oleh pengaju, payload invalid tetap 400, target tidak ada 404 saat mengajukan, gagal
diterapkan → kembali pending + `last_error`. UI: ubah project uji sebagai Admin → notifikasi &
tab Pengajuan; Lapangan melihat perbandingan sebelum/diajukan lalu menolak. Jejak uji di
database: PCR-000001…000006 (pekerja uji dibuat lalu dihapus lewat pengajuan).
