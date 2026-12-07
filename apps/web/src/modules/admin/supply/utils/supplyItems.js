// Baris item material form kontrak supply (SupplyItemsEditor) — nilai awal,
// konversi dari API, dan validasi.

let nextKey = 1;

export const emptySupplyItem = () => ({ key: `item-${nextKey++}`, materialTypeId: '', materialName: '', unit: '', targetQuantity: '', unitPrice: '', notes: '' });

/** Item dari API (project.items) → baris form. */
export const toItemRows = (items = []) => items.map((item) => ({
  key: `item-${nextKey++}`,
  materialTypeId: String(item.materialTypeId),
  materialName: item.materialType?.materialName || '',
  unit: item.unit || item.materialType?.unit || '',
  targetQuantity: item.targetQuantity ?? '',
  unitPrice: item.unitPrice ?? '',
  notes: item.notes || '',
}));

/** Validasi baris: jenis wajib, tidak dobel, angka tidak negatif. Balikan { [key]: { field: pesan } }. */
export function validateSupplyItems(items) {
  const errors = {};
  const seen = new Set();
  items.forEach((item) => {
    // Baris yang sama sekali kosong diabaikan (tidak ikut dikirim)
    if (!item.materialTypeId && item.targetQuantity === '' && item.unitPrice === '' && !item.notes.trim()) return;
    const rowErrors = {};
    if (!item.materialTypeId) rowErrors.materialTypeId = 'Pilih jenis material.';
    else if (seen.has(item.materialTypeId)) rowErrors.materialTypeId = 'Jenis material ini sudah ada di baris lain.';
    seen.add(item.materialTypeId);
    if (item.targetQuantity !== '' && !(Number(item.targetQuantity) > 0)) rowErrors.targetQuantity = 'Harus lebih dari 0.';
    if (item.unitPrice !== '' && !(Number(item.unitPrice) >= 0)) rowErrors.unitPrice = 'Tidak boleh negatif.';
    if (Object.keys(rowErrors).length) errors[item.key] = rowErrors;
  });
  return errors;
}

export const lineValue = (item) => (item.targetQuantity !== '' && item.unitPrice !== '' ? Number(item.targetQuantity) * Number(item.unitPrice) : null);

// ------------------------------------------------------------
// Foto / scan surat kontrak (LetterPicker)
// ------------------------------------------------------------

export const LETTER_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
export const LETTER_MAX_BYTES = 10 * 1024 * 1024;
export const LETTER_MAX_FILES = 10;
const ALLOWED = LETTER_ACCEPT.split(',');

export const sizeLabel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Saring file pilihan: jenis & ukuran. Balikan { accepted, rejected: [pesan] }. */
export function screenLetterFiles(fileList) {
  const accepted = [];
  const rejected = [];
  Array.from(fileList || []).forEach((file) => {
    if (!ALLOWED.includes(file.type)) rejected.push(`${file.name}: jenis tidak diterima (JPG, PNG, WebP, atau PDF).`);
    else if (file.size > LETTER_MAX_BYTES) rejected.push(`${file.name}: lebih dari 10 MB.`);
    else accepted.push(file);
  });
  return { accepted, rejected };
}
