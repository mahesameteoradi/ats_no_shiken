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

const ICONS: Record<string, string> = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
};

export function renderAvatar(box: HTMLElement | null, pengguna: PenggunaSession): void {
  if (!box) return;
  box.innerHTML = '';
  if (pengguna.foto_url) {
    const img = document.createElement('img');
    img.src = pengguna.foto_url;
    img.alt = `Foto ${pengguna.nama}`;
    img.className = 'avatar-circle';
    img.style.border = 'none';
    box.replaceWith(img);
    img.id = box.id;
  } else {
    box.textContent = (pengguna.nama?.trim().charAt(0) || '?').toUpperCase();
  }
}

export function setupHeaderNav(pengguna: PenggunaSession | null): void {
  const pill = document.getElementById('nav-user-pill');
  const label = document.getElementById('nav-user-label');
  const avatarBox = document.getElementById('nav-avatar-box');
  const toggleBtn = document.getElementById('menu-toggle-btn');
  const closeBtn = document.getElementById('drawer-close-btn');
  const drawer = document.getElementById('nav-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const drawerLinks = document.getElementById('drawer-links');

  if (!pengguna) return;

  if (label) {
    label.textContent = `${pengguna.nama} (${pengguna.peran})`;
  }
  if (pill) {
    pill.classList.remove('hidden');
  }
  renderAvatar(avatarBox, pengguna);

  if (toggleBtn && drawer && backdrop && drawerLinks && !drawerLinks.dataset.init) {
    drawerLinks.dataset.init = '1';
    toggleBtn.classList.remove('hidden');

    const openDrawer = () => {
      drawer.classList.add('is-open');
      backdrop.classList.remove('hidden');
      toggleBtn.setAttribute('aria-expanded', 'true');
    };
    const closeDrawer = () => {
      drawer.classList.remove('is-open');
      backdrop.classList.add('hidden');
      toggleBtn.setAttribute('aria-expanded', 'false');
    };

    toggleBtn.addEventListener('click', openDrawer);
    closeBtn?.addEventListener('click', closeDrawer);
    backdrop.addEventListener('click', closeDrawer);

    const currentPath = window.location.pathname;
    const roleLinks: Array<{ href: string; text: string; icon: string }> =
      pengguna.peran === 'admin'
        ? [
            { href: '/admin', text: 'Panel Admin', icon: 'home' },
            { href: '/admin/akun', text: 'Kelola Akun', icon: 'users' },
            { href: '/admin/kelas', text: 'Kelola Kelas', icon: 'layers' },
            { href: '/admin/ujian', text: 'Aturan Ujian', icon: 'shield' },
            { href: '/admin/rekap', text: 'Rekap Nilai', icon: 'chart' },
            { href: '/admin/log', text: 'Log Aktivitas', icon: 'list' },
          ]
        : pengguna.peran === 'guru'
          ? [
              { href: '/guru', text: 'Beranda Guru', icon: 'home' },
              { href: '/guru/soal', text: 'Bank Soal', icon: 'book' },
              { href: '/guru/ujian', text: 'Pembuatan Ujian', icon: 'file' },
              { href: '/guru/pantauan', text: 'Pantauan Ujian', icon: 'eye' },
              { href: '/guru/rekap', text: 'Rekap Nilai', icon: 'chart' },
            ]
          : [{ href: '/siswa', text: 'Ujian Saya', icon: 'file' }];

    const commonLinks: Array<{ href: string; text: string; icon: string }> = [
      { href: '/profil', text: 'Profil Saya', icon: 'user' },
      { href: '/ganti-pin', text: 'Ganti PIN', icon: 'key' },
    ];

    for (const item of [...roleLinks, ...commonLinks]) {
      const a = document.createElement('a');
      a.href = item.href;
      a.className = currentPath === item.href ? 'drawer-link is-active' : 'drawer-link';
      a.innerHTML = `${ICONS[item.icon] ?? ''}`;
      const sp = document.createElement('span');
      sp.textContent = item.text;
      a.appendChild(sp);
      drawerLinks.appendChild(a);
    }

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'drawer-link';
    logoutBtn.style.marginTop = 'auto';
    logoutBtn.style.color = 'var(--accent-shuiro)';
    logoutBtn.innerHTML = `${ICONS.logout}`;
    const spOut = document.createElement('span');
    spOut.textContent = 'Keluar';
    logoutBtn.appendChild(spOut);
    logoutBtn.addEventListener('click', () => {
      clearSession();
      window.location.href = '/login';
    });
    drawerLinks.appendChild(logoutBtn);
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

  const lastSync = Number(sessionStorage.getItem('ats_last_sesi_sync') ?? '0');
  const needsRefresh = Boolean(session.expires_at && session.expires_at * 1000 - Date.now() < 5 * 60 * 1000);

  if (needsRefresh || Date.now() - lastSync > 60000) {
    sessionStorage.setItem('ats_last_sesi_sync', String(Date.now()));
    (async () => {
      if (needsRefresh) {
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
        const avatarBox = document.getElementById('nav-avatar-box');
        if (avatarBox && check.data.pengguna.foto_url) {
          renderAvatar(avatarBox, check.data.pengguna);
        }
      }
      if (check.data.pengguna.wajib_ganti_pin && !allowMustChangePin) {
        window.location.href = '/ganti-pin';
      }
    })();
  }

  return p;
}
