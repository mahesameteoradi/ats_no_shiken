import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getAnonClient() {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function internalEmail(loginId: string): string {
  return `${loginId.trim().toLowerCase()}@ats.internal`;
}

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{6}$/.test(pin);
}

export function isValidLoginId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9._-]{3,32}$/.test(id.trim());
}

export function generateRandomPin(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, '0');
}

export async function requireAuthUser(req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { error: 'Token tidak ditemukan', status: 401 as const };
  }

  const admin = getAdminClient();
  const { data: userRes, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userRes.user) {
    return { error: 'Sesi tidak valid', status: 401 as const };
  }

  const { data: pengguna, error: pErr } = await admin
    .from('pengguna')
    .select('id, auth_user_id, login_id, nama, peran, kelas_id, aktif, wajib_ganti_pin, sesi_berakhir_pada, foto_path')
    .eq('auth_user_id', userRes.user.id)
    .single();

  if (pErr || !pengguna || !pengguna.aktif) {
    return { error: 'Akun tidak aktif atau tidak ditemukan', status: 403 as const };
  }

  // Cek batas sesi 6 jam; jangan akhiri sesi jika siswa sedang mengerjakan ujian aktif
  if (pengguna.sesi_berakhir_pada && new Date(pengguna.sesi_berakhir_pada) < new Date()) {
    let sedangUjian = false;
    if (pengguna.peran === 'siswa') {
      const { data: pesertaAktif, error: cekErr } = await admin
        .from('cbt_peserta')
        .select('id')
        .eq('siswa_id', pengguna.id)
        .eq('status', 'mengerjakan')
        .gt('batas_waktu', new Date().toISOString())
        .limit(1);
      if (!cekErr && pesertaAktif && pesertaAktif.length > 0) {
        sedangUjian = true;
      }
    }

    if (!sedangUjian) {
      return { error: 'Sesi berakhir (batas 6 jam). Silakan login kembali.', status: 401 as const };
    }

    const perpanjang = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await admin.from('pengguna').update({ sesi_berakhir_pada: perpanjang }).eq('id', pengguna.id);
    pengguna.sesi_berakhir_pada = perpanjang;
  }

  let fotoUrl: string | null = null;
  if (pengguna.foto_path) {
    const { data: signed } = await admin.storage.from('cbt-media').createSignedUrl(pengguna.foto_path, 21600);
    fotoUrl = signed?.signedUrl ?? null;
  }

  return { admin, authUser: userRes.user, pengguna: { ...pengguna, foto_url: fotoUrl } };
}

export async function signFotoUrlMap(
  admin: ReturnType<typeof getAdminClient>,
  paths: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => Boolean(p))));
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const { data } = await admin.storage.from('cbt-media').createSignedUrls(unique, 3600);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
  }
  return map;
}
