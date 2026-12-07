import { useState } from 'react';
import { Breadcrumb, LoadingPanel, Notice, PageHeader, StatusBadge } from '../../admin/project/components/ProjectUi.jsx';
import { RejectReasonForm } from '../../admin/approvals/components/ApprovalUi.jsx';
import { formatDateTime } from '../../admin/project/utils/projectFormat.js';
import { DecisionTrail, InfoGrid } from '../components/FieldUi.jsx';
import { useRecord } from '../hooks/useFieldData.js';
import { approveChangeRequest, cancelChangeRequest, getChangeRequest, rejectChangeRequest } from '../services/changeRequestService.js';
import { ACTION_STYLE, CHANGE_STATUS, diffRows } from '../utils/changeRequestFormat.js';
import { currentUserId } from '../utils/fieldFormat.js';
import { hasPermission } from '../../../services/permissions.js';

/**
 * Detail satu pengajuan perubahan: perbandingan data sebelum vs diajukan, lalu
 * keputusan (Lapangan) atau pembatalan (Admin pengaju).
 */
export default function ChangeRequestDetailPage({ recordId, basePath, listLabel = 'Approval Center', crumbs = [{ label: 'Divisi Lapangan' }], onDone, embedded = false }) {
  const { data: request, error, reload } = useRecord(() => getChangeRequest(recordId), recordId);
  const [mode, setMode] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  if (error && !request) return <Notice tone="error">{error}</Notice>;
  if (!request) return <LoadingPanel>Memuat pengajuan...</LoadingPanel>;

  const pending = request.status === 'pending';
  const isRequester = request.requestedBy?.id === currentUserId();
  const canDecide = pending && hasPermission('project-change:approve') && !isRequester;
  const canCancel = pending && isRequester;
  const rows = diffRows(request);
  const showBefore = request.actionType !== 'create';

  const run = async (action, doneText) => {
    setBusy(true);
    setActionError('');
    try {
      await action();
      onDone?.(doneText);
    } catch (requestError) {
      setActionError(requestError.message);
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!embedded && <Breadcrumb items={[...crumbs, { label: listLabel, href: `#/${basePath}` }, { label: request.requestCode }]} />}
      <PageHeader
        title={request.title}
        subtitle={`${request.requestCode} · ${request.operationLabel} · ${request.contextLabel || '-'}`}
        actions={<a href={`#/${basePath}`} className="btn btn-secondary text-xs">← {listLabel}</a>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusBadge status={request.status} map={CHANGE_STATUS} />
        <StatusBadge status={request.actionType} map={ACTION_STYLE} />
      </div>
      {pending && request.lastError && (
        <Notice tone="error">Percobaan terakhir menyetujui gagal: {request.lastError}. Data project sudah berubah sejak diajukan — tolak dengan alasan, atau Admin membatalkan dan mengajukan ulang.</Notice>
      )}
      {actionError && <Notice tone="error">{actionError}</Notice>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <InfoGrid rows={[
            ['Diajukan oleh', request.requestedBy?.fullName],
            ['Waktu pengajuan', formatDateTime(request.requestedAt)],
            ['Project / tahapan', request.contextLabel],
            request.requestNotes && ['Catatan pengaju', request.requestNotes],
          ]} />

          <section className="card-panel overflow-hidden" aria-label="Rincian perubahan">
            <header className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-900">Rincian Perubahan</h2>
              <p className="text-[11px] text-slate-500">
                {request.actionType === 'create' && 'Data baru yang akan ditambahkan.'}
                {request.actionType === 'update' && 'Kolom yang diubah ditandai. "Sebelum" = data saat diajukan.'}
                {request.actionType === 'delete' && 'Data ini akan dihapus / dibatalkan.'}
              </p>
            </header>
            {rows.length === 0 ? <p className="p-4 text-xs text-slate-500">Tidak ada kolom yang dikirim.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-white text-left text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Kolom</th>
                      {showBefore && <th className="px-4 py-2 font-semibold">Sebelum</th>}
                      <th className="px-4 py-2 font-semibold">{request.actionType === 'delete' ? 'Sesudah' : 'Diajukan'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row) => (
                      <tr key={row.key} className={row.changed && request.actionType === 'update' ? 'bg-amber-50/60' : ''}>
                        <td className="whitespace-nowrap px-4 py-2 font-semibold text-slate-700">{row.label}</td>
                        {showBefore && <td className="whitespace-pre-line px-4 py-2 text-slate-500">{row.before}</td>}
                        <td className={`whitespace-pre-line px-4 py-2 ${row.changed ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{row.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {request.status === 'approved' && request.resultData?.message && (
            <Notice tone="success">Diterapkan: {request.resultData.message}</Notice>
          )}
        </div>

        <aside className="space-y-4">
          {canDecide && (
            <section className="card-panel space-y-3 p-4" aria-label="Keputusan">
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">Keputusan Lapangan</p>
              {mode === 'reject' ? (
                <RejectReasonForm
                  label="Alasan penolakan"
                  placeholder="Contoh: Volume tidak sesuai kondisi lapangan"
                  onSubmit={(reason) => run(() => rejectChangeRequest(request.id, reason), `${request.requestCode} ditolak.`)}
                  onCancel={() => setMode('')}
                />
              ) : (
                <>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Catatan (opsional)</span>
                    <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} rows={2} className="input-control mt-1 text-sm" placeholder="Catatan untuk Admin" />
                  </label>
                  <p className="text-[11px] leading-relaxed text-slate-500">Menyetujui akan langsung menerapkan perubahan ini atas nama Anda.</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => run(() => approveChangeRequest(request.id, notes.trim()), `${request.requestCode} disetujui dan diterapkan.`)} className="btn flex-1 bg-leaf-700 text-xs text-white hover:bg-leaf-800 disabled:opacity-50">{busy ? 'Menerapkan...' : 'Setujui'}</button>
                    <button type="button" disabled={busy} onClick={() => setMode('reject')} className="btn btn-secondary flex-1 text-xs text-red-600">Tolak</button>
                  </div>
                </>
              )}
            </section>
          )}
          {pending && isRequester && hasPermission('project-change:approve') && (
            <Notice tone="warning">Anda pengaju pengajuan ini, jadi tidak bisa memutuskannya sendiri.</Notice>
          )}
          {canCancel && (
            <section className="card-panel space-y-2 p-4">
              <p className="text-xs text-slate-600">Belum diputuskan Lapangan. Tarik pengajuan bila ada yang salah, lalu ajukan ulang.</p>
              <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Batalkan pengajuan ${request.requestCode}?`)) run(() => cancelChangeRequest(request.id), `${request.requestCode} dibatalkan.`); }} className="btn btn-secondary w-full text-xs text-red-600">Batalkan Pengajuan</button>
            </section>
          )}
          <DecisionTrail entries={[
            { title: 'Diajukan', by: request.requestedBy, at: request.requestedAt, notes: request.requestNotes },
            request.status !== 'pending' && { title: CHANGE_STATUS[request.status]?.label || request.status, by: request.decidedBy, at: request.decidedAt, notes: request.decisionNotes },
          ].filter(Boolean)} />
        </aside>
      </div>
    </>
  );
}
