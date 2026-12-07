import { useEffect, useMemo, useRef } from 'react';
import { LETTER_ACCEPT, LETTER_MAX_FILES, screenLetterFiles, sizeLabel } from '../utils/supplyItems.js';

/**
 * Pilih foto/scan surat (SPK, PO client, surat kontrak) — bisa dari kamera HP.
 * File baru hanya ditampung di form; diunggah setelah kontrak tersimpan.
 * `existing` = surat yang sudah tersimpan (mode ubah) beserta aksi buka/hapus.
 */
export default function LetterPicker({ files, onChange, existing = [], onOpenExisting, onRemoveExisting, busyId, error, disabled = false }) {
  const inputRef = useRef(null);
  const previews = useMemo(() => files.map((file) => ({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null })), [files]);
  useEffect(() => () => previews.forEach((preview) => preview.url && URL.revokeObjectURL(preview.url)), [previews]);
  const room = LETTER_MAX_FILES - files.length;

  return (
    <div className="space-y-3">
      {existing.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {existing.map((letter) => (
            <li key={letter.fileId} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-lg" aria-hidden="true">{letter.mimeType === 'application/pdf' ? '📄' : '🖼️'}</span>
              <button type="button" onClick={() => onOpenExisting?.(letter)} className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-brand-700 hover:underline" title="Buka file">{letter.originalName}</button>
              <span className="shrink-0 text-[11px] text-slate-400">{sizeLabel(letter.sizeBytes)}</span>
              {onRemoveExisting && (
                <button type="button" disabled={busyId === letter.fileId} onClick={() => onRemoveExisting(letter)} className="shrink-0 text-[11px] font-semibold text-red-600 hover:text-red-800 disabled:opacity-50">{busyId === letter.fileId ? '...' : 'Hapus'}</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {previews.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {previews.map(({ file, url }, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
              {url
                ? <img src={url} alt={file.name} className="h-24 w-full object-cover" />
                : <div className="flex h-24 items-center justify-center bg-slate-50 text-3xl" aria-hidden="true">📄</div>}
              <p className="truncate px-2 py-1 text-[10px] text-slate-600" title={file.name}>{file.name} · {sizeLabel(file.size)}</p>
              <button type="button" onClick={() => onChange(files.filter((_, i) => i !== index))} className="absolute right-1 top-1 rounded-full bg-white/90 px-1.5 text-xs font-bold text-red-600 shadow hover:bg-white" aria-label={`Batalkan ${file.name}`}>×</button>
            </li>
          ))}
        </ul>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={LETTER_ACCEPT}
        multiple
        className="sr-only"
        aria-label="Pilih foto surat"
        onChange={(event) => {
          const { accepted, rejected } = screenLetterFiles(event.target.files);
          onChange([...files, ...accepted].slice(0, LETTER_MAX_FILES), rejected);
          event.target.value = '';
        }}
      />
      <button type="button" disabled={disabled || room <= 0} onClick={() => inputRef.current?.click()} className="flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition hover:border-brand-400 hover:bg-brand-50/40 disabled:cursor-not-allowed disabled:opacity-60">
        <span className="text-2xl" aria-hidden="true">📷</span>
        <span className="text-xs font-semibold text-slate-700">{room > 0 ? 'Ambil / pilih foto surat' : `Maksimal ${LETTER_MAX_FILES} file sekali unggah`}</span>
        <span className="text-[11px] text-slate-500">SPK, PO client, atau surat kontrak · JPG, PNG, WebP, PDF · maks 10 MB per file</span>
      </button>
      {error && <p className="text-[11px] font-medium text-red-600">{error}</p>}
    </div>
  );
}
