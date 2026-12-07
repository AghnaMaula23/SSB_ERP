import { formatCurrency, formatNumber } from '../../project/utils/projectFormat.js';

/**
 * Isi kontrak supply di halaman rekap: item material (target vs realisasi
 * ritase aktif) dan foto/scan surat kontrak. Realisasi dihitung dari baris
 * ritase yang sudah dimuat halaman — dicocokkan lewat nama jenis material.
 */
export default function SupplyContractPanel({ project, deliveries, loading, onOpenLetter }) {
  const items = project.items || [];
  const letters = project.letters || [];
  if (!items.length && !letters.length) return null;

  const realized = new Map();
  deliveries.filter((row) => !row.isCancelled).forEach((row) => realized.set(row.material, (realized.get(row.material) || 0) + Number(row.volume || 0)));
  const totalValue = items.reduce((sum, item) => sum + (item.estimatedValue || 0), 0);

  return (
    <div className={`mb-5 grid gap-4 ${letters.length && items.length ? 'xl:grid-cols-[minmax(0,1fr)_20rem]' : ''}`}>
      {items.length > 0 && (
        <section className="card-panel overflow-hidden" aria-label="Item material kontrak">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <h2 className="text-sm font-bold text-slate-900">Item Material Kontrak <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{items.length}</span></h2>
            {totalValue > 0 && <span className="text-xs text-slate-600">Estimasi nilai: <b className="font-mono text-slate-900">{formatCurrency(totalValue)}</b></span>}
          </header>
          <div className="overflow-x-auto">
            <table className="table-modern">
              <thead>
                <tr><th className="w-10 text-center">No</th><th>Material</th><th className="text-right">Target</th><th className="text-right">Realisasi</th><th className="w-40">Capaian</th><th className="text-right">Harga Satuan</th><th className="text-right">Nilai</th></tr>
              </thead>
              <tbody>
                {items.map((item, index) => {
                  const name = item.materialType?.materialName || '-';
                  const done = realized.get(name) || 0;
                  const pct = item.targetQuantity ? Math.min(100, Math.round((done / item.targetQuantity) * 100)) : null;
                  return (
                    <tr key={item.id}>
                      <td className="text-center text-xs text-slate-500">{index + 1}</td>
                      <td className="text-sm font-semibold text-slate-800">{name}{item.notes && <span className="block text-[11px] font-normal text-slate-500">{item.notes}</span>}</td>
                      <td className="whitespace-nowrap text-right font-mono text-xs">{item.targetQuantity ? `${formatNumber(item.targetQuantity)} ${item.unit || ''}` : '-'}</td>
                      <td className="whitespace-nowrap text-right font-mono text-xs font-semibold">{loading ? '...' : `${formatNumber(done)} ${item.unit || ''}`}</td>
                      <td>
                        {pct === null ? <span className="text-[11px] text-slate-400">Tanpa target</span> : (
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${pct >= 100 ? 'bg-leaf-500' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} /></div>
                            <span className="w-9 text-right text-[11px] font-semibold text-slate-600">{pct}%</span>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-right font-mono text-xs">{item.unitPrice !== null && item.unitPrice !== undefined ? formatCurrency(item.unitPrice) : '-'}</td>
                      <td className="whitespace-nowrap text-right font-mono text-xs font-semibold">{item.estimatedValue !== null && item.estimatedValue !== undefined ? formatCurrency(item.estimatedValue) : '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {letters.length > 0 && (
        <section className="card-panel p-4" aria-label="Foto surat kontrak">
          <h2 className="text-sm font-bold text-slate-900">Foto Surat <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{letters.length}</span></h2>
          <ul className="mt-3 space-y-2">
            {letters.map((letter) => (
              <li key={letter.fileId}>
                <button type="button" onClick={() => onOpenLetter(letter)} className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-brand-300 hover:bg-brand-50">
                  <span aria-hidden="true">{letter.mimeType === 'application/pdf' ? '📄' : '🖼️'}</span>
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-brand-700">{letter.originalName}</span>
                  <span className="text-[11px] text-slate-400">Buka ↗</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
