import { useState } from 'react';
import FormPage, { Field, FormError, InfoCard, SectionDivider } from '../../project/components/FormPage.jsx';
import { MockBanner } from '../../project/components/ProjectUi.jsx';
import { divisionPrefix } from '../../utils/divisionRoute.js';
import { fieldErrorsFrom } from '../../project/utils/projectFormat.js';
import SupplyItemsEditor from '../components/SupplyItemsEditor.jsx';
import { emptySupplyItem, toItemRows, validateSupplyItems } from '../utils/supplyItems.js';
import LetterPicker from '../components/LetterPicker.jsx';
import { getDeliveryNoteUrl } from '../services/deliveryService.js';
import { removeSupplyLetter } from '../services/supplyService.js';
import { isPendingApproval } from '../../../../services/api.js';
import { changeNeedsApproval } from '../../../../services/permissions.js';

const toForm = (project) => ({
  clientName: project?.clientName || '',
  projectName: project?.projectName || '',
  location: project?.location || '',
  contractNo: project?.contractNo || '',
  contractStartDate: project?.contractStartDate || '',
  contractEndDate: project?.contractEndDate || '',
  // Transaksi baru langsung dibuka dengan satu baris item, seperti form PO
  items: project ? toItemRows(project.items) : [emptySupplyItem()],
});

/**
 * "Buat Transaksi Baru" — kontrak supply: header, item material (bisa banyak
 * baris seperti PO Divisi Alat), dan foto/scan surat kontrak.
 *
 * Supply adalah kontrak ke client eksternal, bukan bagian project konstruksi,
 * jadi nama proyek & lokasi diketik bebas (backlog E18). `onSubmitForm(form,
 * letterFiles)` disediakan workspace: API untuk kontrak asli (surat diunggah
 * setelah kontrak tersimpan), penyimpanan lokal untuk kontrak contoh.
 */
