# Backlog Frontend — ConstructERP

Terakhir diperbarui: 19 Oktober 2026 (audit ulang FE↔BE, lihat E27).

Berisi apa yang **backend sudah
sediakan** tapi FE belum pakai, dan di mana bentuk data FE berbeda dari API.

**Dokumen pendamping:**
- `purchase-request-schema.md` S7 — bentuk payload purchase request

---

## Cara memanggil API

Sudah ada dan jangan diubah: `apiRequest()` di `src/services/api.js` sudah
memasang `Authorization: Bearer <token>` dari localStorage dan melempar
`ApiError` berisi `status` dan `errors`. Prefix modul alat ada di
`alatService.js`:

```js
const ALAT_API_PREFIX = import.meta.env.VITE_ALAT_API_PREFIX || '/api/equipment';
```

Semua endpoint di dokumen ini memakai prefix itu.

### Bentuk response yang konsisten di seluruh API

```jsonc
// Satu objek — 200/201
{ "success": true, "message": "Berhasil", "data": { } }

// Daftar berhalaman — 200
{ "success": true, "data": [ ], "meta": { "total": 42, "page": 1, "limit": 20, "totalPages": 3 } }

// Gagal validasi — 400
{ "success": false, "message": "Validasi gagal",
  "errors": [ { "field": "amount", "message": "Nominal harus lebih dari 0" } ] }

// Gagal lain — 401/403/404/409
{ "success": false, "message": "penjelasan yang bisa langsung ditampilkan ke pengguna" }
```

Pesan pada `message` ditulis untuk dibaca pengguna akhir, bukan hanya developer —
boleh ditampilkan apa adanya.

---

## Urutan pengerjaan yang disarankan

Urutan prioritas ada di **E17**.

**Sudah selesai, jangan dikerjakan lagi:** E1, E2, E4 (Purchase Order), E4c (Kas Alat),
E8, E22 bagian 1, dan bagian Project pada E4b. E3 tinggal `ModuleSelection.jsx`.

---

## E1. Kaitan order pembelian pada reset maintenance — BERES

`ResetMaintenancePage.jsx` dulu mengirim `purchaseOrderId` + `purchaseOrderCode`
ke `POST /equipment/maintenance-records`. Backend menamainya `purchaseRequestId`,
jadi keduanya diabaikan tanpa error — request balas `201` tapi
`purchase_request_id` tersimpan `null`.

**Sudah dikerjakan 28 Sep:** kedua field dihapus dari payload, bukan sekadar
diganti nama. Sebabnya `selectedPurchaseOrderId` berasal dari mock localStorage,
bukan id purchase request sungguhan — diuji, mengirimnya justru dibalas **409**
karena foreign key. Mengganti nama saja akan mengubah kehilangan data diam-diam
menjadi kegagalan total.

**Selesai:** `ResetMaintenancePage.jsx` sekarang mengirim `purchaseRequestId` dari
PO hasil `GET /api/equipment/purchase-requests`, jadi kaitan "servis ini dibiayai
order yang mana" tercatat.

## E2. Reset jadwal servis lewat penyelesaian kerusakan — DITUTUP

Catatan sebelumnya keliru. FE tidak mengirim `maintenanceSettingId` saat resolve
kerusakan, dan itu **memang benar**: reset perawatan rutin adalah aksi manual
terpisah di halaman Maintenance, dan aspek perawatan tidak boleh menumpang order
perbaikan karena kategori ordernya berbeda.

Yang salah justru backend — `PUT /damage-logs/{id}/resolve` masih *menerima*
parameter itu dan akan mereset counter kalau dikirim. Pengamanan yang bergantung
pada kebetulan FE tidak mengirimnya.

**Sudah dikerjakan 28 Sep:** parameter dibuang dari service dan validator.
Mengirimnya sekarang dibalas 400 dengan pesan yang mengarahkan ke halaman
Maintenance. Aturannya ditegakkan, bukan diharapkan.

## E3. `hasPermission()` mem-bypass super_admin — SEBAGIAN BERES (19 Okt 2026)

> **Status 19 Okt 2026:** `permissions.js` sudah beres (hanya membaca `permissions`).
> **Sisa:** `ModuleSelection.jsx:17-19` masih memakai `isSuperAdmin` untuk membuka
> kartu modul. Ganti dengan cek permission `equipment:read` / `project:read` saja —
> super_admin sudah memegang semua `:read`, jadi aksesnya tidak berubah.

`apps/web/src/services/permissions.js`:

```js
return user.roles?.includes('super_admin') || user.permissions?.includes(permission);
```

**Kebijakan backend berubah 15 Okt 2026: super_admin hanya memantau** — `*:read`
di semua modul, CRUD hanya di manajemen akun. Backend tidak lagi punya bypass
apa pun (`authorizeStrict` dihapus), dan 36 permission tulis super_admin sudah
dicabut dari database.

Akibatnya bypass di FE sekarang salah **di semua modul**: super_admin melihat
tombol tambah/ubah/setujui di mana-mana, menekannya, lalu dapat 403 dengan pesan
"super_admin hanya bisa melihat data dan mengelola akun sistem".

Perbaikan: hapus `user.roles?.includes('super_admin') ||` — cukup
`user.permissions?.includes(permission)`. Permission super_admin di
`/api/auth/me` sudah mencerminkan hak aksesnya yang sebenarnya.
`ModuleSelection.jsx` (`isSuperAdmin`) juga perlu ditinjau: super_admin boleh
masuk semua modul, tapi hanya untuk melihat.

Ikut berubah: role akun sendiri tidak bisa diubah (403), dan super_admin tidak
bisa digabung role lain (409) — layar manajemen user perlu menampilkan pesan itu.

## E4. Integrasi Purchase Order — BERES (commit 2d6b0c9, 33d0070)

`purchaseOrderService.js` sekarang memakai kontrak baru: `orderCategory` di
header plus tabel item per kategori (`repairItems` / `maintenanceItems` /
`stockItems`). Diverifikasi 9 Okt: 20 kemunculan pola kontrak baru, nol
localStorage.

Catatan lama tentang payload bentuk ERD lama yang menyebabkan 400 sudah tidak
berlaku dan dihapus dari dokumen ini.

## E4b. `incomeClaimService` masih mock — WAJAR, bukan utang FE

`incomeClaimService.js` sepenuhnya localStorage (5 pemanggilan, nol API).
**Ini belum bisa dikerjakan** — backend Income & Klaim Pendapatan Alat baru
Build Order langkah 6. Biarkan sampai modulnya ada.

`projectService.js` (modul alat) yang dipakai layar klaim **masih mock terselubung** —
lihat **E9** butir 2.

## E4c. Kas Alat — BERES (commit 33d0070)

`kasService.js` sudah tidak ada; digantikan `cashService.js` yang memanggil
`/api/equipment/cash`. Diverifikasi 9 Okt: nol localStorage.

## E4d. `maintenanceThresholdService` masih localStorage — endpoint TERSEDIA 16 Okt 2026

`maintenanceThresholdService.js` sepenuhnya localStorage, jadi ambang servis yang
diubah lewat layar ini tidak pernah sampai ke database dan hitung mundur
maintenance di backend tidak ikut bergerak. Sejak 16 Okt 2026 backend memakai
model yang sama dengan layar ini (ambang per **jenis alat × aspek**), dan layarnya
**dipertahankan**. Yang perlu dikerjakan:

| Fungsi di `maintenanceThresholdService.js` | Ganti dengan |
|---|---|
| `getTypeThresholds()` | `GET /api/equipment/maintenance-thresholds` (bentuk baris sama: `equipmentTypeId`, `maintenanceAspectId`, `thresholdValue`, `updatedAt`) |
| `getTypeThreshold(typeId, aspectId)` | cari dari hasil list di atas |
| `saveTypeThreshold({ equipmentTypeId, maintenanceAspectId, thresholdValue })` | `PUT /api/equipment/types/{typeId}/maintenance-thresholds/{aspectId}` `{ thresholdValue }` — tambah atau ubah |
| `deleteTypeThreshold(typeId, aspectId)` | `DELETE` path yang sama |

- Ketiganya jadi `async` → tambahkan `await` di `MaintenanceThresholdPage.jsx`.
- Form "buat aspek" di layar yang sama: **buang isian default threshold** — dikirim
  `defaultThresholdValue` sekarang ditolak 400. Fallback localStorage di
  `createMaintenanceAspect` dibuang juga (E4e).
- Prefill `aspect?.defaultThresholdValue` di `MaintenanceThresholdPage.jsx:59`
  selalu kosong (kolomnya sudah tidak ada di respons) — buang juga.
- Setting per unit **tidak lagi dibuat/dihapus manual**: backend membuatkannya
  otomatis saat unit didaftarkan. `POST /items/:itemId/maintenance-settings` dan
  `DELETE /maintenance-settings/:id` sudah tidak ada; `thresholdValue` di
  `PUT /maintenance-settings/:id` ditolak (yang tersisa hanya `isActive`).
- `thresholdValue` di respons setting tetap ada (turunan dari jenis) — grid status
  maintenance tidak perlu diubah.

## E4e. `maintenanceService` setengah API setengah localStorage — PALING RAWAN

Ditemukan 9 Oktober 2026. `maintenanceService.js` punya 1 pemanggilan API DAN 2
pemanggilan localStorage di file yang sama.

Ini lebih berbahaya daripada mock penuh: layar yang sebagian datanya nyata dan
sebagian lagi dari localStorage **terlihat benar** sampai dua sumber itu tidak
sepakat. Mock penuh setidaknya jujur bahwa datanya belum nyata.

Lokasinya (kunci `maintenance_custom_aspects`):

- `createMaintenanceAspect` — kalau request gagal tanpa status HTTP (koneksi),
  aspek disimpan ke localStorage dan dianggap berhasil.
- `getMaintenanceAspects` (baris 95) — **menggabungkan** hasil API dengan aspek
  localStorage. Inilah yang membuat datanya tampak benar padahal dua sumbernya bisa
  bertentangan: aspek yang tidak pernah ada di database ikut muncul di daftar.

Buang keduanya; kalau API gagal, tampilkan errornya — bukan dibiarkan hibrida.

