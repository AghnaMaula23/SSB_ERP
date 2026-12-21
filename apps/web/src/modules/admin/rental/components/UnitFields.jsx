import { useEffect, useState } from 'react';
import { Field } from '../../project/components/FormPage.jsx';
import { getEquipmentTypes } from '../../../alat/services/alatService.js';
import { PACKETS } from '../utils/rentalFormat.js';
import { emptyUnitLine, totalUnits } from '../utils/unitForm.js';

/**
 * Isian unit sewa = isi Request Alat external_rental (backlog E18). Satu
 * pengajuan bisa berisi banyak baris unit, seperti item Purchase Order Divisi
 * Alat: tanggal dibutuhkan & lokasi kerja diisi sekali (milik request), lalu
 * per baris jenis, jumlah, paket, estimasi jam, operator, catatan. Merek/model
 * sengaja tidak ditanyakan — memilih unit adalah wewenang Divisi Alat.
 * Operator & paket belum punya kolom; dititipkan di catatan item (buildUnitNotes).
 */
export default function UnitFields({ form, errors = {}, onChange, idPrefix = 'unit' }) {
  const [types, setTypes] = useState(null);
  const [typeError, setTypeError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getEquipmentTypes()
      .then((rows) => { if (!cancelled) setTypes(rows || []); })
      .catch((error) => { if (!cancelled) { setTypes([]); setTypeError(error.message); } });
    return () => { cancelled = true; };
  }, []);

  const id = (name, key = '') => `${idPrefix}-${name}${key ? `-${key}` : ''}`;
  const setShared = (name) => (event) => onChange({ [name]: event.target.value });
  const setLine = (key, patch) => onChange({ lines: form.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)) });
  const lineValue = (key, name) => (event) => setLine(key, {
    [name]: event.target.value,
    ...(name === 'equipmentTypeId' && { typeName: (types || []).find((type) => String(type.id) === event.target.value)?.typeName || '' }),
  });
  const units = totalUnits(form);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Field label="Tanggal Dibutuhkan" htmlFor={id('neededDate')} error={errors.neededDate}>
          <input id={id('neededDate')} type="date" value={form.neededDate} onChange={setShared('neededDate')} className="input-control text-sm" />
        </Field>
        <Field label="Lokasi Kerja" htmlFor={id('locationDetail')} error={errors.locationDetail} hint="Titik pengiriman unit di lokasi penyewa — berlaku untuk semua unit di pengajuan ini.">
          <input id={id('locationDetail')} value={form.locationDetail} onChange={setShared('locationDetail')} maxLength={255} className="input-control text-sm" placeholder="Contoh: Gerbang 2, Kawasan Industri Cikande" />
        </Field>
      </div>
      {typeError && <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-700">Jenis alat gagal dimuat: {typeError}</p>}

      {form.lines.map((line, index) => {
        const lineErrors = errors.lines?.[line.key] || {};
        return (
          <section key={line.key} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <span className="rounded bg-brand-700 px-2 py-0.5 text-[10px] font-bold text-white">UNIT {index + 1}</span>
                {line.typeName && <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{line.typeName} × {line.quantity || 0}</span>}
              </div>
              {form.lines.length > 1 && <button type="button" onClick={() => onChange({ lines: form.lines.filter((row) => row.key !== line.key) })} className="text-xs font-semibold text-red-600 hover:text-red-800">Hapus unit</button>}
            </div>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
              <Field label="Jenis Alat" htmlFor={id('equipmentTypeId', line.key)} required error={lineErrors.equipmentTypeId}>
                <select id={id('equipmentTypeId', line.key)} value={line.equipmentTypeId} onChange={lineValue(line.key, 'equipmentTypeId')} disabled={!types} className="input-control text-sm disabled:bg-slate-100">
                  <option value="">{types ? '- Pilih jenis alat -' : 'Memuat jenis alat...'}</option>
                  {(types || []).map((type) => <option key={type.id} value={type.id}>{type.typeName}</option>)}
                </select>
              </Field>
              <Field label="Jumlah" htmlFor={id('quantity', line.key)} required error={lineErrors.quantity}>
                <input id={id('quantity', line.key)} type="number" min="1" max="100" step="1" value={line.quantity} onChange={lineValue(line.key, 'quantity')} className="input-control font-mono text-sm" />
              </Field>
            </div>

            <fieldset>
              <legend className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Packet</legend>
              <div className="mt-1.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                {Object.entries(PACKETS).map(([value, packet]) => {
                  const active = line.packet === value;
                  return (
                    <label key={value} className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-center transition ${active ? 'bg-white text-brand-800 shadow-sm ring-2 ring-brand-600' : 'text-slate-500 hover:text-slate-800'}`}>
                      <input type="radio" name={id('packet', line.key)} value={value} checked={active} onChange={lineValue(line.key, 'packet')} className="sr-only" />
                      <span aria-hidden="true">{packet.icon}</span>
                      <span>
                        <span className="block text-sm font-bold">{packet.label}</span>
                        <span className="block text-[10px] font-medium opacity-80">{packet.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <Field label="Estimasi Jam" htmlFor={id('estimatedWorkhours', line.key)} error={lineErrors.estimatedWorkhours} hint="Total, opsional.">
                <input id={id('estimatedWorkhours', line.key)} type="number" min="0" step="1" value={line.estimatedWorkhours} onChange={lineValue(line.key, 'estimatedWorkhours')} className="input-control font-mono text-sm" />
              </Field>
              <Field label="Operator" htmlFor={id('operator', line.key)} hint="Opsional — operator yang ikut dengan unit.">
                <input id={id('operator', line.key)} value={line.operator} onChange={lineValue(line.key, 'operator')} maxLength={100} className="input-control text-sm" placeholder="Contoh: Ahmad Suganda" />
              </Field>
            </div>
            <Field label="Catatan untuk Divisi Alat" htmlFor={id('extra', line.key)}>
              <input id={id('extra', line.key)} value={line.extra} onChange={lineValue(line.key, 'extra')} maxLength={200} className="input-control text-sm" placeholder="Opsional" />
            </Field>
          </section>
        );
      })}

      <button type="button" onClick={() => onChange({ lines: [...form.lines, emptyUnitLine()] })} className="btn btn-secondary w-full text-xs">+ Tambah Unit</button>
      {errors.form && <p className="text-[11px] font-medium text-red-600">{errors.form}</p>}
      {units > 0 && (
        <p className="rounded-lg border border-leaf-200 bg-leaf-50 px-3 py-2 text-xs text-leaf-800">
          Dikirim sebagai <b>satu Request Alat</b> ke Divisi Alat: {form.lines.filter((line) => line.equipmentTypeId).length} jenis alat · total {units} unit.
        </p>
      )}
    </div>
  );
}
