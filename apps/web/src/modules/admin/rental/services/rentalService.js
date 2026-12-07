import { apiRequest } from '../../../../services/api.js';
import { getPool } from '../../project/services/projectService.js';
import { PACKETS, buildUnitNotes } from '../utils/rentalFormat.js';
import { filledLines } from '../utils/unitForm.js';

const RENTAL_API = '/api/projects/external-rental';

const query = (params) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
};

const nullIfBlank = (value) => {
  const text = String(value ?? '').trim();
  return text === '' ? null : text;
};

// ============================================================
// KONTRAK RENTAL — header external_rental_projects
// ============================================================

const projectPayload = (form) => ({
  rentalProjectName: form.projectName.trim(),
  clientName: nullIfBlank(form.clientName),
  location: nullIfBlank(form.location),
  contractNo: nullIfBlank(form.contractNo),
  contractStartDate: nullIfBlank(form.contractStartDate),
  contractEndDate: nullIfBlank(form.contractEndDate),
  billingMethod: nullIfBlank(form.billingMethod),
});

export async function listRentalProjects({ page = 1, limit = 100, status, search } = {}) {
  return apiRequest(`${RENTAL_API}${query({ page, limit, status, search })}`);
}

export async function getRentalProject(id) {
  return apiRequest(`${RENTAL_API}/${id}`);
}

export async function createRentalProject(form) {
  return apiRequest(RENTAL_API, { method: 'POST', body: JSON.stringify(projectPayload(form)) });
}

export async function updateRentalProject(id, form) {
  return apiRequest(`${RENTAL_API}/${id}`, { method: 'PUT', body: JSON.stringify(projectPayload(form)) });
}

export async function changeRentalProjectStatus(id, status) {
  return apiRequest(`${RENTAL_API}/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
}

// ============================================================
// UNIT — Request Alat external_rental + pool item hasil approval
// ============================================================

/** Ringkasan satu baris unit untuk catatan header request (dibaca Divisi Alat). */
const lineSummary = (line) => [
  `${line.typeName || 'Unit'} ×${Number(line.quantity || 1)}`,
  PACKETS[line.packet]?.label,
  line.operator?.trim() && `operator ${line.operator.trim()}`,
].filter(Boolean).join(' — ');

/**
 * "Unit Baru" = SATU Request Alat external_rental berisi banyak baris unit
 * (seperti item PO). Admin pembuatnya, jadi request langsung masuk antrean
 * Divisi Alat (equipment_review). Operator, paket, dan catatan belum punya
 * kolom di backend — dititipkan sebagai teks terstruktur di itemNotes per baris
 * (lihat buildUnitNotes); requestNotes berisi ringkasan semua baris.
 * `request` = { neededDate, locationDetail, lines } (utils/unitForm.js).
 */
export async function createRentalUnitRequest(projectId, request) {
  const lines = filledLines(request);
  return apiRequest('/api/request-alat', {
    method: 'POST',
    body: JSON.stringify({
      requestType: 'external_rental',
      externalRentalProjectId: Number(projectId),
      neededDate: nullIfBlank(request.neededDate),
      locationDetail: nullIfBlank(request.locationDetail),
      requestNotes: lines.length === 1 ? buildUnitNotes(lines[0]) : lines.map((line) => `• ${lineSummary(line)}`).join('\n'),
      items: lines.map((line) => ({
        equipmentTypeId: Number(line.equipmentTypeId),
        requestedQuantity: Number(line.quantity || 1),
        estimatedWorkhours: line.estimatedWorkhours === '' ? null : Number(line.estimatedWorkhours),
        itemNotes: buildUnitNotes(line),
      })),
    }),
  });
}

export async function cancelRentalUnitRequest(requestId) {
  return apiRequest(`/api/request-alat/${requestId}/cancel`, { method: 'PUT' });
}

/** Semua request + pool (beserta item) milik satu kontrak rental. */
export async function loadRentalUnits(projectId) {
  const [requests, pools] = await Promise.all([
    apiRequest(`/api/request-alat${query({ requestType: 'external_rental', externalRentalProjectId: projectId, limit: 100 })}`),
    apiRequest(`/api/projects/equipment-pools${query({ ownerType: 'external_rental_project', externalRentalProjectId: projectId, limit: 100 })}`),
  ]);
  // Detail request dibutuhkan untuk jenis alat & kaitan request item → pool item.
  const [requestDetails, poolDetails] = await Promise.all([
    Promise.all((requests.data || []).map((row) => apiRequest(`/api/request-alat/${row.id}`))),
    Promise.all((pools.data || []).map((pool) => getPool(pool.id))),
  ]);
  return { requests: requestDetails, pools: poolDetails };
}

// ============================================================
// TIMESHEET — jam kerja sourceType external_rental
// ============================================================

/** Jam kerja satu unit fisik, disaring ke pool item kontrak ini oleh pemanggil. */
export async function listRentalWorkhours(equipmentItemId, { startDate, endDate } = {}) {
  return apiRequest(`/api/equipment/items/${equipmentItemId}/workhour-logs${query({ sourceType: 'external_rental', startDate, endDate, limit: 100 })}`);
}

/** Log tidak diubah: salah input dibatalkan (alasan wajib), lalu dicatat ulang. */
export async function voidRentalWorkhour(logId, reason) {
  return apiRequest(`/api/equipment/workhour-logs/${logId}/void`, { method: 'PUT', body: JSON.stringify({ reason: reason.trim() }) });
}

/**
 * Satu lembar timesheet: semua sesi masuk atau tidak sama sekali. totalWorkhour
 * dihitung backend dari jam mulai/selesai, jadi tidak dikirim (E23).
 */
export async function createRentalSheet(poolItemId, workDate, sessions) {
  return apiRequest('/api/equipment/workhour-logs/rental-sheet', {
    method: 'POST',
    body: JSON.stringify({ equipmentPoolItemId: Number(poolItemId), workDate, sessions }),
  });
}