## E5. Field `level` dikirim tapi tidak ada di backend — ringan

`DamageLogFormPage.jsx` mengirim `level: 'minor'|'critical'` yang diabaikan
backend. Ini **sesuai desain** — level cuma tampilan FE, dan pemetaannya ke
`stopsOperation: form.level === 'critical'` sudah benar. Cukup dibuang dari
payload supaya tidak menyesatkan pembaca kode.

## E6. Kode mati: `DamageLogModal.jsx`

Sudah tidak diimpor siapa pun sejak halaman form menggantikannya. Versi ini tidak
punya input tanggal dan memaksa `damageDate = hari input` — kalau suatu saat
dipakai lagi tanpa diperiksa, tanggal kejadian akan salah. Sebaiknya dihapus.

## E7. Status dropdown — SUDAH BERES

Catatan sebelumnya soal `available`/`assigned_to_location` **sudah tidak berlaku**.
`EQUIPMENT_STATUS_OPTIONS` kini `operational`/`maintenance`/`retired`, lengkap
dengan peta alias untuk nilai lama.

---

---

# Temuan audit 13 Oktober 2026

Dari audit `feature/be-div-alat` dan push Rafi `72c455a` (modul Admin). Build
dan lint FE bersih; semua path API yang dipanggil modul Admin cocok dengan route.

## E8. Pool item mengirim dan menampilkan kuantitas — BERES (19 Okt 2026)

> **Status 19 Okt 2026:** input "Jumlah" dan pengiriman `requestedQuantity` pool item
> sudah dihapus dari FE. DROP kolom pool item di backend **tidak lagi terblokir FE**.

- `admin/project/pages/PoolItemFormPage.jsx` punya input **"Jumlah"**, dan
  `projectService.addPoolItem` mengirim `requestedQuantity`.
- `admin/project/pages/EquipmentPoolPage.jsx` menampilkan
  `approvedQuantity || requestedQuantity`.

**Satu pool item = satu unit** (`docs/keputusan-desain-request-alat.md`): ia
memegang satu `equipmentItemId` dan satu alokasi menghabiskannya. "Jumlah: 3"
pada satu slot tidak punya arti. Butuh 3 unit → tambah 3 pool item. Kolom
`requested_quantity`/`approved_quantity` pool item dijadwalkan di-DROP; begitu
itu jalan, form ini ditolak backend. **Hapus input dan kolomnya dulu.**

`requestedQuantity` pada Request Alat (`rentalService` → `/api/request-alat`)
**tetap sah** — itu kuantitas item permintaan, bukan pool item.

## E9. `catch` yang diam-diam mengembalikan data palsu — FATAL

Data palsu yang ditampilkan seolah asli ikut tersimpan ke database.

1. **"Dikerjakan oleh" (maintenance & resolve damage).**
   `maintenanceService.getMaintenancePerformedByOptions()` memanggil
   `/api/users`; Divisi Alat tidak punya `user:read` → selalu 403 → FE diam-diam
   menawarkan "Tim Mekanik Internal" / "Admin Divisi Alat", dan nilai itu
   tersimpan ke `maintenance_records.performed_by`.
   **Keputusan 13 Okt: nama mekanik TIDAK dicatat** — tidak ada data master
   mekanik internal maupun eksternal. **Hapus input itu**, jangan kirim
   `performedBy`. Backend sudah opsional, tidak perlu perubahan API.
   Kolomnya dijadwalkan di-DROP bersama contract pool item. Semua lokasinya:
   - `DamageLogActionModal.jsx` — input saat resolve kerusakan
   - `ResetMaintenancePage.jsx` — input, riwayat nama (`performerHistory`), dan payload
   - `DamageLogDetailPage.jsx` — kolom tampilan di riwayat tindakan
   - `alatService.resolveDamageIssue` — **kode mati** (tidak dipanggil di mana pun,
     lihat E17): hapus fungsinya, jangan diperbaiki.
2. **`alat/services/projectService.js`** — path yang benar
   `/api/projects/construction?status=active`. Hapus `DUMMY_PROJECTS`.

Pola umumnya: kalau API gagal, **tampilkan errornya**. Fallback ke data contoh
hanya pantas di layar yang backend-nya memang belum ada, dan harus kelihatan
sebagai contoh.

## E10. Data bisnis damage log disimpan di localStorage

`alat/information/services/damageLogActionService.js`:

- **`damage_log_action_status`** — tombol "selesaikan tindakan" pada riwayat
  tindakan hanya menulis ke browser. User lain tidak melihatnya. Konsepnya juga
  bertentangan dengan desain: `maintenance_record_status` hanya
  `completed`/`cancelled` karena record adalah histori pekerjaan yang SUDAH
  dilakukan, bukan pelacak pekerjaan berjalan. Kalau pelacakan itu dibutuhkan,
  itu keputusan desain baru — bahas dulu.
- **`damage_log_resolve_purchase_refs`** — PO yang dipilih saat resolve
  disimpan lalu **tidak pernah dibaca lagi** (`getResolvePurchaseReferences`
  tidak dipanggil di mana pun). Tautan PO ↔ damage log sudah ada di backend
  (`repairItems[].damageLogId`) dan halaman detail sudah membacanya lewat
  `ordersForDamageLog`.
- FE **mewajibkan** memilih PO approved untuk resolve; backend tidak. Perbaikan
  oleh mekanik internal tanpa pembelian sah di-resolve. Kalau aturan ini
  diinginkan, tempatnya di backend — putuskan dulu.

## E11. Data demo rental & supply tampil bercampur data asli

`rentalDemoService` dan `demoSupplyService` menambahkan baris `demo-N` ke daftar
project asli. Penandanya jelas (`isDemo`, dibersihkan saat logout), jadi bukan
fallback diam-diam — tapi **butuh sakelar untuk mematikannya sebelum produksi**.

## E12. Perubahan perilaku backend yang perlu diikuti FE (13 Okt 2026)

- **Alokasi pool item tanpa unit → 409.** Layar alokasi sebaiknya hanya
  menawarkan pool item yang `equipmentItemId`-nya terisi.
- **Aksi bersamaan → 409** pada approve/validate/reject/cancel PR, resolve/cancel
  damage log, void/edit kas, cancel maintenance record, dan semua aksi Request
  Alat. Tangani 409 dengan memuat ulang data, bukan menampilkannya sebagai gagal
  biasa.
- **`POST /api/auth/register` sekarang butuh login + `user:create`**
  (super_admin). FE tidak memakainya; dicatat supaya tidak ada yang membangun
  layar daftar mandiri.

## E13. API Request Material RM-1 tersedia (13 Okt 2026)

Detail keputusan: `docs/keputusan-desain-request-material.md`.

- **Master:** `GET/POST/PUT /api/materials/types`, `/api/materials/suppliers`,
  dan `GET /api/materials/units`. **Dropdown satuan WAJIB dari `/units`**, jangan
  hardcode `INVENTORY_UNITS` — validator backend memakai daftar yang sama.
- **Satuan milik jenis material (keputusan D1).** Tidak ada input satuan di
  request/delivery/receipt nanti, dan backend menolak `unit` kalau dikirim.
  Tampilkan `unit` dari response **tepat di samping setiap angka kuantitas** —
  itu pengaman utama supaya penginput sadar harus mengonversi (mis. rit → m³).
- **Material pool:** `/api/projects/material-pools` (+ items). Satu baris per
  jenis material per pool. Tidak ada angka total — jangan tampilkan kolom
  "diminta/terkirim/diterima" dari pool; angkanya datang dari modul berikutnya.
- **Supply project:** ~~field `fieldPicId`~~ — dibuang 16 Okt 2026; sekarang
  ditolak 400 kalau dikirim.
- **Data seed asli menggantikan demo (E11):**
  - `RNT-000001` sudah punya equipment pool `POOL-000004` dengan 2 unit
    (SSB-DT-001, SSB-DT-002) dan 10 log jam kerja `external_rental` —
    `rentalDemoService` untuk unit & timesheet bisa diganti
    `/api/projects/equipment-pools?externalRentalProjectId=` dan
    `/api/equipment/items/:id/workhour-logs?sourceType=external_rental`.
  - `SPL-000001` sudah punya material pool `MPL-000001`.
  - `PRJ-000001` punya material pool `MPL-000002`.
  - Delivery dan inventori: API-nya sudah tersedia — lihat E15/E16.
    Kas lapangan dan pekerja **tetap mock** — lihat E21.

## E14. API Request Material RM-2 + guard tahapan (14 Okt 2026)

- **`/api/request-material`**: list, detail, create, cancel, `PUT /:id/admin-validation`
  (Admin mengurangi kuantitas per item, status tetap `submitted`), `PUT /:id/reject`
  (alasan wajib). Diteruskan ke Finance & approval menyusul di RM-3.
- **Material dipilih bebas dari master** (`/api/materials/types?isActive=true`),
  tidak harus ada di pool. Satu jenis material sekali per request.
- **Jangan kirim `unit`** — ditolak 400. Tampilkan `unit` dari response di samping
  setiap kuantitas; tampilkan `effectiveQuantity` sebagai kuantitas yang berlaku
  (= `adminValidatedQuantity` kalau Admin mengubahnya, selain itu = diminta).
- **Supply:** ~~hanya PIC~~ — sejak 16 Okt 2026 Lapangan mana pun boleh mengajukan.
- **`rejectedBy`** (`admin`/`finance`) menggantikan dua status penolakan ERD.
- **Tahapan:** mengaktifkan tahapan saat tahapan lain di project yang sama masih
  `active` sekarang **409**. Tawarkan "tutup tahapan aktif dulu" di layar.

---

## E15. Form ritase / surat jalan pindah ke Divisi Lapangan (16 Okt 2026)

`admin/supply/pages/DeliveryFormPage.jsx` + `deliveryMockService.js` mencatat ritase
supply dari menu **Admin** dan di localStorage. Keputusan RM-4: delivery dicatat
**Divisi Lapangan** untuk konstruksi maupun supply (tanpa PIC).
Saat API RM-4 tersedia:

