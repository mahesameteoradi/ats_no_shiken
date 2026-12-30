export interface PenggunaSession {
  id: string;
  login_id: string;
  nama: string;
  peran: 'siswa' | 'guru' | 'admin';
  kelas_id: string | null;
  wajib_ganti_pin: boolean;
  sesi_berakhir_pada: string | null;
  foto_url?: string | null;
}

export interface StoredSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  pengguna: PenggunaSession;
}

const SESSION_KEY = 'ats_cbt_session';

export function getSupabaseConfig() {
  const url = document.body.dataset.supabaseUrl ?? '';
  const anonKey = document.body.dataset.supabaseAnon ?? '';
  return { url, anonKey };
}

export function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function saveSession(session: StoredSession): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.clear();
}

export function readCache<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(`ats_cache_${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeCache(key: string, data: unknown): void {
  try {
    sessionStorage.setItem(`ats_cache_${key}`, JSON.stringify(data));
  } catch {
    // Abaikan jika kuota penuh
  }
}

export async function callFunction<T = Record<string, unknown>>(
  name: string,
  payload: Record<string, unknown> = {},
  requireAuth = true,
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    return {
      ok: false,
      status: 500,
      data: { error: 'Konfigurasi Supabase belum diisi (.env).' } as T & { error?: string },
    };
  }

  const session = loadSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: anonKey,
  };

  if (requireAuth) {
    if (!session?.access_token) {
      return {
        ok: false,
        status: 401,
        data: { error: 'Belum login.' } as T & { error?: string },
      };
    }
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const res = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}
