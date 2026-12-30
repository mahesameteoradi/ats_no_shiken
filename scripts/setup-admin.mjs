import { randomInt } from 'node:crypto';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const cleanEnv = (v) => v?.trim().replace(/^["']|["']$/g, '');
const supabaseUrl = cleanEnv(process.env.SUPABASE_URL)?.replace(/\/$/, '');
const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);

if (!supabaseUrl || !serviceKey) {
  console.error('Error: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi di .env');
  process.exit(1);
}

try {
  const parsed = new URL(supabaseUrl);
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('Protokol harus https://');
  }
} catch {
  console.error(`Error: Format SUPABASE_URL tidak valid (${supabaseUrl}). Pastikan diawali https://`);
  process.exit(1);
}

const headers = {
  'Content-Type': 'application/json',
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
};

async function main() {
  // 1. Cek apakah admin sudah ada
  const checkRes = await fetch(
    `${supabaseUrl}/rest/v1/pengguna?peran=eq.admin&select=id,login_id&limit=1`,
    { headers },
  );

  if (!checkRes.ok) {
    const errText = await checkRes.text();
    console.error('Gagal memeriksa tabel pengguna. Pastikan migrasi 0001_fondasi.sql sudah dijalankan.', errText);
    process.exit(1);
  }

  const existing = await checkRes.json();
  if (Array.isArray(existing) && existing.length > 0) {
    console.log(`Admin pertama sudah ada (login_id: ${existing[0].login_id}). Skrip setup tidak membuat duplikat.`);
    process.exit(0);
  }

  // 2. Buat PIN acak 6 angka
  const loginId = process.argv[2]?.trim().toLowerCase() || 'admin';
  const nama = process.argv[3]?.trim() || 'Administrator ATS';
  const pin = String(randomInt(0, 1000000)).padStart(6, '0');

  // 3. Buat user di Supabase Auth
  const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: `${loginId}@ats.internal`,
      password: pin,
      email_confirm: true,
    }),
  });

  const authData = await authRes.json();
  if (!authRes.ok || !authData.id) {
    console.error('Gagal membuat user Auth:', authData?.msg || authData?.message || authData);
    process.exit(1);
  }

  // 4. Masukkan ke tabel pengguna dengan wajib_ganti_pin = true
  const insRes = await fetch(`${supabaseUrl}/rest/v1/pengguna`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      auth_user_id: authData.id,
      login_id: loginId,
      nama,
      peran: 'admin',
      wajib_ganti_pin: true,
    }),
  });

  if (!insRes.ok) {
    const errText = await insRes.text();
    // Rollback auth user jika gagal insert pengguna
    await fetch(`${supabaseUrl}/auth/v1/admin/users/${authData.id}`, {
      method: 'DELETE',
      headers,
    });
    console.error('Gagal menyimpan profil admin:', errText);
    process.exit(1);
  }

  console.log('==============================================');
  console.log('Admin pertama berhasil dibuat!');
  console.log(`Login ID : ${loginId}`);
  console.log(`PIN Awal : ${pin}`);
  console.log('CATAT PIN INI SEKARANG (hanya tampil sekali).');
  console.log('Anda WAJIB mengganti PIN saat login pertama.');
  console.log('==============================================');
}

main().catch((err) => {
  const cause = err?.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
  console.error(`Terjadi kesalahan: ${err?.message || err}${cause}`);
  process.exit(1);
});