- Form pindah ke menu Lapangan; Admin cukup melihat.
- Wajib melampirkan **file surat jalan** (PDF/JPG/PNG/WebP, maks 10 MB; HEIC ditolak).
- Delivery terikat ke **request material yang sudah approved** dan satu item-nya —
  material tidak lagi dipilih bebas dari daftar `MATERIALS`.
- Supplier wajib; nomor surat jalan unik per supplier (bukan per project).
- Tidak ada edit bebas: koreksi = batalkan (dengan alasan) lalu catat ulang.

**API tersedia (16 Okt 2026)** — detail di Swagger tag *Material Delivery* & *Files*:

- `POST /api/material-deliveries` — **multipart/form-data**: field teks +
  file di field `deliveryNote`. Jangan set header `Content-Type` manual (biarkan
  browser menambahkan boundary). Wajib: `materialRequestItemId`, `supplierId`,
  `deliveredQuantity`, `deliveryNoteNumber`, `deliveryNoteDate`, `vehicleNumber`,
  `driverName`.
- `GET /api/material-deliveries?materialRequestId=&externalSupplyProjectId=&subProjectId=&cancelled=`
  — pengganti `listDeliveries(projectId)` di mock.
- `PUT /:id/delivery-note` (multipart, ganti file) dan `PUT /:id/cancel` `{ reason }` —
  hanya pencatatnya.
- Menampilkan file: `GET /api/files/{deliveryNoteFile.id}/url` → buka `data.url`
  (berlaku 5 menit; minta ulang setiap kali dibuka, JANGAN disimpan).
- Detail request material kini memuat per item `deliveredQuantity` &
  `deliveryCount` — boleh melebihi `effectiveQuantity`.
- `suggestNoteNo` di mock tidak punya padanan: nomor surat jalan diterbitkan
  supplier, jadi diketik dari dokumen fisiknya.

---

## E16. Penerimaan material & Inventory tahapan pakai API (16 Okt 2026)

API RM-5 tersedia (Swagger tag *Material Receipt* & *Material Stock*).

**Penerimaan** — layar baru di menu Lapangan, dari daftar delivery yang `receipt: null`:
- `POST /api/material-receipts` **multipart**: `materialDeliveryId`, `receivedAt`
  (waktu), `receivedQuantity` (yang datang), `acceptedQuantity` (diterima baik),
  bukti **wajib 1–5 file** di field `proofs`. Supply: `externalReceiverName` wajib
  (penerima di klien); konstruksi: jangan kirim kolom penerima eksternal.
- Delivery yang sudah diterima tidak bisa dibatalkan/diganti surat jalannya — sembunyikan
  tombolnya kalau `delivery.receipt` terisi.

**Inventory tahapan** (`admin/project/pages/Inventory*.jsx` + `fieldMockService.js`)
perlu dirombak, bukan sekadar diganti endpoint:
- Tidak ada "Tambah Barang": material berasal dari **master jenis material**, dan
  baris stok muncul sendiri begitu ada receipt atau mutasi. Nama bebas, kategori,
  satuan sendiri, dan **stok awal** dibuang — stok awal = `adjustment_in` beralasan.
- **Stok minimum** belum ada di backend (future feature) — sembunyikan dulu.
- Saldo: `GET /api/material-stock?subProjectId=` → `received`, `adjustmentIn`,
  `used`, `adjustmentOut`, `balance` per material.
- Mutasi: `POST /api/material-stock/movements` dengan `movementType`
  `used` | `adjustment_in` | `adjustment_out` (koreksi wajib `notes`). Stok tidak
  boleh minus → 409, tampilkan pesannya.
- Salah input: `PUT /api/material-stock/movements/:id/cancel` `{ reason }` — bukan
  mencatat mutasi lawan.
- Riwayat stok masuk = `GET /api/material-receipts?subProjectId=`; riwayat mutasi =
  `GET /api/material-stock/movements?subProjectId=`. Gabungkan di layar kalau perlu.

---

# Hasil audit FE↔BE 16 Oktober 2026 (report.md)

## E17. Daftar perbaikan WAJIB — mencegah bug, tanpa fitur baru

Kriteria: merusak data, menampilkan data palsu, atau membuat alur macet. Urutan =
prioritas.

| # | Butir | Bug yang dicegah |
|---|---|---|
| 1 | **E9a** `alat/services/projectService.js` `getClaimableProjects`: memanggil `/api/projects?status=accepted` (tidak ada) lalu jatuh ke `DUMMY_PROJECTS`. Yang benar: `/api/projects/construction?status=active`, dan **hapus fallback dummy** | Klaim dibuat untuk project palsu |
| 2 | **E9b** buang isian "dikerjakan oleh" (`performedBy`) maintenance beserta `getMaintenancePerformedByOptions` (`/api/users` selalu 403 untuk divisi_alat lalu jatuh ke nama palsu) | Nama palsu tersimpan; kolom `performed_by` dijadwalkan DROP |
| 3 | **E4e** hapus fallback localStorage di `maintenanceService.js` | Aspek "tersimpan" padahal tidak ada di database |
| 4 | **E10** status tindakan damage & kaitan PO di localStorage; aturan FE "wajib PO approved untuk resolve" tidak ada di backend | Tidak terlihat user lain; aturan berbeda |
| 5 | ~~**E8** hapus input "Jumlah" pool item~~ — **BERES 19 Okt** | Memblokir migrasi backend |
| 6 | **E3** bypass super_admin — `hasPermission` **beres**, sisa `ModuleSelection` | Tombol tulis selalu berakhir 403 |
| 7 | **E4d** sambungkan layar ambang per jenis ke API (lihat E4d) | Angka ambang tidak pernah sampai ke database |
| 8 | **E11** data demo rental/supply bercampur data asli | User tidak bisa membedakan kontrak asli dari contoh |

**Tidak perlu sekarang** (tidak menimbulkan bug, bersihkan sambil lalu): kode mati
`resolveDamageIssue` di `alatService.js` (mengirim `maintenanceSettingId` yang
ditolak 400 kalau terisi), `sort/order` di `maintenanceService.js` (tidak dibaca
backend), E5 (`level`), E6, log aktivitas.

**Fitur pertama setelah daftar di atas:** layar **Finance approve PR**
(`PUT /api/equipment/purchase-requests/:id/approve` + nominal aktual, dan reject
oleh Finance). Tanpa ini alur Divisi Alat tidak pernah selesai — PR berhenti di
`waiting_finance_approval`, jadi cash-out Kas Alat dan reset maintenance berbasis PO
tidak pernah terjadi.

## E18. Form "Unit Baru" rental & form supply disederhanakan

Form terlalu detail dan masih merujuk konteks project konstruksi. Untuk request alat
`external_rental`, backend hanya butuh: `equipmentTypeId`, `requestedQuantity`,
`neededDate`, `locationDetail`, `estimatedWorkhours` (opsional), catatan.

- **Preferensi merek/model dibuang** — wewenang Divisi Alat memilih unit, bukan
  Admin/Lapangan saat mengajukan.
- **Operator & paket (include solar / supir saja)** tetap dititipkan di catatan
  untuk sekarang. Keduanya menentukan **biaya internal** (bayaran supir, BBM
  ditanggung atau tidak), bukan tagihan klien — tarif alat ke klien hanya
  workhour × rate. Kolom aslinya dirancang bersama modul pemakainya: Finance Field
  & Labor Payroll (Build Order 7).
- Form supply: buang isian yang merujuk tahapan/project konstruksi dengan cara yang sama.

## E19. API Request Material RM-3 tersedia (15 Okt 2026) — belum punya entri sebelumnya

Detail di Swagger tag *Request Material* dan `docs/keputusan-desain-request-material.md` (F1–F5).

- **Admin — rincian biaya** `PUT /api/request-material/:id/costs` `{ costs: [...] }`:
  MENGGANTI seluruh daftar, hanya selama `submitted`. `costType`:
  `material_cost` | `driver_fee` | `delivery_fee` | `loading_unloading_fee` |
  `fuel_cost` | `other`. `material_cost` wajib menunjuk `materialRequestItemId`
  (tepat satu per item); jenis lain TIDAK boleh menunjuk item. `amount` > 0.
- **Admin — teruskan** `PUT /:id/submit-to-finance` `{ notes? }`: ditolak 400 kalau
  ada item tanpa `material_cost` (pesan menyebut itemnya). Setelah ini kuantitas &
  biaya terkunci.
- **Finance — setujui** `PUT /:id/approve` `{ notes?, materialPoolId? }`
  (permission `material-request:approve`). Nominal yang disetujui = yang diajukan —
  **tidak ada isian nominal aktual** (beda dengan PR Divisi Alat). `materialPoolId`
  hanya wajib kalau project punya lebih dari satu material pool aktif (400 menyebut
  pilihannya).
- **Finance — tolak** `PUT /:id/reject` `{ notes }` pada status `waiting_finance_approval`.
- **Pemisahan tugas:** Admin yang meneruskan paket tidak bisa menyetujuinya walau
  akunnya juga ber-role finance (403). Sembunyikan tombol approve kalau
  `adminReviewedBy.id` = user login.
- Respons detail memuat `costs[]` dan `totalCostAmount` (dihitung, tidak disimpan);
  list memuat `totalCostAmount` per baris untuk antrean Finance.

## E20. API tersedia, belum ada layarnya (audit 16 Okt 2026)

Bukan bug — fitur yang menunggu layar. Dikelompokkan menurut pemakai; kartu
**Divisi Lapangan** dan **Divisi Finance** di `ModuleSelection.jsx` masih
placeholder, dan sebagian besar butir di bawah milik dua role itu.

**Alur bisnis (prioritas):**

| Layar | Endpoint | Pemakai |
|---|---|---|
| Finance approve/reject PR + nominal aktual | `PUT /api/equipment/purchase-requests/:id/approve` \| `/reject` | Finance — **paling mendesak**, lihat E17 |
| Request Alat — review Admin | `PUT /api/request-alat/:id/admin-review` | Admin |
| Request Alat — keputusan Divisi Alat | `PUT /api/request-alat/:id/equipment-review` | Divisi Alat |
| Request Alat — pengajuan `internal_project` (sekarang hanya `external_rental`) | `POST /api/request-alat` | Lapangan |
| Request Material RM-2/RM-3 | E14, E19 | Lapangan, Admin, Finance |
| Delivery, Penerimaan, Stok | E15, E16 | Lapangan |
| Master material & supplier | `/api/materials/types` \| `/units` \| `/suppliers` | Admin |
| Material pool | `/api/projects/material-pools` | Admin |

