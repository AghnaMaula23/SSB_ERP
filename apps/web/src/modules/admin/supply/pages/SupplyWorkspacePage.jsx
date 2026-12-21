import { useEffect, useState } from 'react';
import AdminLayout from '../../components/AdminLayout.jsx';
import { EmptyPanel, LoadingPanel } from '../../project/components/ProjectUi.jsx';
import SupplyProjectPickerPage from './SupplyProjectPickerPage.jsx';
import SupplyProjectFormPage from './SupplyProjectFormPage.jsx';
import SupplyDetailPage from './SupplyDetailPage.jsx';
import { createSupplyProject, getSupplyProject, listSupplyProjects, updateSupplyProject, uploadSupplyLetters } from '../services/supplyService.js';
import { isDemoId, listDemoSupplyProjects, updateDemoSupplyProject } from '../services/demoSupplyService.js';
import { hasPermission } from '../../../../services/permissions.js';
import { divisionPrefix } from '../../utils/divisionRoute.js';
import { parseSupplyRoute } from '../utils/supplyRoute.js';
import { isPendingApproval } from '../../../../services/api.js';

function BackPanel({ icon = '🔒', title, children, href = `#/${divisionPrefix()}/supply` }) {
  return <EmptyPanel icon={icon} title={title} action={<a href={href} className="btn btn-secondary text-xs">← Kembali</a>}>{children}</EmptyPanel>;
}

/**
 * Menu Supply Divisi Admin. Tanpa panel samping: kontrak dipilih di halaman
 * awal, lalu bisa diganti dari pemilih di atas halaman detail.
 */