export default function SupplyProjectFormPage({ project, onSubmitForm, onCancel, onSaved, onLettersChanged }) {
  const isEdit = Boolean(project);
  const [form, setForm] = useState(() => toForm(project));
  const [errors, setErrors] = useState({});
  const [itemErrors, setItemErrors] = useState({});
  const [letters, setLetters] = useState([]);
  const [letterError, setLetterError] = useState('');
  const [existingLetters, setExistingLetters] = useState(() => project?.letters || []);
  const [removingId, setRemovingId] = useState(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  // URL file berlaku 5 menit — diminta setiap kali dibuka. Tab dibuka lebih
  // dulu (masih di dalam klik) supaya tidak diblokir popup blocker.
  const openLetter = async (letter) => {
    const tab = window.open('', '_blank');
    try {
      const url = await getDeliveryNoteUrl(letter.fileId);
      if (tab) { tab.opener = null; tab.location.href = url; } else { window.location.assign(url); }
    } catch (error) {
      tab?.close();
      setLetterError(`${letter.originalName} tidak bisa dibuka: ${error.message}`);
    }
  };

  const deleteLetter = async (letter) => {
    if (!window.confirm(`Hapus surat "${letter.originalName}" dari kontrak ini?`)) return;
    setRemovingId(letter.fileId);
    setLetterError('');
    try {
      const next = await removeSupplyLetter(project.id, letter.fileId);
      setExistingLetters(next);
      onLettersChanged?.(next);
    } catch (error) {
      setLetterError(error.message);
    } finally {
      setRemovingId(null);
    }
  };

  const update = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!form.clientName.trim()) nextErrors.clientName = 'Nama client wajib diisi.';
    if (!form.projectName.trim()) nextErrors.projectName = 'Nama pekerjaan client wajib diisi.';
    if (form.contractStartDate && form.contractEndDate && form.contractStartDate > form.contractEndDate) nextErrors.contractEndDate = 'Akhir kontrak tidak boleh sebelum mulai kontrak.';
    const nextItemErrors = validateSupplyItems(form.items);
    setErrors(nextErrors);
    setItemErrors(nextItemErrors);
    if (Object.keys(nextErrors).length || Object.keys(nextItemErrors).length) {
      setFormError(Object.keys(nextItemErrors).length ? 'Periksa kembali item material yang ditandai merah.' : '');
      return;
    }

    setBusy(true);
    setFormError('');
    try {
      onSaved(await onSubmitForm(form, letters));
    } catch (error) {
      // Admin: perubahan kontrak diajukan ke Lapangan (notifikasi global)
      if (isPendingApproval(error)) { onCancel(); return; }
      const apiErrors = fieldErrorsFrom(error);
      // Nama field backend `supplyProjectName`; di form disebut projectName.
      if (apiErrors.supplyProjectName) apiErrors.projectName = apiErrors.supplyProjectName;
      setErrors(apiErrors);
      setFormError(error.message);
      setBusy(false);
    }
  };

  return (
    <FormPage
      needsApproval={isEdit && !project.isDemo && changeNeedsApproval()}
      breadcrumb={isEdit
        ? [{ label: 'Supply', href: `#/${divisionPrefix()}/supply` }, { label: project.projectName, href: `#/${divisionPrefix()}/supply/${project.id}` }, { label: 'Ubah' }]
        : [{ label: 'Supply', href: `#/${divisionPrefix()}/supply` }, { label: 'Transaksi Baru' }]}
      icon="🚚"
      title={isEdit ? 'Ubah Kontrak Supply' : 'Buat Transaksi Baru'}
      subtitle={isEdit ? project.projectCode : 'Kontrak supply material ke client eksternal'}
      busy={busy}
      onCancel={onCancel}
      onSubmit={handleSubmit}
      submitLabel={isEdit ? 'Simpan Perubahan' : 'Simpan'}
      footerNote={<><span className="text-red-500">*</span> wajib diisi</>}
      aside={(
        <InfoCard title="Kontrak supply">
          <p>SSB bertindak sebagai supplier. Nama pekerjaan & lokasi adalah milik client — tujuan pengiriman material, bukan project konstruksi SSB.</p>
          <p>Kode SPL dibuat otomatis saat disimpan.</p>
          <p>Tahun kontrak diambil dari tanggal mulai kontrak.</p>
          <p><b>Item material</b>: satu baris per jenis material. Satuan mengikuti master jenis material; target volume &amp; harga satuan opsional.</p>
          <p><b>Foto surat</b>: lampirkan SPK / PO client / surat kontrak. Bisa langsung dari kamera HP.</p>
        </InfoCard>
      )}
    >
      {project?.isDemo && <MockBanner>Ini kontrak contoh — perubahan hanya tersimpan di browser ini.</MockBanner>}
      <FormError>{formError}</FormError>

      <Field label="Client" htmlFor="clientName" required error={errors.clientName}>
        <input id="clientName" name="clientName" value={form.clientName} onChange={update} maxLength={255} className="input-control text-sm" placeholder="Masukkan nama perusahaan..." autoFocus={!isEdit} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nama Pekerjaan Client" htmlFor="projectName" required error={errors.projectName}>
          <input id="projectName" name="projectName" value={form.projectName} onChange={update} maxLength={255} className="input-control text-sm" placeholder="Contoh: Gudang Logistik Cikarang" />
        </Field>
        <Field label="Lokasi Pengiriman" htmlFor="location" error={errors.location}>
          <input id="location" name="location" value={form.location} onChange={update} maxLength={255} className="input-control text-sm" placeholder="Contoh: Cikarang, Bekasi" />
        </Field>
      </div>

      <SectionDivider>Kontrak</SectionDivider>
      <Field label="Nomor Kontrak" htmlFor="contractNo" error={errors.contractNo}>
        <input id="contractNo" name="contractNo" value={form.contractNo} onChange={update} maxLength={100} className="input-control text-sm sm:max-w-sm" placeholder="Contoh: SPK/WIKA/2026/031" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Mulai Kontrak" htmlFor="contractStartDate" error={errors.contractStartDate} hint={form.contractStartDate ? `Tahun kontrak ${form.contractStartDate.slice(0, 4)}` : 'Menentukan tahun kontrak.'}>
          <input id="contractStartDate" name="contractStartDate" type="date" value={form.contractStartDate} onChange={update} className="input-control text-sm" />
        </Field>
        <Field label="Akhir Kontrak" htmlFor="contractEndDate" error={errors.contractEndDate}>
          <input id="contractEndDate" name="contractEndDate" type="date" value={form.contractEndDate} min={form.contractStartDate || undefined} onChange={update} className="input-control text-sm" />
        </Field>
      </div>

      <SectionDivider>Item Material</SectionDivider>
      <SupplyItemsEditor
        items={form.items}
        errors={itemErrors}
        onChange={(items) => { setForm((current) => ({ ...current, items })); setItemErrors({}); }}
      />

      <SectionDivider>Foto Surat</SectionDivider>
      {project?.isDemo ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500">Kontrak contoh tidak menyimpan file — lampiran surat hanya untuk kontrak asli.</p>
      ) : (
        <LetterPicker
          files={letters}
          onChange={(next, rejected = []) => { setLetters(next); setLetterError(rejected.join(' ')); }}
          existing={existingLetters}
          onOpenExisting={openLetter}
          onRemoveExisting={isEdit ? deleteLetter : undefined}
          busyId={removingId}
          error={letterError}
          disabled={busy}
        />
      )}
    </FormPage>
  );
}