**Administrasi & pelengkap:**

| Layar | Endpoint |
|---|---|
| Manajemen akun (satu-satunya hak tulis super_admin) | `/api/users` (atur role), `/api/roles` (CRUD + atur permission), `/api/permissions`, `POST /api/auth/register` |
| Master jenis alat — tambah/ubah/hapus (FE baru membaca) | `POST/PUT/DELETE /api/equipment/types` |
| Kategori kas — tambah/ubah/hapus | `/api/equipment/cash/categories` |
| Ubah transaksi kas (FE baru bisa membatalkan) | `PUT /api/equipment/cash/transactions/:id` |
| Aspek maintenance — ubah/hapus | `PUT/DELETE /api/equipment/maintenance/aspects/:id` (tanpa `defaultThresholdValue`, lihat E4d) |
| Maintenance record — detail & batal | `GET /api/equipment/maintenance-records/:id`, `PUT .../:id/cancel` |
| Aktif/nonaktif setting per unit | `PUT /api/equipment/maintenance-settings/:id` `{ isActive }` |
| Riwayat status alat | `GET /api/equipment/items/:id/status-logs` |
| Progress per tahapan | `GET /api/projects/construction/:pid/sub-projects/:sid/progress` |

## E21. Mock FE yang menunggu backend (audit 16 Okt 2026)

Tetap mock — **wajar**, backend-nya belum dibangun. Dicatat supaya tidak dikira utang FE.

| Layar FE | Penyimpanan | Backend |
|---|---|---|
| Approval Center — tab kas lapangan (`fieldCashMockService.js`) | localStorage | Build Order 7. **Antrean Approval Center sendiri sudah ada (E22)** |
| Income records (`incomeService.js`) | localStorage | Build Order 6 |
| Klaim pendapatan alat (`incomeClaimService.js`) | localStorage | Build Order 6 (E4b) |
| Verifikasi kas lapangan (`fieldCashMockService.js`) | localStorage | Build Order 7 |
| Pekerja per tahapan (`fieldMockService.js`) | localStorage | Build Order 7 (Labor Payroll) |
| Folder & berkas proyek (`admin/files`, `fileStore.js`) | localStorage + IndexedDB | **API tersedia (17 Okt 2026), termasuk Arsip Penutupan** — Swagger tag *Project Files* + `docs/keputusan-desain-lampiran.md` L8. Susunan berubah: halaman atas = daftar project, lalu tahapan (konstruksi), lalu folder. Kategori, tag, tahun manual & arsip manual dibuang; hapus = sampah 30 hari; folder "Arsip Penutupan" (XLSX otomatis saat tahapan/project ditutup). `fileStore.js` & `projectSources.js` bisa diganti sekarang; unduh lewat `GET /api/files/{file.id}/url` |
| Log aktivitas / notifikasi (`activityLogService.js`) | localStorage | Tidak direncanakan — boleh tetap lokal |

**Aturan untuk modul berikutnya:** sebelum membuat layar untuk modul yang
backend-nya belum ada, sepakati dulu kontraknya (endpoint, field, enum) di Swagger
atau di sini. Sebagian besar ketidakcocokan di audit ini lahir dari mock yang
menebak kontrak (E9, E4e, E10, E11, ambang maintenance).

---

# Approval Center (17 Oktober 2026)

## E22. Antrean Approval Center tersedia + alasan tolak WAJIB — MEMUTUS FE

Detail: Swagger tag *Approval Center* dan `docs/keputusan-desain-approval-center.md`.

**1. Perlu dikerjakan SEGERA (memutus layar yang sudah ada):**

> **Status 19 Okt 2026:** alasan tolak PR & progress sudah dikirim, komentar usang
> sudah dibuang. **Sisa:** menampilkan alasan ke pengaju (butir terakhir di bawah).

- **Tolak PR sekarang wajib `notes`.** `rejectPurchaseRequest(id)` di
  `admin/approvals/services/approvalService.js` mengirim tanpa body → dibalas **400**
  "Alasan penolakan wajib diisi". Tambah isian alasan di `PurchaseRequestDetail`/`Queue`
  dan kirim `{ notes }`. Berlaku juga untuk penolakan oleh Finance.
- **Tolak progress harian sekarang wajib `notes`.** `setProgressValidation` di
  `admin/project/services/projectService.js` (dipakai `SubProjectVolumePage.jsx`) →
  kirim `{ status: 'rejected', notes }`. `validated` & cabut validasi: `notes` opsional.
- Komentar "catatan belum bisa dikirim — menunggu Approval Center" di kedua service itu
  sudah usang: `validate`/`approve` PR kini menerima `notes` opsional.
- Tampilkan alasannya ke pengaju: PR → `adminNotes`/`financeNotes`; progress →
  `validationNotes` (catatan keputusan terakhir, kosong lagi saat dibuka kembali).

**2. Layar antrean (fitur baru):**

- `GET /api/approval-queue?stage=admin|finance&sourceType=&search=&sort=oldest|newest&page=&limit=`
  — satu endpoint untuk Approval Center **Admin** dan **Finance**; bedakan dengan `stage`.
- `GET /api/approval-queue/summary` — jumlah per antrean untuk badge. **Tab yang tampil
  ditentukan dari `items` di response ini, bukan dari nama role** (sejalan E3); antrean
  berjumlah 0 tetap ada di `items`.
- Tiap baris: `sourceType`, `sourceId`, `stage`, `referenceCode` (null untuk progress),
  `context`, `summary`, `amount` (null kalau tidak relevan), `requestedBy`, `submittedAt`,
  `detailPath`, `actionEndpoints`. Detail & aksi **memakai endpoint sumber apa adanya** —
  tidak ada `/approval-queue/:id/approve`.
- Isi antrean Admin: `purchase_request`, `material_request` (kuantitas + biaya, lihat E19),
  `equipment_request` (internal), `progress_log`. Finance: `purchase_request` (+ nominal
  aktual, lihat E17), `material_request`.
- Dokumen yang user ajukan sendiri, atau teruskan sendiri ke Finance, tidak muncul di
  antreannya — tidak perlu disaring lagi di FE.
- Setelah aksi berhasil, muat ulang antrean + summary (baris langsung hilang). Aksi yang
  kalah dari user lain dibalas 409 — tampilkan pesannya dan muat ulang.
- Tab PR yang sudah ada boleh tetap memakai `/api/equipment/purchase-requests?status=submitted`,
  tapi antrean ini satu-satunya yang memberi daftar progress & request lintas project.


## E23. Workhour: koreksi, sesi rental, operator (17 Okt 2026)

Detail: Swagger tag *Workhour Logs* & *Equipment Pool & Material Pool*, `docs/keputusan-desain-divisi-alat.md`
bagian "Workhour — koreksi, sesi rental, operator".

**1. Perubahan perilaku yang bisa memutus layar yang ada:**

- **Total jam harus cocok dengan jamnya.** Kalau `startedAt`/`stoppedAt` dikirim,
  `totalWorkhour` wajib = rentang − jeda (toleransi 0,01 jam), selain itu **400**.
  `WorkhourFormPage` (konstruksi) punya centang "isi total manual" — matikan saat jam
  diisi, atau kirim tanpa jam kalau memang hanya total yang diketahui.
- **Jam kerja ditolak 409 kalau tahapan / kontrak rental bukan `active`** — tombol
  "Input Sheet" sebaiknya disembunyikan untuk tahapan/kontrak yang selesai.
  Sebaliknya, alokasi yang sudah `completed`/`returned` kini BOLEH diisi selama
  tahapannya aktif (catatan terlambat).
- `GET /equipment/items/:id/workhour-logs` default **tidak** memuat log yang dibatalkan
  (aman untuk tampilan sekarang). `includeVoided=true` untuk menampilkannya dengan
  `isVoided`, `voidReason`, `voidedBy`, `voidedAt`.

**2. Rental timesheet:**

- `SheetFormPage`: ganti beberapa `createRentalWorkhour` dengan SATU
  `POST /api/equipment/workhour-logs/rental-sheet`
  `{ equipmentPoolItemId, workDate, sessions: [{ workSession, startedAt, stoppedAt, pausedDurationMinutes?, description? }] }`.
  JANGAN kirim `totalWorkhour` — dihitung sistem. Semua sesi masuk atau tidak sama sekali.
  Response: `data.logs[]` + `data.maintenanceImpact`.
- `UnitTimesheet` / `groupTimesheet`: kelompokkan per `log.workSession`, **hapus
  `sessionOf()`** yang menebak dari jam (sesi lembur 16:30 terbaca "siang", dan bergantung
  zona waktu browser). Log lama tanpa `workSession` → kolom "tanpa sesi".
- Sesi yang sama dua kali di tanggal yang sama → **409**: batalkan log lamanya dulu.
- Setelah layar ini pindah, backend akan mewajibkan `workSession` untuk rental (backlog
  Divisi Alat I4).

**3. Operator unit rental:**

- Baca dari `operatorName` di setiap pool item (`GET /api/projects/equipment-pools/:id`).
- Ubah lewat `PUT /api/projects/equipment-pools/:id/items/:itemId/operator`
  `{ operatorName }` (`null`/kosong = hapus) — permission `equipment-pool:update`
  (Divisi Alat). Admin tidak memegangnya: field "Operator" di form Unit Baru Admin
  sebaiknya dibuang, atau dijadikan catatan untuk Divisi Alat.
- Berhenti menulis/membaca baris `Operator:` di notes (`buildUnitNotes`/`parseUnitNotes`).

**4. Batalkan log (fitur baru):**

- `PUT /api/equipment/workhour-logs/:id/void` `{ reason }` — permission `workhour:update`
  (Lapangan, Divisi Alat). Tombol "Batalkan" per baris timesheet + isian alasan. Koreksi =
  batalkan lalu catat ulang (tidak ada edit). Response `maintenanceImpact` = setting yang
  counternya ditarik. 409 kalau tahapan/kontrak sudah ditutup.