export default function SupplyWorkspacePage({ route, onNavigate, onBackToModules, onSignOut, Layout = AdminLayout }) {
  const selection = parseSupplyRoute(route) || { projectId: null, form: null };
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [extra, setExtra] = useState({ id: null, project: null, missing: false });
  const [flash, setFlash] = useState({ route: '', text: '' });

  const permissions = {
    createProject: hasPermission('project:create'),
    updateProject: hasPermission('project:update'),
  };

  useEffect(() => {
    let cancelled = false;
    // Kontrak asli dari API, ditambah kontrak contoh di belakangnya. Kalau API
    // gagal, kontrak contoh tetap tampil supaya halaman tetap bisa dicoba.
    Promise.allSettled([listSupplyProjects({ limit: 100 }), listDemoSupplyProjects()])
      .then(([apiResult, demoResult]) => {
        if (cancelled) return;
        if (apiResult.status === 'rejected') setLoadError(apiResult.reason?.message || 'Kontrak supply gagal dimuat.');
        setProjects([
          ...(apiResult.status === 'fulfilled' ? apiResult.value.data || [] : []),
          ...(demoResult.status === 'fulfilled' ? demoResult.value : []),
        ]);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const listed = projects.find((row) => row.id === selection.projectId);

  // Fallback untuk kontrak di luar 100 teratas atau tautan langsung.
  useEffect(() => {
    if (!selection.projectId || isDemoId(selection.projectId) || loading || listed || extra.id === selection.projectId) return;
    // Selama extra.id belum sama dengan projectId, halaman tampil "memuat".
    let cancelled = false;
    getSupplyProject(selection.projectId)
      .then((project) => { if (!cancelled) setExtra({ id: selection.projectId, project, missing: false }); })
      .catch(() => { if (!cancelled) setExtra({ id: selection.projectId, project: null, missing: true }); });
    return () => { cancelled = true; };
  }, [extra.id, listed, loading, selection.projectId]);

  const project = listed || (extra.id === selection.projectId ? extra.project : null);
  const flashFor = (target) => (flash.route === target ? flash.text : '');
  const goWithNotice = (target, text) => { setFlash({ route: target, text }); onNavigate(target); };

  const upsertProject = (saved) => {
    setProjects((current) => (current.some((row) => row.id === saved.id)
      ? current.map((row) => (row.id === saved.id ? { ...row, ...saved } : row))
      : [saved, ...current]));
    if (extra.id === saved.id) setExtra((current) => ({ ...current, project: saved }));
  };

  /**
   * Simpan kontrak lalu unggah surat yang dipilih. Kontraknya sudah tersimpan
   * walau unggah gagal — jangan disembunyikan, beri tahu file-nya yang gagal.
   */
  const saveWithLetters = async (save, letters, doneText, existingId) => {
    let saved;
    try {
      saved = await save();
    } catch (error) {
      // Admin mengubah kontrak = diajukan ke Lapangan. Surat tetap diunggah langsung
      // (lampiran, bukan perubahan data) supaya tidak hilang.
      if (isPendingApproval(error) && existingId && letters.length) await uploadSupplyLetters(existingId, letters).catch(() => {});
      throw error;
    }
    if (!letters.length) return { saved, text: doneText(saved) };
    try {
      const stored = await uploadSupplyLetters(saved.id, letters);
      return { saved: { ...saved, letters: stored }, text: `${doneText(saved)} ${letters.length} file surat diunggah.` };
    } catch (error) {
      return { saved, text: `${doneText(saved)} Tetapi unggah surat gagal: ${error.message} Coba lagi lewat “Ubah”.` };
    }
  };

  const renderContent = () => {
    if (selection.form === 'project-new') {
      if (!permissions.createProject) return <BackPanel title="Tidak bisa dibuka">Anda tidak memiliki izin membuat kontrak supply.</BackPanel>;
      return (
        <SupplyProjectFormPage
          key={route}
          onSubmitForm={(form, letters) => saveWithLetters(() => createSupplyProject(form), letters, (saved) => `Kontrak ${saved.projectCode} dibuat${saved.items?.length ? ` dengan ${saved.items.length} item material` : ''}.`)}
          onCancel={() => onNavigate(`${divisionPrefix()}/supply`)}
          onSaved={({ saved, text }) => { upsertProject(saved); goWithNotice(`${divisionPrefix()}/supply/${saved.id}`, text); }}
        />
      );
    }
    if (!selection.projectId) {
      return <SupplyProjectPickerPage projects={projects} loading={loading} error={loadError} canCreate={permissions.createProject} />;
    }
    if (!project) {
      if (loading || (!isDemoId(selection.projectId) && !(extra.id === selection.projectId && extra.missing))) return <LoadingPanel>Memuat kontrak supply...</LoadingPanel>;
      return <BackPanel icon="🔎" title="Kontrak tidak ditemukan">Kontrak ini mungkin tidak ada atau Anda tidak punya akses.</BackPanel>;
    }

    const detail = `${divisionPrefix()}/supply/${project.id}`;
    const isFinal = ['completed', 'cancelled'].includes(project.status);

    if (selection.form === 'project-edit') {
      if (!permissions.updateProject || isFinal) {
        return <BackPanel title="Tidak bisa diubah" href={`#/${detail}`}>{isFinal ? `Kontrak berstatus "${project.status}" tidak bisa diubah lagi.` : 'Anda tidak memiliki izin mengubah kontrak.'}</BackPanel>;
      }
      return (
        <SupplyProjectFormPage
          key={route}
          project={project}
          onSubmitForm={(form, letters) => (project.isDemo
            ? updateDemoSupplyProject(project.id, form).then((saved) => ({ saved, text: 'Data kontrak diperbarui.' }))
            : saveWithLetters(() => updateSupplyProject(project.id, form), letters, () => 'Data kontrak diperbarui.', project.id))}
          onLettersChanged={(letters) => upsertProject({ ...project, letters })}
          onCancel={() => onNavigate(detail)}
          onSaved={({ saved, text }) => { upsertProject(saved); goWithNotice(detail, text); }}
        />
      );
    }
    return (
      <SupplyDetailPage
        key={route}
        project={project}
        projects={projects}
        permissions={permissions}
        initialNotice={flashFor(route)}
        onNavigate={onNavigate}
        onProjectChanged={upsertProject}
      />
    );
  };

  return (
    <Layout active="supply" onNavigate={onNavigate} onBackToModules={onBackToModules} onSignOut={onSignOut}>
      {renderContent()}
    </Layout>
  );
}
