// Nilai awal & validasi isian unit sewa (dipakai form Transaksi Baru dan Unit Baru).
// Satu pengajuan = satu Request Alat dengan BANYAK baris unit (seperti item PO
// Divisi Alat). Tanggal dibutuhkan & lokasi kerja milik request, jadi diisi sekali;
// jenis, jumlah, paket, operator, dan catatan diisi per baris.

let nextKey = 1;

export const emptyUnitLine = () => ({
  key: `unit-${nextKey++}`,
  equipmentTypeId: '',
  typeName: '',
  quantity: '1',
  estimatedWorkhours: '',
  operator: '',
  packet: 'include_solar',
  extra: '',
});

export const emptyUnitRequest = (defaults = {}) => ({
  neededDate: defaults.neededDate || '',
  locationDetail: defaults.locationDetail || '',
  lines: [emptyUnitLine()],
});

/** Baris yang belum disentuh sama sekali (jenis kosong, nilai bawaan) diabaikan. */
export const isBlankLine = (line) => !line.equipmentTypeId && !line.estimatedWorkhours && !line.operator.trim() && !line.extra.trim();

export const filledLines = (request) => request.lines.filter((line) => !isBlankLine(line));

/**
 * Validasi pengajuan unit. Balikan { lines: { [key]: { field: pesan } }, form? }.
 * `optional` = seluruh bagian boleh kosong (form Transaksi Baru).
 */
export function validateUnitRequest(request, { optional = false } = {}) {
  const lines = filledLines(request);
  if (!lines.length) return optional ? {} : { form: 'Isi minimal satu unit.' };
  const errors = {};
  const seen = new Set();
  lines.forEach((line) => {
    const rowErrors = {};
    if (!line.equipmentTypeId) rowErrors.equipmentTypeId = 'Pilih jenis alat.';
    // Backend menolak jenis yang sama dua kali dalam satu request — gabungkan jumlahnya
    else if (seen.has(line.equipmentTypeId)) rowErrors.equipmentTypeId = 'Jenis ini sudah ada di baris lain — tambah jumlahnya saja.';
    seen.add(line.equipmentTypeId);
    if (!(Number(line.quantity) >= 1 && Number(line.quantity) <= 100 && Number.isInteger(Number(line.quantity)))) rowErrors.quantity = 'Jumlah unit 1-100.';
    if (line.estimatedWorkhours !== '' && Number(line.estimatedWorkhours) < 0) rowErrors.estimatedWorkhours = 'Tidak boleh negatif.';
    if (Object.keys(rowErrors).length) errors[line.key] = rowErrors;
  });
  return Object.keys(errors).length ? { lines: errors } : {};
}

export const hasErrors = (errors) => Boolean(errors.form || Object.keys(errors.lines || {}).length);

export const totalUnits = (request) => filledLines(request).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
