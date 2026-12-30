import {
  corsHeaders,
  getAdminClient,
  getAnonClient,
  internalEmail,
  isValidLoginId,
  isValidPin,
  jsonResponse,
} from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Metode tidak diizinkan' }, 405);
  }

  try {
    const body = await req.json();
    const rawId = body?.login_id;
    const pin = body?.pin;

    if (!isValidLoginId(rawId) || !isValidPin(pin)) {
      return jsonResponse({ error: 'ID atau PIN harus valid (PIN 6 angka).' }, 400);
    }

    const loginId = rawId.trim().toLowerCase();
    const admin = getAdminClient();

    const { data: pengguna, error: pErr } = await admin
      .from('pengguna')
      .select('id, auth_user_id, login_id, nama, peran, kelas_id, aktif, wajib_ganti_pin, gagal_login, terkunci_hingga, foto_path')
      .eq('login_id', loginId)
      .single();

    if (pErr || !pengguna) {
      return jsonResponse({ error: 'ID atau PIN salah.' }, 401);
    }

    if (!pengguna.aktif) {
      return jsonResponse({ error: 'Akun dinonaktifkan oleh admin.' }, 403);
    }

    if (pengguna.terkunci_hingga && new Date(pengguna.terkunci_hingga) > new Date()) {
      const sisaMenit = Math.ceil((new Date(pengguna.terkunci_hingga).getTime() - Date.now()) / 60000);
      return jsonResponse(
        { error: `Akun terkunci sementara. Coba lagi dalam ${sisaMenit} menit.` },
        423,
      );
    }

    const anon = getAnonClient();
    const { data: signInData, error: signInErr } = await anon.auth.signInWithPassword({
      email: internalEmail(loginId),
      password: pin,
    });

    if (signInErr || !signInData.session) {
      const gagalBaru = (pengguna.gagal_login ?? 0) + 1;
      if (gagalBaru >= 5) {
        const kunciHingga = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await admin
          .from('pengguna')
          .update({ gagal_login: 0, terkunci_hingga: kunciHingga })
          .eq('id', pengguna.id);

        await admin.from('cbt_log').insert({
          pelaku_id: pengguna.id,
          aksi: 'login_gagal_terkunci',
          penyebab: '5 kali salah PIN',
        });

        return jsonResponse(
          { error: 'Terlalu banyak percobaan gagal. Akun terkunci 15 menit.' },
          423,
        );
      }

      await admin
        .from('pengguna')
        .update({ gagal_login: gagalBaru, terkunci_hingga: null })
        .eq('id', pengguna.id);

      await admin.from('cbt_log').insert({
        pelaku_id: pengguna.id,
        aksi: 'login_gagal',
        penyebab: `Percobaan ke-${gagalBaru}`,
      });

      return jsonResponse(
        { error: `ID atau PIN salah. Sisa percobaan: ${5 - gagalBaru}.` },
        401,
      );
    }

    const sesiBerakhir = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    await admin
      .from('pengguna')
      .update({
        gagal_login: 0,
        terkunci_hingga: null,
        sesi_berakhir_pada: sesiBerakhir,
      })
      .eq('id', pengguna.id);

    await admin.from('cbt_log').insert({
      pelaku_id: pengguna.id,
      aksi: 'login_berhasil',
    });

    let fotoUrl: string | null = null;
    if (pengguna.foto_path) {
      const { data: signed } = await admin.storage.from('cbt-media').createSignedUrl(pengguna.foto_path, 21600);
      fotoUrl = signed?.signedUrl ?? null;
    }

    return jsonResponse({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
      expires_at: signInData.session.expires_at,
      pengguna: {
        id: pengguna.id,
        login_id: pengguna.login_id,
        nama: pengguna.nama,
        peran: pengguna.peran,
        kelas_id: pengguna.kelas_id,
        wajib_ganti_pin: pengguna.wajib_ganti_pin,
        sesi_berakhir_pada: sesiBerakhir,
        foto_url: fotoUrl,
      },
    });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
