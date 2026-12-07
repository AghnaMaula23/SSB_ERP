import { useEffect, useState } from 'react';
import { formatCurrency } from '../../project/utils/projectFormat.js';
import { listActiveMaterialTypes } from '../services/supplyService.js';
import { emptySupplyItem, lineValue } from '../utils/supplyItems.js';

/**
 * Item material kontrak supply — tambah/hapus baris seperti item Purchase
 * Order Divisi Alat. Satuan mengikuti jenis material (tidak bisa diketik).
 */
export default function SupplyItemsEditor({ items, errors = {}, onChange }) {
  const [types, setTypes] = useState(null);
  const [typeError, setTypeError] = useState('');

  useEffect(() => {
    let cancelled = false;
    listActiveMaterialTypes()
      .then((rows) => { if (!cancelled) setTypes(rows); })
      .catch((error) => { if (!cancelled) { setTypes([]); setTypeError(error.message); } });
    return () => { cancelled = true; };
  }, []);

  const patch = (key, changes) => onChange(items.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  const pickType = (key, value) => {
    const type = (types || []).find((row) => String(row.id) === value);
    patch(key, { materialTypeId: value, materialName: type?.materialName || '', unit: type?.unit || '' });
  };
  // Jenis yang sudah tersimpan tapi kini nonaktif tetap tampil di pilihannya sendiri.
  const optionsFor = (item) => {
    const list = types || [];
    return item.materialTypeId && !list.some((type) => String(type.id) === item.materialTypeId)
      ? [...list, { id: item.materialTypeId, materialName: `${item.materialName || 'Material'} (nonaktif)`, unit: item.unit }]
      : list;
  };
  const total = items.reduce((sum, item) => sum + (lineValue(item) || 0), 0);

  return (
    <div className="space-y-3">
      {typeError && <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-700">Jenis material gagal dimuat: {typeError}</p>}
      {items.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">Belum ada item material. Item boleh dikosongkan dan ditambah nanti lewat “Ubah”.</p>
      )}
      {items.map((item, index) => {
        const rowErrors = errors[item.key] || {};
        const value = lineValue(item);
        return (
          <section key={item.key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="rounded bg-brand-700 px-2 py-0.5 text-[10px] font-bold text-white">ITEM {index + 1}</span>
              <button type="button" onClick={() => onChange(items.filter((row) => row.key !== item.key))} className="text-xs font-semibold text-red-600 hover:text-red-800">Hapus item</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <label htmlFor={`${item.key}-type`} className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Jenis Material<span className="ml-0.5 text-red-500">*</span></label>
                <select id={`${item.key}-type`} value={item.materialTypeId} onChange={(event) => pickType(item.key, event.target.value)} disabled={!types} className="input-control mt-1.5 text-sm disabled:bg-slate-100">
                  <option value="">{types ? '- Pilih jenis material -' : 'Memuat jenis material...'}</option>
                  {optionsFor(item).map((type) => <option key={type.id} value={String(type.id)}>{type.materialName}{type.unit ? ` (${type.unit})` : ''}</option>)}
                </select>
                {rowErrors.materialTypeId && <p className="mt-1 text-[11px] font-medium text-red-600">{rowErrors.materialTypeId}</p>}
              </div>
              <div>
                <label htmlFor={`${item.key}-qty`} className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Target Volume</label>
                <div className="relative mt-1.5">
                  <input id={`${item.key}-qty`} type="number" min="0" step="any" value={item.targetQuantity} onChange={(event) => patch(item.key, { targetQuantity: event.target.value })} className="input-control pr-14 text-right font-mono text-sm" placeholder="Opsional" />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500">{item.unit || '—'}</span>
                </div>
                {rowErrors.targetQuantity && <p className="mt-1 text-[11px] font-medium text-red-600">{rowErrors.targetQuantity}</p>}
              </div>
              <div>
                <label htmlFor={`${item.key}-price`} className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Harga Satuan</label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500">Rp</span>
                  <input id={`${item.key}-price`} type="number" min="0" step="any" value={item.unitPrice} onChange={(event) => patch(item.key, { unitPrice: event.target.value })} className="input-control pl-9 text-right font-mono text-sm" placeholder="Opsional" />
                </div>
                {rowErrors.unitPrice && <p className="mt-1 text-[11px] font-medium text-red-600">{rowErrors.unitPrice}</p>}
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <label htmlFor={`${item.key}-notes`} className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Catatan</label>
                <input id={`${item.key}-notes`} value={item.notes} onChange={(event) => patch(item.key, { notes: event.target.value })} maxLength={500} className="input-control mt-1.5 text-sm" placeholder="Opsional — spesifikasi, quarry, dsb." />
              </div>
              <p className="text-right text-xs text-slate-500">Nilai item: <strong className="font-mono text-slate-800">{value === null ? '-' : formatCurrency(value)}</strong></p>
            </div>
          </section>
        );
      })}
      <button type="button" onClick={() => onChange([...items, emptySupplyItem()])} className="btn btn-secondary w-full text-xs">+ Tambah Item Material</button>
      {items.length > 0 && (
        <p className="rounded-lg border border-leaf-200 bg-leaf-50 px-3 py-2 text-right text-xs text-leaf-800">
          {items.length} item · Estimasi nilai kontrak: <strong className="font-mono">{formatCurrency(total)}</strong>
        </p>
      )}
    </div>
  );
}
