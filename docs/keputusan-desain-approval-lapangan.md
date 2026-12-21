# Keputusan Desain — Approval Center Lapangan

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
