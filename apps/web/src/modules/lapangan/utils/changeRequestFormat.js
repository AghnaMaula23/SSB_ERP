import { formatCurrency, formatDate, formatDateTime, formatNumber, subProjectTypeLabel } from '../../admin/project/utils/projectFormat.js';

// Tampilan pengajuan perubahan data project (Approval Center Lapangan).

const tone = {
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  leaf: 'bg-leaf-50 text-leaf-700 border-leaf-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const CHANGE_STATUS = {
  pending: { label: 'Menunggu Lapangan', className: tone.amber },
  approved: { label: 'Disetujui', className: tone.leaf },
  rejected: { label: 'Ditolak', className: tone.red },
  cancelled: { label: 'Dibatalkan', className: tone.slate },
};

export const ACTION_STYLE = {
  create: { label: 'Tambah', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  update: { label: 'Ubah', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  delete: { label: 'Hapus / Batal', className: 'bg-red-50 text-red-700 border-red-200' },
};

// Label kolom yang dikirim route. Yang tidak terdaftar tampil apa adanya.
const FIELD_LABEL = {
  projectName: 'Nama project', rentalProjectName: 'Nama rental', supplyProjectName: 'Nama supply',
  clientName: 'Klien', location: 'Lokasi', startDate: 'Mulai', endDate: 'Selesai',
  contractNo: 'No. kontrak', contractDate: 'Tanggal kontrak', contractStartDate: 'Kontrak mulai', contractEndDate: 'Kontrak selesai',
  contractValue: 'Nilai kontrak', billingMethod: 'Metode tagih', status: 'Status', items: 'Item',
  subProjectType: 'Jenis tahapan', targetVolume: 'Target volume', dailyTargetVolume: 'Target harian', volumeUnit: 'Satuan volume', sequenceOrder: 'Urutan',
  progressDate: 'Tanggal progress', realizedVolume: 'Volume realisasi', notes: 'Catatan', fieldCondition: 'Kondisi lapangan',
  workDate: 'Tanggal kerja', subProjectId: 'Tahapan', projectWorkerId: 'Pekerja', workerType: 'Jenis pekerja', assignedRole: 'Peran', dailyWage: 'Upah harian',
  fullName: 'Nama lengkap', idNumber: 'NIK', phone: 'Telepon', defaultRole: 'Peran utama', joinedAt: 'Bergabung',
  bankName: 'Bank', accountNumber: 'No. rekening', accountName: 'Atas nama',
  totalWorkhour: 'Total jam', startedAt: 'Jam mulai', stoppedAt: 'Jam selesai', pausedDurationMinutes: 'Jeda (menit)', sourceType: 'Sumber',
  subProjectEquipmentAllocationId: 'Alokasi alat', equipmentPoolItemId: 'Unit pool', equipmentItemId: 'Unit alat', workSession: 'Sesi', description: 'Keterangan', sessions: 'Sesi',
  materialTypeId: 'Jenis material', movementType: 'Jenis mutasi', quantity: 'Kuantitas', movementDate: 'Tanggal mutasi', reason: 'Alasan',
  targetQuantity: 'Target', unitPrice: 'Harga satuan', overtimeHours: 'Jam lembur', overtimePay: 'Upah lembur', attendance: 'Kehadiran',
};

// Kolom sistem yang tidak perlu dibandingkan
const HIDDEN = new Set(['id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'validatedBy', 'validatedAt', 'cancelledBy', 'cancelledAt',
  'voidedBy', 'voidedAt', 'constructionProjectId', 'projectCode', 'rentalProjectCode', 'supplyProjectCode', 'workerCode']);

const CURRENCY = new Set(['contractValue', 'dailyWage', 'unitPrice', 'overtimePay']);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

export const fieldLabel = (key) => FIELD_LABEL[key] || key;

export function formatValue(key, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'subProjectType') return subProjectTypeLabel(value);
  if (Array.isArray(value)) {
    if (!value.length) return '(kosong)';
    return value.map((entry, index) => (entry && typeof entry === 'object'
      ? `${index + 1}. ${Object.entries(entry).filter(([k, v]) => !HIDDEN.has(k) && v !== null && v !== undefined && v !== '').map(([k, v]) => `${fieldLabel(k)}: ${formatValue(k, v)}`).join(', ')}`
      : String(entry))).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value).filter(([k, v]) => !HIDDEN.has(k) && v !== null && v !== undefined).map(([k, v]) => `${fieldLabel(k)}: ${formatValue(k, v)}`).join(', ') || '—';
  }
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (CURRENCY.has(key)) return formatCurrency(value);
  if (typeof value === 'string' && DATE_ONLY.test(value)) return formatDate(value);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDateTime(value);
  if (typeof value === 'number' || (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) && !/Id$/.test(key) && !['accountNumber', 'idNumber', 'phone', 'contractNo'].includes(key))) return formatNumber(value);
  return String(value);
}

const sameValue = (a, b) => {
  if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true;
  if (typeof a === 'string' && typeof b === 'string' && DATE_ONLY.test(a) && DATE_ONLY.test(b)) return a.slice(0, 10) === b.slice(0, 10);
  if (!Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) && typeof a !== 'object' && typeof b !== 'object' && a !== '' && b !== '') return Number(a) === Number(b);
  return JSON.stringify(a) === JSON.stringify(b);
};

/**
 * Baris tabel perbandingan: `{ key, label, before, after, changed }`.
 * - Tambah: hanya kolom yang dikirim.
 * - Ubah: kolom yang dikirim beserta nilai saat diajukan.
 * - Hapus/batal: data saat diajukan (+ alasan bila ada).
 */
export function diffRows(request) {
  const body = request.requestBody || {};
  const before = request.beforeData || {};
  if (request.actionType === 'delete') {
    const rows = Object.entries(before).filter(([key, value]) => !HIDDEN.has(key) && value !== null && typeof value !== 'object')
      .map(([key, value]) => ({ key, label: fieldLabel(key), before: formatValue(key, value), after: '—', changed: true }));
    Object.entries(body).forEach(([key, value]) => rows.push({ key, label: fieldLabel(key), before: '', after: formatValue(key, value), changed: true }));
    return rows;
  }
  return Object.entries(body).filter(([key]) => !HIDDEN.has(key)).map(([key, value]) => ({
    key,
    label: fieldLabel(key),
    before: request.actionType === 'update' && key in before ? formatValue(key, before[key]) : request.actionType === 'update' ? '—' : '',
    after: formatValue(key, value),
    changed: request.actionType !== 'update' || !(key in before) || !sameValue(before[key], value),
  }));
}
