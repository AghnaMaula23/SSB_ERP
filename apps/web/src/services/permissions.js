function readUser() {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch {
    return {};
  }
}

/**
 * Tanpa bypass role: sejak 15 Okt 2026 super_admin hanya memantau (`*:read`
 * plus manajemen akun), dan permission di /api/auth/me sudah mencerminkan hak
 * aksesnya yang sebenarnya (backlog-fe E3).
 */
export function hasPermission(permission) {
  const user = readUser();
  return user.permissions?.includes(permission) || false;
}

/**
 * Boleh memulai aksi tulis di dalam project: langsung (permission aslinya) ATAU
 * lewat pengajuan ke Divisi Lapangan (`project-change:request`, Admin). Hanya untuk
 * aksi yang terdaftar di Approval Center Lapangan (lihat API project-change.registry).
 */
export function canChange(permission) {
  return hasPermission(permission) || hasPermission('project-change:request');
}

/** Aksi tulis ini akan menjadi pengajuan (bukan langsung tersimpan). */
export function changeNeedsApproval() {
  return hasPermission('project-change:request');
}
