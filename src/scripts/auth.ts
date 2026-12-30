import {
  callFunction,
  clearSession,
  loadSession,
  saveSession,
  type PenggunaSession,
} from './api';

export function homePathForRole(peran: PenggunaSession['peran']): string {
  if (peran === 'admin') return '/admin';
  if (peran === 'guru') return '/guru';
  return '/siswa';
}

export function setupHeaderNav(pengguna: PenggunaSession | null): void {
  const nav = document.getElementById('main-nav');
  const label = document.getElementById('nav-user-label');
  const pinLink = document.getElementById('nav-pin-link');
  const logoutBtn = document.getElementById('nav-logout-btn');

  if (!pengguna) return;

  if (nav && !nav.dataset.roleLinksAdded) {
    nav.dataset.roleLinksAdded = '1';
    const currentPath = window.location.pathname;
    const roleLinks: Array<{ href: string; text: string }> =
      pengguna.peran === 'admin'
        ? [
            { href: '/admin', text: 'Panel' },
            { href: '/admin/akun', text: 'Akun' },
            { href: '/admin/kelas', text: 'Kelas' },
            { href: '/admin/ujian', text: 'Aturan Ujian' },
            { href: '/admin/rekap', text: 'Rekap' },
            { href: '/admin/log', text: 'Log' },
          ]
        : pengguna.peran === 'guru'
          ? [
              { href: '/guru', text: 'Beranda' },
              { href: '/guru/soal', text: 'Bank Soal' },
              { href: '/guru/ujian', text: 'Ujian' },
              { href: '/guru/pantauan', text: 'Pantauan' },
              { href: '/guru/rekap', text: 'Rekap' },
            ]
          : [{ href: '/siswa', text: 'Ujian Saya' }];

    for (const item of roleLinks) {
      const a = document.createElement('a');
      a.href = item.href;
      a.textContent = item.text;
      a.className = currentPath === item.href ? 'nav-link is-active' : 'nav-link';
      nav.insertBefore(a, label);
    }
  }

  if (label) {
    label.textContent = `${pengguna.nama} (${pengguna.peran})`;
  }
  if (pinLink) {
    pinLink.classList.remove('hidden');
  }
  if (logoutBtn) {
    logoutBtn.classList.remove('hidden');
    logoutBtn.addEventListener('click', () => {
      clearSession();
      window.location.href = '/login';
    });
  }
}

export async function requirePageAuth(
  allowedRoles?: PenggunaSession['peran'][],
  allowMustChangePin = false,
): Promise<PenggunaSession | null> {
  const session = loadSession();
  if (!session) {
    window.location.href = '/login';
    return null;
  }

  // Cek cepat lokal agar render halaman langsung berjalan tanpa menunggu round-trip berurutan
  const p = session.pengguna;
  if (p.wajib_ganti_pin && !allowMustChangePin) {
    window.location.href = '/ganti-pin';
    return null;
  }
  if (allowedRoles && !allowedRoles.includes(p.peran)) {
    window.location.href = homePathForRole(p.peran);
    return null;
  }
  setupHeaderNav(p);

  // Verifikasi sesi & refresh token di latar belakang
  (async () => {
    if (session.expires_at && session.expires_at * 1000 - Date.now() < 5 * 60 * 1000) {
      const ref = await callFunction<{
        access_token: string;
        refresh_token: string;
        expires_at: number;
      }>('auth-sesi', { action: 'refresh', refresh_token: session.refresh_token }, false);

      if (ref.ok && ref.data.access_token) {
        saveSession({
          ...session,
          access_token: ref.data.access_token,
          refresh_token: ref.data.refresh_token,
          expires_at: ref.data.expires_at,
        });
      }
    }

    const check = await callFunction<{ pengguna: PenggunaSession }>('auth-sesi', {}, true);
    if (!check.ok || !check.data.pengguna) {
      if (check.status === 401 || check.status === 403) {
        clearSession();
        window.location.href = '/login';
      }
      return;
    }

    const latest = loadSession();
    if (latest) {
      saveSession({ ...latest, pengguna: check.data.pengguna });
    }
    if (check.data.pengguna.wajib_ganti_pin && !allowMustChangePin) {
      window.location.href = '/ganti-pin';
    }
  })();

  return p;
}