## E24. Unduh data tabel sebelum tahapan/project ditutup (17 Okt 2026)

Keputusan L8 (`docs/keputusan-desain-lampiran.md`): arsip XLSX dibuat backend HANYA saat
tahapan/project ditutup. Selama berjalan, data diunduh dari halaman sumbernya — tombol
CSV di FE. Audit 17 Okt:

- **Belum punya CSV:** `SubProjectVolumePage` (kontrak volume / progress harian),
  `InventoryPage` + `InventoryMovementPage` (stok, mutasi, penerimaan material),
  `SubProjectEquipmentPage` (alokasi alat). `WorkersPage` menyusul bersama API Pekerja.
- **Perbaiki `utils/csv.js`** (dipakai semua tombol CSV):
  - tambah BOM `\uFEFF` di awal — tanpa itu Excel salah membaca huruf non-ASCII;
  - pakai pemisah `;` — Excel berlocale Indonesia membuka CSV koma sebagai satu kolom.
- **CSV harus memuat SEMUA baris, bukan yang tampil.** `TimesheetPage` & rental
  `UnitTimesheet` memuat maksimal 100 log (`limit: 100`); CSV-nya terpotong diam-diam.
  Ambil semua halaman (`meta.total`) sebelum menyusun CSV.

## E25. Menutup tahapan/project kini bersyarat & mengunci data (17 Okt 2026)

Detail: `docs/keputusan-desain-lampiran.md` L8 "Tahapan / project selesai = terkunci".

- `PUT .../sub-projects/:id/status` dengan `completed` **atau** `cancelled` → **409** selama
  masih ada alat teralokasi, progress `submitted`, request material/alat menunggu keputusan,
  atau surat jalan belum diterima. Pesan menyebut semuanya sekaligus — tampilkan apa adanya.
- Project konstruksi (`completed`/`cancelled`) → 409 selama ada tahapan planned/active.
  Supply → 409 selama ada request material menunggu atau surat jalan belum diterima.
  Rental → 409 selama ada request alat menunggu.
- Setelah ditutup, tombol ubah/validasi progress, mutasi stok, penerimaan, delivery,
  validasi/biaya/approve request material, jam kerja, dan operator dibalas **409
  "... datanya terkunci"**. Sebaiknya disembunyikan untuk tahapan/kontrak yang ditutup.
- Menutup kini juga membuat **Arsip Penutupan** (XLSX) di request yang sama — bisa
  ±1–3 detik; tampilkan loading. **503** = storage tidak tersedia, status TIDAK berubah:
  tampilkan pesannya dan biarkan user mencoba lagi.
