import { useState } from 'react';
import ResponsiveTable from '../../../components/ResponsiveTable.jsx';
import { Breadcrumb, Notice, PageHeader, StatusBadge } from '../../admin/project/components/ProjectUi.jsx';
import { FilterChips, Pager } from '../../admin/approvals/components/ApprovalUi.jsx';
import { formatDateTime } from '../../admin/project/utils/projectFormat.js';
import { ListCard } from '../components/FieldUi.jsx';
import { useRecord } from '../hooks/useFieldData.js';
import { listChangeRequests } from '../services/changeRequestService.js';
import { ACTION_STYLE, CHANGE_STATUS } from '../utils/changeRequestFormat.js';

const STATUS_FILTERS = [
  { value: 'pending', label: 'Menunggu' },
  { value: 'approved', label: 'Disetujui' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: '', label: 'Semua' },
];

/**
 * Daftar pengajuan perubahan data project.
 * - mode "decide" (Divisi Lapangan): antrean yang harus disetujui/ditolak.
 * - mode "mine" (Admin): pengajuan yang sudah dikirim ke Lapangan.
 * `embedded`: tanpa breadcrumb/judul (dipakai di dalam Pusat Approval Admin).
 */
export default function ChangeRequestListPage({ mode = 'decide', basePath, initialNotice, embedded = false }) {
  const [status, setStatus] = useState('pending');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useRecord(() => listChangeRequests({ status, search: term, page }), `${status}|${term}|${page}`);
  const pendingCount = data?.summary?.pendingCount;
  const rows = data?.data || [];

  const filters = (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <FilterChips
        options={STATUS_FILTERS.map((option) => (option.value === 'pending' && pendingCount !== undefined ? { ...option, count: pendingCount } : option))}
        value={status}
        onChange={(value) => { setStatus(value); setPage(1); }}
      />
      <form onSubmit={(event) => { event.preventDefault(); setTerm(search.trim()); setPage(1); }} className="flex gap-2">
        <input value={search} onChange={(event) => setSearch(event.target.value)} className="input-control h-9 text-xs sm:w-56" placeholder="Cari kode, judul, project..." aria-label="Cari pengajuan" />
        <button type="submit" className="btn btn-secondary text-xs">Cari</button>
      </form>
    </div>
  );

  return (
    <>
      {!embedded && (
        <>
          <Breadcrumb items={[{ label: 'Divisi Lapangan' }, { label: 'Approval Center' }]} />
          <PageHeader
            title="Approval Center"
            subtitle="Perubahan data project yang diajukan Admin — header project, tahapan, pekerja, progress, log tenaga kerja, jam kerja alat, dan stok material. Data baru berubah setelah Anda setujui."
          />
        </>
      )}
      {embedded && (
        <p className="mb-3 text-xs leading-relaxed text-slate-600">
          Perubahan Admin di dalam project (header, tahapan, pekerja, progress, log, jam alat, stok) tidak langsung tersimpan — dikirim ke <strong>Divisi Lapangan</strong> untuk disetujui. Pantau statusnya di sini; pengajuan yang masih menunggu bisa dibatalkan.
        </p>
      )}
      <Notice tone="success">{initialNotice}</Notice>
      <ListCard filters={filters}>
        <ResponsiveTable
          columns={[
            { key: 'code', label: 'Kode', primary: true, render: (row) => <a href={`#/${basePath}/${row.id}`} className="font-mono text-sm font-bold text-leaf-700 hover:underline">{row.requestCode}</a> },
            { key: 'action', label: 'Aksi', render: (row) => <StatusBadge status={row.actionType} map={ACTION_STYLE} /> },
            { key: 'title', label: 'Perubahan', render: (row) => (
              <span className="block min-w-0 text-xs">
                <span className="font-semibold text-slate-900">{row.title}</span>
                <span className="block text-[11px] text-slate-500">{row.contextLabel || '-'}</span>
                {row.status === 'pending' && row.lastError && <span className="mt-0.5 block text-[11px] font-medium text-red-600">Gagal diterapkan: {row.lastError}</span>}
              </span>
            ) },
            { key: 'by', label: mode === 'decide' ? 'Diajukan' : 'Dikirim', render: (row) => (
              <span className="whitespace-nowrap text-[11px] text-slate-600">{mode === 'decide' && <span className="block font-semibold text-slate-800">{row.requestedBy?.fullName}</span>}{formatDateTime(row.requestedAt)}</span>
            ) },
            { key: 'status', label: 'Status', align: 'center', render: (row) => <StatusBadge status={row.status} map={CHANGE_STATUS} /> },
            { key: 'open', label: '', align: 'right', render: (row) => <a href={`#/${basePath}/${row.id}`} className="btn btn-secondary text-[11px]">{mode === 'decide' && row.status === 'pending' ? 'Periksa' : 'Detail'}</a> },
          ]}
          rows={rows}
          rowKey={(row) => row.id}
          loading={!data && !error}
          error={error}
          empty={status === 'pending' ? 'Tidak ada pengajuan yang menunggu.' : 'Belum ada pengajuan.'}
        />
        {data?.total > 0 && <Pager page={page} totalPages={Math.max(1, data.totalPages || 1)} total={data.total} shown={rows.length} onChange={setPage} label="pengajuan" />}
      </ListCard>
    </>
  );
}
