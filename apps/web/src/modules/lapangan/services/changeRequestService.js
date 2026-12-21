import { apiRequest } from '../../../services/api.js';

// API Approval Center Lapangan — pengajuan perubahan data project oleh Admin
// (/api/project-change-requests). Lapangan memutuskan, Admin memantau & membatalkan.

const query = (params) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
};

const BASE = '/api/project-change-requests';
const put = (path, body = {}) => apiRequest(path, { method: 'PUT', body: JSON.stringify(body) });

export const listChangeRequests = ({ status, search, page = 1, limit = 20, mine } = {}) =>
  apiRequest(`${BASE}${query({ status, search, page, limit, mine: mine ? 'true' : undefined })}`);
export const getChangeRequestSummary = () => apiRequest(`${BASE}/summary`);
export const getChangeRequest = (id) => apiRequest(`${BASE}/${id}`);
export const approveChangeRequest = (id, notes) => put(`${BASE}/${id}/approve`, { notes: notes || null });
export const rejectChangeRequest = (id, notes) => put(`${BASE}/${id}/reject`, { notes });
export const cancelChangeRequest = (id) => put(`${BASE}/${id}/cancel`);