- Arsip muncul di halaman Files sebagai folder sistem `closing-archive` ("Arsip
  Penutupan") di tahapan/project yang ditutup; isinya lewat
  `GET /api/project-files/projects/:type/:projectId/system-folders/closing-archive[?subProjectId=]`,
  unduh lewat `GET /api/files/:fileId/url`. Tidak ada tombol hapus/ubah untuk arsip.

## E26. API modul Pekerja (19 Okt 2026)

Detail: Swagger tag *Pekerja* & *Log Tenaga Kerja*, `docs/skema-tenaga-kerja-harian.md`
P1–P11. API sudah dibangun dan tersedia setelah migrasi `20261019120000_labor_workers`
di-deploy ke DB bersama — sejak itu mock pekerja di `fieldMockService.js` bisa diganti:

- **Master pekerja GLOBAL** (`/workers`), bukan per tahapan. `WorkersPage` per tahapan
  menjadi daftar **penugasan** (`/worker-assignments?subProjectId=`); "+ Tambah Pekerja"
  = pilih dari master (atau daftarkan baru), lalu isi jenis, peran, upah, tanggal mulai.
- **NIK opsional** (16 digit kalau diisi), unik global — hapus validasi wajib 16 digit.
- **Kontrak juga berupah harian** — kolom upah TIDAK dimatikan untuk `contract`
  (nilai enum `contract`/`daily`, bukan `kontrak`/`harian`).
- **Status active/standby/off_duty dibuang.** Penugasan punya `startDate`/`endDate`;
  "Keluarkan" = isi `endDate`, bukan hapus. `groupName` dibuang.
- **Layar log harian** (baru): satu form untuk semua pekerja satu tanggal, isi awal dari
  `GET /worker-assignments?subProjectId=&activeOn=<tanggal>`; total baris =
  upah + lembur, tanpa pengali; lembur = nominal (checkbox hanya memunculkan isian).
  Simpan ulang mengirim daftar LENGKAP. Tidak ada tombol validasi — log tidak divalidasi.
- **Siapa boleh apa (P4):** log harian ditulis **Lapangan** saja (`labor-log:create/update/delete`);
  Admin & Finance hanya membaca log. Master & penugasan: Admin dan Lapangan
  (`worker:create/update`), hapus hanya Admin (`worker:delete`). Tombol di layar Admin
  disaring dengan `hasPermission`, bukan nama role.
- **Pekerja sekali-datang (P6):** setiap baris log wajib merujuk master, jadi layar log
  butuh aksi "daftarkan cepat" cukup dengan nama (`POST /workers { fullName }`) tanpa
  keluar dari form. Penugasan tetap opsional untuk pekerja harian.
- **Satu orang satu log per tanggal (P10):** orang yang sama di tahapan/project lain pada
  tanggal yang sama → **409** yang menyebut tahapannya. Tampilkan pesannya apa adanya.
- **P11 masih terbuka** (upah operator alat lewat log ini atau lewat Divisi Alat) — jangan
  menambah logika khusus operator di layar sampai PM menjawab.
- CSV `WorkersPage` (E24) menyusul bersama API.

---

# Audit ulang FE↔BE (19 Oktober 2026)

## E27. Ringkasan status — apa yang masih terbuka

Backend lengkap untuk semua kontrak di backlog ini **kecuali Pekerja (E26)**. Build
dan lint FE bersih. Status butir yang masih terbuka, dikelompokkan menurut pemiliknya:

**Modul Divisi Alat (`modules/alat`) — belum disentuh sejak audit 16 Okt.** Semua butir
wajib E17 di modul ini masih terbuka: E9a (`DUMMY_PROJECTS`), E9b (`performedBy` di
`DamageLogActionModal` + `/api/users`; **ini yang kini menahan DROP `performed_by`**),
E4e, E4d, E10, ditambah kebersihan E5, E6, `resolveDamageIssue`.

**Modul Admin — sisa pekerjaan:**

| Butir | Sisa |
|---|---|
| E3 | `ModuleSelection.jsx` masih memakai `isSuperAdmin` |
| E11 | Data demo rental/supply (termasuk delivery demo di `deliveryService`) |
| E21 Files | Halaman masih `fileStore.js` (localStorage + IndexedDB); API `/api/project-files` sudah ada |
| E22 | Alasan keputusan (`adminNotes`/`financeNotes`/`validationNotes`) belum tampil ke pengaju |
| E23 | Seluruhnya: `rental-sheet`, hapus `sessionOf()`, batalkan log, operator |
| E24 | Seluruhnya: BOM + pemisah `;` di `utils/csv.js`, CSV halaman volume/stok/alokasi, CSV timesheet terpotong 100 baris |
| E25 | Loading + 503 saat menutup, sembunyikan tombol tulis setelah ditutup |

**Layar yang belum ada (E20):** seluruh sisi **Finance** (approve/reject PR + nominal
aktual, approve request material — antrean FE sekarang hanya `stage: 'admin'`), seluruh
modul **Lapangan** (request alat & material, delivery, penerimaan), keputusan Divisi Alat
untuk request alat, manajemen akun, master material/supplier/jenis alat, kategori kas.

**Tetap mock dan wajar (E21):** income, klaim pendapatan alat, kas lapangan, pekerja
(sampai E26 dibangun), log aktivitas.
- List `GET /labor-logs` membawa ringkasan seluruh periode di `meta.summary`;
  `GET /worker-assignments` membalas `data: { data: [...], summary }`.
- `meta.summary` progress harian (`GET .../progress-logs`) kini benar-benar terkirim —
  sebelumnya dibuang `paginated()`.

---

# Audit FE desktop & mobile (26 Oktober 2026)

## E28. Tema warna logo + penyambungan sisa mock

**Tema.** Warna utama mengikuti logo SSB: biru `#029fe6` (skala `brand-*`) dan hijau daun
`#069b47` (skala `leaf-*`), didefinisikan di `@theme` pada `src/index.css`. Kelas `teal-*`
dan `emerald-*` sudah diganti seluruhnya — pakai `brand-*` / `leaf-*` untuk layar baru.
Logo ada di `public/logo-ssb.png` (sidebar, login, pemilihan divisi, favicon).

**Audit tata letak.** 44 rute dibuka di lebar 375 px dan 817 px: tidak ada overflow
horizontal halaman maupun elemen terpotong di luar wadah gulir.

**Disambungkan ke API (ditutup):**

| Butir | Sekarang |
|---|---|
| E9a | `alat/services/projectService.js` → `/api/projects/construction?status=active` + tahapan aktif; `DUMMY_PROJECTS` dihapus |
| E9b | Isian "dikerjakan oleh" dibuang dari resolve kerusakan & reset maintenance; `getMaintenancePerformedByOptions` dan `resolveDamageIssue` dihapus |
| E4e | Fallback localStorage aspek maintenance dihapus; gagal API = error tampil |
| E4d | Ambang per jenis × aspek pakai `GET /maintenance-thresholds` + `PUT/DELETE /types/:typeId/maintenance-thresholds/:aspectId`; isian default threshold aspek diganti "Peringatan Dini" (`warningLeadValue`) |
| E10 (sebagian) | `damage_log_resolve_purchase_refs` dihapus (tak pernah dibaca). **Masih terbuka:** status tindakan di localStorage & aturan "wajib PO approved" — butuh keputusan desain |
| E3 | `ModuleSelection` tanpa bypass `super_admin` |
| E26 | `WorkersPage`/`WorkerFormPage` → `/api/workers` + `/api/worker-assignments`; status turunan dari periode, "Keluarkan" = isi `endDate`, hapus hanya bila belum ada log. `fieldMockService.js` dihapus. **Layar log harian (Lapangan) belum dibuat.** |
| E21 Files | Modul `admin/files` ditulis ulang di atas `/api/project-files`: daftar project → direktori (project + tahapan) → folder → berkas, folder sistem (surat jalan, bukti penerimaan, arsip penutupan), sampah 30 hari. `fileStore.js`, `projectSources.js`, `systemFiles.js` dihapus |

**Catatan lingkungan:** sesudah menarik migrasi `20261019120000_labor_workers`, jalankan
`npx prisma generate` di `apps/api` lalu restart API — tanpa itu `/api/worker-assignments`
membalas 500 `Cannot read properties of undefined (reading 'findMany')`.

**Tetap mock (backend belum ada):** income, klaim pendapatan alat, kas lapangan, log aktivitas.
## E27. Kontrak Divisi Lapangan BEKU — kas lapangan & upah pekerja (26 Okt 2026)

Rencana & fase: `docs/plan-divisi-lapangan.md`. Kontrak: Swagger tag *Kas Lapangan* dan
*Upah Pekerja*. **API belum dibangun** (fase F2/F4) — jangan buat mock/localStorage untuk
endpoint ini; layar menunggu API + data seeder.

- `fieldCashMockService.js` diganti di F3. Bentuknya berubah: bukan satu "klaim kas"
  yang diputuskan Admin, tapi **pengajuan** (Admin → Finance, nominal perkiraan) lalu
  **laporan realisasi + nota** (Finance validasi). Laporan boleh tanpa pengajuan dengan
  `urgentReason` wajib — tampilkan penanda "tanpa pengajuan" di antrean Finance.
- Kategori biaya dari `GET /field-expense-categories` (seeder), bukan daftar di kode.
- Antrean Approval Center bertambah 4 `sourceType`: `field_operational_request`,
  `field_expense_report`, `labor_wage_claim`, `labor_payment_proof`.
- `GET /labor-logs` mendapat `?claimed=` dan field `claim` per log; ubah/hapus log yang
  ada di klaim aktif → 409.
- Menutup tahapan kini juga 409 selama urusan upah/kas belum tuntas (L7a).

**Update 3 Nov 2026 — API pengajuan dana SUDAH ADA (T11)**, persis kontrak swagger:
`GET /field-expense-categories[?activeOnly=false]`, `GET/POST /field-operational-requests`,
`GET /:id`, `PUT /:id/cancel` (`{ reason }` wajib), `/validate`, `/approve`, `/reject`
(`{ notes }` wajib). Seeder membuat 8 kategori + 6 pengajuan demo (satu per status, dua
penolakan: Admin & Finance). Field tambahan opsional di response: `rejectedBy`
(`admin`/`finance`), `itemCount` (list), `cancelledBy`/`cancelledAt`/`cancelReason` (detail).
Yang **masih kosong sampai laporan realisasi dibangun (T12)**: `realizedAmount` selalu `0`,
`difference` = `requestedAmount`, `reports` = `[]` — tampilkan apa adanya, jangan dihitung
di FE. Belum ada juga: antrean Approval Center untuk pengajuan ini (T15.3) dan syarat
penutupan tahapan (T16.3) — sampai itu, layar Admin/Finance membaca langsung
`GET /field-operational-requests?status=submitted|waiting_finance_approval`.

**Update 3 Nov 2026 — API laporan realisasi + nota SUDAH ADA (T12)**, persis kontrak:
`GET /field-expense-reports` (filter `subProjectId`, `fieldOperationalRequestId`,
`urgent`, `status`, `startDate`/`endDate`), `GET /:id`, `POST` multipart (`items` = string
JSON, nota di field `receipts` 1–10 file), `PUT /:id/cancel` (`{ reason }`), `/validate`,
`/reject` (`{ notes }` wajib) — keduanya Finance saja. Nota dibuka lewat
`GET /files/{fileId}/url`. Folder sistem `field-expense-receipts` ("Nota Kas Lapangan")
muncul di tiap tahapan konstruksi di halaman Files. Pengajuan kini memuat angka sungguhan:
`realizedAmount` (laporan `validated`), `difference` (boleh negatif = realisasi melebihi
pengajuan), `reports[]` (semua laporan, ringkas). Field tambahan opsional: `itemCount`,
`receiptCount` (list laporan), `request.status` (detail laporan). Seeder: 3 laporan demo
(validated merujuk pengajuan, mendesak menunggu Finance, ditolak).

**Update 3 Nov 2026 — Approval Center & penutupan kas (T15.3, T16.3, T16.4).**
`GET /approval-queue` kini memuat `field_operational_request` (tahap `admin` dan `finance`,
aksi validate/reject lalu approve/reject) dan `field_expense_report` (tahap `finance`, aksi
validate/reject). `amount` = total perkiraan/nota. `summary` laporan diawali
`Mendesak · tanpa pengajuan` atau `Realisasi FOR-xxxxxx` — itulah penanda "tanpa pengajuan"
untuk 15.5. Menutup tahapan kini 409 selama ada pengajuan dana menunggu keputusan atau
laporan menunggu validasi (pesannya menyebut jumlah masing-masing); pengajuan `approved`
tanpa laporan tidak menahan. Penutupan menulis arsip ke-5 `stage-field-cash` (sheet
Pengajuan, Item Pengajuan, Laporan Realisasi, Item Laporan) di folder Arsip Penutupan.

**Update 3 Nov 2026 — API klaim upah + bukti bayar SUDAH ADA (T13, T14)**, persis kontrak:
`GET/POST /labor-wage-claims` (`{ subProjectId, periodStart, periodEnd, notes }` — log
TIDAK dipilih FE: semua log tahapan dalam rentang yang belum di klaim aktif ikut; 0 log →
409), `GET /:id`, `PUT /:id/cancel` (`{ reason }`), `/validate`, `/approve`, `/reject`
(`{ notes }` wajib). `GET/POST /labor-payment-proofs` (multipart, berkas di field `proofs`
1–10 file), `GET /:id`, `PUT /:id/cancel`, `/validate`, `/reject` (Finance). Kode
`LWC-NNNNNN` / `LPP-NNNNNN`. Yang perlu diketahui layar:
- `GET /labor-logs?claimed=true|false` + field `claim` (`{ id, claimCode, status }` atau
  null) di list DAN detail log. Log dengan `claim` ≠ null: sembunyikan tombol ubah/hapus
  (server 409). Klaim ditolak/batal → `claim` kembali null.
- Detail klaim: `paidAmount` dan `difference` **null selama belum ada bukti `validated`**
  (bukan 0). `difference = totalAmount − paidAmount`, negatif = dibayar melebihi klaim.
  `payment` = bukti aktif (submitted/validated) atau null — penentu tombol "Unggah bukti"
  (hanya kalau klaim `approved` dan `payment` null).
- Field tambahan opsional: `rejectedBy` (`admin`/`finance`), `items[].taskNotes` (alasan
  lembur untuk pemeriksa), `perWorker[].totalDailyWage`/`totalOvertime`, `payment` di detail,
  `claim.status/periodStart/periodEnd/subProject` dan `fileCount` di bukti bayar.
- Folder sistem `labor-payment-proofs` ("Bukti Bayar Upah") di tiap tahapan konstruksi.
- Seeder: 4 klaim demo dari 5 log terakhir tahapan demo — lunas (bukti pertama ditolak,
  kedua validated), antrean Finance, ditolak Admin, antrean Admin.

**Update 3 Nov 2026 — Approval Center & penutupan upah (T15.4, T16.3, T16.4).** Backend
Divisi Lapangan kini lengkap.
- `GET /approval-queue` memuat `labor_wage_claim` (tahap `admin`: validate/reject; `finance`:
  approve/reject) dan `labor_payment_proof` (`finance`: validate/reject). `amount` klaim =
  total upah + lembur; `amount` bukti = nominal DIBAYAR. `summary` klaim
  `Periode DD-MM-YYYY s/d DD-MM-YYYY · N orang · M hari-orang`; bukti
  `Bayar LWC-xxxxxx · diterima <nama> · N berkas` (bagian "diterima" hanya kalau diisi).
- **Menutup tahapan kini 409 selama upah belum tuntas** — pesan menyebut jumlah: log pekerja
  belum masuk klaim upah; klaim upah menunggu keputusan; klaim disetujui tanpa bukti bayar
  tervalidasi. Klaim ditolak/batal membuat lognya kembali "belum diklaim". Untuk tahapan yang
  punya log lama, alurnya: klaim semua periode → validasi → approve → bukti → validasi.
- Arsip `stage-labor`: sheet `Log Pekerja` mendapat kolom `Klaim upah`; sheet baru `Klaim
  Upah` (klaim ditolak ikut, dibatalkan tidak; footer total klaim aktif) dan `Bukti Bayar`
  (yang ditolak ikut beserta alasannya).


---

# Modul Lapangan (5 November 2026)

## E29. Layar Divisi Lapangan & sinkronisasi Admin

**Modul baru `modules/lapangan`, rute `#/lapangan/*`:** Request Material (+ surat jalan &
penerimaan), Request Alat internal, Kas Lapangan (pengajuan + laporan realisasi/mendesak),
Upah Pekerja (klaim + bukti bayar).

**Dipakai bersama Admin:** halaman Project & Rental dibuka lewat `lapangan/projects` dan
`lapangan/rental`; tombolnya sudah disaring `hasPermission`, yang berbeda hanya awalan rute
(`modules/admin/utils/divisionRoute.js`) dan menu (`DivisionLayout`, `FieldLayout`). Tab baru
**Log Harian** di tiap tahapan: Lapangan menulis, Admin hanya membaca (E26).

**Admin:** tab Kas Lapangan & Klaim Upah di Pusat Approval memakai antrean sungguhan;
`fieldCashMockService` dihapus. Folder sistem Nota Kas & Bukti Bayar tampil di Files.
Sheet rental memakai `rental-sheet` dan kolom `workSession` (E23 bagian 1–2).
`ModuleSelection`: Lapangan tidak lagi masuk workspace Admin.

**Masih terbuka:** layar Finance (approve dana/klaim, validasi laporan & bukti) belum ada, jadi
alur berhenti di antrean Finance sampai modulnya dibuat; batalkan log & operator rental (E23 3–4).

## E30. Ubah data Lapangan & kecepatan (5 November 2026)

**CRUD.** Selain buat & batal, kini ada `PUT` untuk `/request-material/:id`, `/request-alat/:id`,
`/field-operational-requests/:id`, dan `/field-expense-reports/:id`: hanya pengaju, hanya selama belum
diputuskan, baris diganti seluruhnya. Request material terkunci begitu Admin mengisi kuantitas/biaya.
Hapus tetap berupa batal beralasan supaya jejak audit utuh. Tetap batal-lalu-ulang: surat jalan (G),
penerimaan, mutasi stok, klaim upah (log disalin per periode), nota laporan. Jam kerja kini bisa
dibatalkan dari timesheet (E23 bagian 4). super_admin tetap hanya memantau (E3).

**Kecepatan.** Hasil ukur: tiap request menjalankan 5 query hanya untuk `authenticate`, dan satu query lewat
pooler port 6543 ±125–400 ms dari jaringan dev (port 5432 ±25–35 ms). Sekarang `authenticate` satu JOIN + cache
30 detik (dibersihkan saat akun/role diubah lewat API), GET kembar digabung di `apiRequest`, halaman dimuat per
rute (`React.lazy`), dan log query Prisma hanya nyala dengan `PRISMA_LOG_QUERIES=true`.

## E31. Modul Divisi Finance (6 November 2026)

Rute `#/finance/*`, kartu Divisi Finance aktif untuk pemegang `*:approve` Finance (dan super_admin untuk memantau).

- **Approvals** — satu tab per antrean `stage=finance` di `/api/approval-queue`: PO Divisi Alat (nominal AKTUAL per baris,
  Kas Alat keluar saat disetujui), Request Material (pilih pool bila project punya >1 pool aktif), Pengajuan Dana,
  Laporan Realisasi (+ nota), Klaim Upah, Bukti Bayar Upah. Panel keputusan dikunci untuk dokumen sendiri dan bila
  user yang sama sudah memeriksanya sebagai Admin (pemisahan tugas backend).
- **Gaji & Upah** — rekap klaim upah harian per bulan (dari `/api/labor-wage-claims`). Gaji bulanan staf: menunggu
  backend Payroll Karyawan, tanpa data contoh.
- **Buku Kas Alat** — `/api/equipment/cash/*` baca saja (`cash:read`). Bukan General Ledger.
- **Chart of Accounts, General Ledger, Verifikasi Pendapatan** — "Soon": `/api/finance-accounting` dan `/api/income`
  belum dibangun. Sepakati kontraknya dulu sebelum layar dibuat (aturan E21).

## E32. Kontrak Divisi Finance beku (16 November 2026)

Rencana: `docs/claude_knowledge/plan-divisi-finance.md` (keputusan F1–F29, Q1–Q3). Kontrak di Swagger: tag
*Income Records*, *Income Payments*, *Equipment Income Claims*, *Chart of Accounts*, *Journal Entries*,
*Accounting Periods*, *Manual Expenses*, *Employees*, *Payroll*. Path lama `/api/income/*`,
`/api/finance-accounting/*`, `/api/payroll/*` **dihapus** — jangan dipakai. Layar dibangun setelah backend
fasenya ter-deploy; tanpa mock (aturan E21).

**MEMUTUS FE (kecil, aditif):**
- Status baru `voided` ("Dibatalkan setelah sah") pada laporan realisasi (`/field-expense-reports`) dan bukti bayar
  upah (`/labor-payment-proofs`), plus `PUT /:id/void { reason }` (Finance). Daftar & badge status perlu label ini.
- Laporan realisasi & bukti bayar upah bertanggal di bulan buku yang sudah ditutup → 409; tampilkan pesannya.
- Cabut validasi progress, batal jam kerja, dan batal penerimaan supply bisa 409 kalau barisnya sudah ditagih
  (income record aktif) atau diklaim alat — tampilkan pesannya.

**Catatan G2 (17 Nov):** folder sistem kini bisa muncul di project **rental** (`income-payment-proofs`
"Bukti Bayar Klien") — layar Files rental perlu menampilkan folder sistem seperti konstruksi/supply.

**Mock yang akan diganti** (bagian 7 rencana): `admin/income/services/incomeService.js`,
`incomeSourceService.js` (form tidak lagi menebak tarif & volume — pakai `GET /income-records/billable`),
`alat/services/incomeClaimService.js`. Form income konstruksi hanya berisi progress (tanpa baris alat/material, F19).

## E33. Kode pembayaran klien `PAY-` (17 November 2026)

**MEMUTUS FE (kecil):** kode pembayaran klien (`/api/income-payments`, field `paymentCode`) berubah dari
`RCV-NNNNNN` menjadi **`PAY-NNNNNN`**. `RCV-` tetap milik penerimaan material (`/api/material-receipts`).
Alasan: keduanya berbagi satu counter sehingga nomornya ambigu (plan Finance bagian 8a). Yang perlu dicek di FE:
placeholder/contoh kode, filter atau pencarian yang mengandalkan awalan `RCV`, dan label jenis dokumen yang
ditebak dari awalan kode (pakai `source.type` dari jurnal, bukan awalan).

## E34. Finance lengkap (data contoh), Supply Lapangan, manajemen akun, keuangan project (16 November 2026)

> Dinomori ulang dari E32 saat merge `ssb_webtest` → `module/finance` (18 Nov 2026): nomor E32 sudah dipakai
> "Kontrak Divisi Finance beku". **Bertentangan dengan E32/aturan kontrak beku butir 4**: data contoh
> `financeMockService.js` harus diganti endpoint asli (backend G1–G8 sudah ada) — lihat E35.

- **Finance** — Gaji Bulanan Staf, Chart of Accounts, General Ledger (+ jurnal manual), dan Verifikasi Pendapatan kini
  berisi **data contoh** (`modules/finance/services/financeMockService.js`, kunci `finance_mock_*`, dibersihkan saat sign out).
  Verifikasi Pendapatan membaca tagihan menu Income Admin (`decideIncomeRecord`) dan menulis jurnal contoh; bayar gaji
  staf juga. Saat backend Finance Accounting/Payroll/Income ada, ganti isi fungsi di file itu — halaman tidak perlu diubah.
- **Lapangan → Supply** — halaman Supply Admin dipakai Lapangan (pola `divisionPrefix` sama dengan Project/Rental), plus
  tombol ke Request Material untuk mencatat request & surat jalan supply.
- **Manajemen Akun** (`#/akun`, kartu untuk pemegang `user:create`) — buat akun (`POST /auth/register` lalu
  `PUT /users/:id/roles`), ubah nama/email/reset password/nonaktifkan lewat endpoint baru `PUT /api/users/:id`.
  Tidak ada hapus akun: dokumen merujuk pembuatnya.
- **Files → Keuangan Project** (`admin/files/:type/:id/keuangan`) — pengeluaran nyata per project (request material
  approved, laporan kas lapangan tervalidasi, klaim upah approved) dan pemasukan dari Income (data contoh). Rental belum
  punya pengeluaran per kontrak di backend.

## E35. Layar Finance wajib pindah dari data contoh ke API asli (18 November 2026)

> **SELESAI 18 Nov 2026** (module/finance): semua baris tabel di bawah sudah dikerjakan — mock Finance, Income Admin, dan klaim
> Divisi Alat dihapus; layar baru: Pengeluaran Manual, Tutup Buku, Buku Besar & Neraca Saldo, Master Karyawan (Admin),
> tautan karyawan di form akun. Jurnal manual diganti Pengeluaran Manual (F2); COA bisa dikelola (E36).

Backend Divisi Finance G1–G8 sudah ada di `module/finance` (kontrak swagger E32/E33). Layar dari E34 masih
memakai `modules/finance/services/financeMockService.js` dan `admin/income/services/incomeService.js`
(localStorage) — melanggar aturan kontrak beku butir 4 (tanpa mock). Selain itu ada **ketidaksesuaian
model** yang tidak bisa diselesaikan hanya dengan mengganti isi fungsi:

| Layar / fungsi mock | Kontrak backend | Yang harus berubah di FE |
|---|---|---|
| `JournalFormPage` + `postJournal` (jurnal manual) | **Tidak ada input jurnal bebas** (F2): jurnal lahir dari aksi sumber | Hapus form jurnal manual. Pengeluaran di luar modul = `POST /api/manual-expenses` (multipart, lampiran wajib 1–10); selisih request material = `POST /api/journal-entries/:id/adjustments` |
| `ChartOfAccountsPage` + `saveAccount` | COA **baca saja** dari seeder (F4), `GET /api/chart-of-accounts` | Hapus form tambah/ubah akun |
| Kode akun `4-1001/4-1002/4-1003` (`REVENUE_ACCOUNT`) | `4-1100` konstruksi, `4-1200` rental, `4-1300` supply | Jangan tebak akun di FE — jurnal & akun dibaca dari API |
| `GeneralLedgerPage` + `listJournals` | `GET /api/journal-entries`, `GET /api/general-ledger/accounts/:id?startDate&endDate`, `GET /api/general-ledger/trial-balance?date=` | Ganti sumber data; saldo sudah dihitung backend |
| `StaffPayrollTab` (`baseSalary + allowance − deduction`, bayar per karyawan) | `/api/employees` (Admin), `/api/employee-compensations` (Finance), `/api/payrolls` per BULAN: draft → komponen manual → finalize → pay (multipart `proofs`) → void | Tunjangan/potongan = komponen manual per karyawan di payroll draft; bayar sekali per payroll bulanan, bukan per karyawan. Kolom gaji tampil menurut permission `compensation:read`/`payroll:read` |
| `RevenueVerificationPage` + `journalIncome` + `incomeService.js` (`REV-…`) | `/api/income-records` (verify/reject/void menjurnal sendiri), `/api/income-payments` (`PAY-`), form Admin pakai `GET /income-records/billable` | Hapus `journalIncome`; Verifikasi Pendapatan = aksi `PUT /income-records/:id/verify|reject` |
| `listAlatIncome`/`decideAlatIncome` | `/api/equipment-income-claims` (approve/reject Finance) | Ganti sumber data |
| Files → Keuangan Project, pemasukan "data contoh" | `GET /api/income-records?subProjectId|externalRentalProjectId|externalSupplyProjectId` | Ganti sumber pemasukan |

Setelah semua layar pindah: hapus `financeMockService.js`, kunci `finance_mock_*`, dan `admin_mock_income_records`
(termasuk pembersihnya di `services/auth.js`). Endpoint baru `PUT /api/users/:id` (manajemen akun, E34) diterima
dan sudah tercatat di swagger.

## E36. COA bisa dikelola Finance (18 November 2026)

Aditif: `POST /api/chart-of-accounts` (`coa:create`) dan `PUT /api/chart-of-accounts/:id` (`coa:update`), plus field
`isSystem` di daftar akun. Akun sistem (dipakai jurnal otomatis) tidak bisa diubah — tampilkan terkunci. Kode & jenis
akun terkunci begitu akun dipakai jurnal (409); tidak ada hapus, hanya nonaktifkan. Plan Finance 8a.

## E37. Data karyawan dikelola bersama Admin & Finance (26 November 2026)

Tanpa perubahan bentuk API: role Finance kini memegang `employee:create` dan `employee:update` (perlu `db:seed`).
Menu **Data Karyawan** di Divisi Finance (`#/finance/karyawan[/new|/:id]`) memakai ulang layar Master Karyawan Admin
(prop `basePath`); daftar menampilkan rekening, detail menampilkan gaji pokok berlaku bila `currentCompensation` ada
(menurut permission, F29). Pendahulu fitur kasbon karyawan (branch `feature/wages-and-debts`).

## E38. Kasbon karyawan tetap (26 November 2026)

Baru: `/api/cash-advances` (swagger tag Cash Advances, plan Finance F30–F34). Layar sudah dibuat:
- Admin: menu **Kasbon** (`#/admin/kasbon[/new|/:id]`) — ajukan, pantau sisa utang, batalkan selama `submitted`.
- Finance: tab **Kasbon** di Approvals (setuju = cair: tanggal cair + bukti wajib 1–10; tolak; void) dan menu
  **Kasbon** (`#/finance/kasbon`, daftar + filter belum lunas).
- Payroll: komponen ber-`cashAdvance` adalah potongan kasbon yang disusun sistem — tampil terkunci, JANGAN dikirim
  ulang lewat `PUT /payrolls/:id/items/:itemId/components`. Finalisasi bisa 409 "tarik ulang" bila kasbon berubah.
Plafon (gaji pokok) hanya tampil bila ada `limit` di detail (pemegang `compensation:read`).

## E39. Kasbon pekerja harian (30 November 2026)

Lanjutan E38 (plan Finance F35). Perubahan kontrak:
- `POST /api/cash-advances`: peminjam **tepat satu** dari `employeeId` (karyawan tetap) atau `projectWorkerId`
  (pekerja harian). Baris kasbon kini memuat `borrowerType` (`employee`|`worker`), `employee` **atau** `projectWorker`
  (yang lain null). List menerima `borrowerType` dan `projectWorkerId`.
- Detail kasbon: `deductions[]` punya `sourceType` (`payroll` | `labor_wage_claim`) dan `isPaid`; `limit` berbentuk
  `{ basis, limitAmount, baseSalary? | dailyWage? + days?, otherOutstanding, available }` (dulu hanya `baseSalary`).
- Klaim upah (`/api/labor-wage-claims`): tambahan `advanceDeductionTotal`, `netAmount`, `advanceDeductions[]`, dan per
  pekerja `perWorker[].advanceDeduction` / `netWage`. Potongan disalin sistem saat klaim dibuat — tidak ada input FE.
  **`difference` kini = `netAmount` − `paidAmount`** (dulu dibanding `totalAmount`).
- Bukti bayar upah: Lapangan menyerahkan & mencatat `paidAmount` sebesar **`netAmount`** klaim; `claim.netAmount` ada di
  respons bukti. `paidAmount` boleh 0 hanya bila `netAmount` 0.
- Tampilkan di layar klaim upah (Lapangan/Admin/Finance) baris potongan kasbon per pekerja supaya mandor tahu yang
  diserahkan ke tiap orang.

## E40. Akses tahapan Admin menggantikan "Pengajuan ke Lapangan" (21 Desember 2026)

Keputusan: `docs/keputusan-desain-approval-lapangan.md` bagian A. **Endpoint lama
`/api/project-change-requests` dan jawaban 202 `meta.pendingApproval` DIHAPUS** — layar
`ChangeRequest*Page.jsx` dan `PendingChangeToast.jsx` perlu diganti.
- Admin kini menulis **langsung** (200/201, bukan 202): ubah header/status project, tambah/ubah/status
  tahapan, master pekerja, penugasan pekerja.
- Data lapangan per tahapan (progress, log tenaga kerja, jam kerja alat internal_project, mutasi stok)
  untuk Admin: 403 `Butuh akses ke tahapan ini dari Divisi Lapangan` kalau belum punya akses. Tampilkan
  tombol "Ajukan akses" (`POST /api/stage-access-grants { subProjectId, notes }`) dan sembunyikan/nonaktifkan
  tombol input selama belum ada akses aktif. Cek akses: `GET /api/stage-access-grants?mine=true&subProjectId=..`
  → ada baris `isActive: true`.
- Lapangan: tab Approval Center "Akses Tahapan" = `GET /api/stage-access-grants?status=requested`
  (terlama dulu); aksi `PUT /:id/approve` (notes opsional), `PUT /:id/reject` (notes WAJIB),
  `PUT /:id/revoke` (reason WAJIB) di daftar akses `status=approved`.
- Admin: daftar pengajuan sendiri, `PUT /:id/cancel` saat `requested`, `PUT /:id/revoke` untuk melepas akses.
- Badge "akses berakhir" bila `status=approved` tapi `isActive=false` (tahapan sudah ditutup).
- Setelah FE pindah: kabari BE untuk DROP tabel `project_change_requests` + permission `project-change:*`.

## E41. Rekening pekerja harian hanya untuk Finance (21 Desember 2026)

Keputusan pemilik: rekening pekerja = data Finance (pola F29 nominal gaji — ditentukan permission, bukan role).
- `GET /api/workers`, `/api/workers/:id`, dan `perWorker[]` di detail klaim upah: `bankName`/`accountNumber`/`accountName`
  **tidak dikirim** kecuali user memegang `worker-bank:read` (Finance; super_admin baca). Field-nya hilang, bukan null —
  sembunyikan kolom rekening & tombol CSV transfer untuk role lain.
- `POST/PUT /api/workers` **menolak** field rekening (400). Hapus isian rekening dari form pekerja Lapangan/Admin.
- Finance mengisi lewat `PUT /api/workers/:id/bank-account { bankName, accountNumber, accountName }`
  (`worker-bank:update`) — perlu layar/aksi di sisi Finance (mis. dari daftar pekerja atau detail klaim upah).

## E42. Tarif per jam alat belum bisa diisi dari FE (21 Desember 2026)

Ditemukan saat review 9bfb06c. API **sudah lengkap**, FE belum punya isiannya:
- `POST /api/equipment/items` dan `PUT /api/equipment/items/:id` (`equipment:create`/`equipment:update`, Divisi Alat)
  menerima `defaultHourlyRate` (angka ≥ 0, boleh null) dan `rateNotes` (teks). `rateUpdatedAt` diisi sistem — hanya
  bergerak kalau nominal berubah; jangan dikirim.
- Respons item sudah memuat `defaultHourlyRate`, `rateNotes`, `rateUpdatedAt`.
- **Tambahkan** "Tarif per jam (Rp)" + "Catatan tarif" di `RegisterItemModal.jsx` dan form ubah di `ItemDetailPage.jsx`
  (payload `handleSave` sekarang hanya `brand`/`model`/`equipmentTypeId`); tampilkan "Tarif terakhir diubah" dari `rateUpdatedAt`.
- **Kenapa penting:** tanpa tarif, jam kerja alat di project KONSTRUKSI tidak bisa diklaim Divisi Alat (F19 — unit masuk
  `missingRate`; `KasRequestPendapatanPage.jsx` sudah menyuruh "isi tarif per jam di master alat" padahal isiannya belum ada),
  dan setiap tagihan rental wajib `rateNotes` karena tidak ada tarif default untuk dibandingkan.

## E43. Harga PO kontrak supply jadi acuan tarif tagihan (22 Desember 2026)

Keputusan pemilik (A): klien memesan daftar material + jumlah tetap; harga ditentukan saat kontrak/PO dibuat,
pengiriman bertahap. `unitPrice` item kontrak supply = harga jual di PO **per kontrak** (bukan master harga).
- `GET /api/income-records/billable` (supply): per material kini ada `suggestedRate` (harga PO, null kalau kosong /
  di luar PO) dan `inContract`. **Isi otomatis** tarif dengan `suggestedRate`.
- `POST/PUT /api/income-records` supply: `rateNotes` **WAJIB** (400) kalau tarif ≠ harga PO, atau material
  `inContract: false`. Tampilkan isian "Alasan tarif" seperti tagihan rental (`IncomeFormPage.jsx` `needsNote`).
- Kontrak tanpa item / item tanpa harga: bebas seperti sebelumnya.
- Form kontrak supply: label `unitPrice` sebaiknya "Harga satuan di PO klien" — angka ini kini dipakai tagihan.

## E44. Ringkasan Daftar Jurnal: tampilkan nilai bersih (22 Desember 2026)

`GET /api/journal-entries` → `meta.summary` kini punya `activeAmount` (Σ debit jurnal AKTIF saja: bukan jurnal balik
dan belum dibalik = efek nyata ke buku). `totalAmount` tetap bruto (termasuk pasangan pembalikan) supaya tetap sama
dengan total kaki tabel. Saran di `GeneralLedgerPage.jsx`: kartu "Total Nilai Jurnal" menampilkan `activeAmount`
dengan keterangan "jurnal aktif", dan bruto `totalAmount` cukup di kaki tabel. Tanpa ini, jurnal Rp1 jt yang di-void
tampil sebagai Rp2 jt di kartu ringkasan.

