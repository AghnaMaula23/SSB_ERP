import { useEffect, useState } from 'react';
import { PENDING_CHANGE_EVENT } from '../services/api.js';
import { hasPermission } from '../services/permissions.js';

/**
 * Notifikasi global saat perubahan Admin di dalam project DIAJUKAN ke Divisi
 * Lapangan (API menjawab 202). Hidup di luar halaman, jadi tetap terlihat walau
 * form langsung kembali ke halaman sebelumnya.
 */
export default function PendingChangeToast() {
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let timer;
    const handle = (event) => {
      setToast({ message: event.detail?.message, code: event.detail?.changeRequest?.requestCode, id: event.detail?.changeRequest?.id });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 9000);
    };
    // Keluar / ganti akun: notifikasi milik sesi sebelumnya jangan ikut terbawa
    const handleRoute = () => { if (window.location.hash.startsWith('#/login')) setToast(null); };
    window.addEventListener(PENDING_CHANGE_EVENT, handle);
    window.addEventListener('hashchange', handleRoute);
    window.addEventListener('auth:unauthorized', handleRoute);
    return () => {
      window.removeEventListener(PENDING_CHANGE_EVENT, handle);
      window.removeEventListener('hashchange', handleRoute);
      window.removeEventListener('auth:unauthorized', handleRoute);
      clearTimeout(timer);
    };
  }, []);

  if (!toast || !hasPermission('project-change:request')) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-md rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-lg sm:inset-x-auto sm:right-5 sm:bottom-5">
      <div className="flex items-start gap-3">
        <span className="text-xl" aria-hidden="true">⏳</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-amber-900">Menunggu persetujuan Divisi Lapangan</p>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-800">{toast.message}</p>
          <a href={toast.id ? `#/admin/approvals/lapangan/${toast.id}` : '#/admin/approvals/lapangan'} onClick={() => setToast(null)} className="mt-2 inline-block text-xs font-semibold text-amber-900 underline">Lihat pengajuan{toast.code ? ` ${toast.code}` : ''}</a>
        </div>
        <button type="button" onClick={() => setToast(null)} className="text-lg leading-none text-amber-700 hover:text-amber-900" aria-label="Tutup notifikasi">×</button>
      </div>
    </div>
  );
}
