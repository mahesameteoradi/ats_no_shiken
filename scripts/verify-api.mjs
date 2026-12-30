// Skrip verifikasi keamanan RLS & API langsung ke Supabase PostgREST
// Jalankan: node --env-file-if-exists=.env scripts/verify-api.mjs

const cleanEnv = (v) => v?.trim().replace(/^["']|["']$/g, '');
const url = cleanEnv(process.env.PUBLIC_SUPABASE_URL)?.replace(/\/$/, '');
const anonKey = cleanEnv(process.env.PUBLIC_SUPABASE_ANON_KEY);

if (!url || !anonKey) {
  console.error('PUBLIC_SUPABASE_URL dan PUBLIC_SUPABASE_ANON_KEY wajib diisi di .env');
  process.exit(1);
}

async function checkAnonBlocked(table) {
  const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
  });
  const data = await res.json().catch(() => null);
  const blocked = !res.ok || (Array.isArray(data) && data.length === 0);
  console.log(`[Anon] SELECT ${table}: ${blocked ? 'AMAN (kosong/ditolak)' : 'PERINGATAN (ada data terbaca!)'}`);
  return blocked;
}

async function main() {
  console.log('=== Verifikasi Keamanan RLS (Anon / Publik) ===');
  const tables = ['pengguna', 'kelas', 'cbt_soal', 'cbt_ujian', 'cbt_ujian_soal', 'cbt_peserta', 'cbt_jawaban', 'cbt_log'];
  let allOk = true;
  for (const t of tables) {
    const ok = await checkAnonBlocked(t);
    if (!ok) allOk = false;
  }

  // Jika SISWA_LOGIN_ID & SISWA_PIN disediakan di env, uji login + akses langsung ke kunci soal
  const siswaId = cleanEnv(process.env.TEST_SISWA_ID);
  const siswaPin = cleanEnv(process.env.TEST_SISWA_PIN);
  if (siswaId && siswaPin) {
    console.log('\n=== Verifikasi RLS sebagai Siswa ===');
    const loginRes = await fetch(`${url}/functions/v1/auth-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ login_id: siswaId, pin: siswaPin }),
    });
    const loginData = await loginRes.json();
    if (!loginRes.ok || !loginData.access_token) {
      console.error('Gagal login siswa uji:', loginData?.error);
      process.exit(1);
    }

    const token = loginData.access_token;
    for (const secretTable of ['cbt_soal', 'cbt_ujian', 'cbt_ujian_soal']) {
      const r = await fetch(`${url}/rest/v1/${secretTable}?select=*&limit=1`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      });
      const d = await r.json().catch(() => null);
      const ok = !r.ok || (Array.isArray(d) && d.length === 0);
      console.log(`[Siswa] SELECT ${secretTable}: ${ok ? 'AMAN (ditolak/kosong)' : 'GAGAL (data bocor!)'}`);
      if (!ok) allOk = false;
    }
  } else {
    console.log('\nInfo: Set TEST_SISWA_ID dan TEST_SISWA_PIN di .env untuk menguji RLS dengan token siswa.');
  }

  process.exit(allOk ? 0 : 1);
}

main().catch((e) => {
  console.error('Error:', e?.message || e);
  process.exit(1);
});
