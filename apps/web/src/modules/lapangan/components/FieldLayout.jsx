import DivisionLayout from '../../../components/DivisionLayout.jsx';
import { Notice } from '../../admin/project/components/ProjectUi.jsx';
import { hasPermission } from '../../../services/permissions.js';

// Menu utama Divisi Lapangan. Project memakai halaman yang sama dengan Admin (tombolnya
// disaring per permission); sisanya milik modul ini. Supply & Rental tidak lagi tampil
// di menu Lapangan (Des 2026) — kontraknya dikelola Admin; surat jalan supply tetap
// dicatat lewat Request Material.
const RAIL_ITEMS = [
  { key: 'project', label: 'Project', icon: '🏗️', route: 'lapangan/projects' },
  { key: 'material', label: 'Request Material', icon: '🧱', route: 'lapangan/material' },
  { key: 'alat', label: 'Request Alat', icon: '🚜', route: 'lapangan/alat' },
  { key: 'kas', label: 'Kas Lapangan', icon: '💵', route: 'lapangan/kas' },
  { key: 'upah', label: 'Upah Pekerja', icon: '👷', route: 'lapangan/upah' },
  // Perubahan data project yang diajukan Admin — disetujui/ditolak Lapangan
  { key: 'approval', label: 'Approval Center', icon: '✅', route: 'lapangan/approval' },
];

const BRAND = { title: 'Divisi Lapangan', subtitle: 'Field Workspace' };

export default function FieldLayout({ active = 'project', children, ...props }) {
  return (
    <DivisionLayout items={RAIL_ITEMS} brand={BRAND} storageKey="lapangan-sidebar-collapsed" active={active} {...props}>
      {/* super_admin hanya memantau: tanpa ini tombol tambah yang hilang terlihat seperti bug. */}
      {!hasPermission('progress:create') && <Notice tone="warning">Akun ini hanya bisa melihat data Lapangan. Untuk menambah atau mengubah data, masuk dengan akun role Lapangan.</Notice>}
      {children}
    </DivisionLayout>
  );
}
