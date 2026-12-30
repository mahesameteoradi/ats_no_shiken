import {
  corsHeaders,
  getAnonClient,
  internalEmail,
  isValidPin,
  jsonResponse,
  requireAuthUser,
} from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Metode tidak diizinkan' }, 405);
  }

  const auth = await requireAuthUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  try {
    const body = await req.json();
    const pinLama = body?.pin_lama;
    const pinBaru = body?.pin_baru;

    if (!isValidPin(pinLama) || !isValidPin(pinBaru)) {
      return jsonResponse({ error: 'PIN lama dan PIN baru harus 6 angka.' }, 400);
    }
    if (pinLama === pinBaru) {
      return jsonResponse({ error: 'PIN baru tidak boleh sama dengan PIN lama.' }, 400);
    }

    const anon = getAnonClient();
    const { error: verifyErr } = await anon.auth.signInWithPassword({
      email: internalEmail(auth.pengguna.login_id),
      password: pinLama,
    });
    if (verifyErr) {
      return jsonResponse({ error: 'PIN lama tidak sesuai.' }, 401);
    }

    const { error: updErr } = await auth.admin.auth.admin.updateUserById(auth.authUser.id, {
      password: pinBaru,
    });
    if (updErr) {
      return jsonResponse({ error: 'Gagal memperbarui PIN.' }, 500);
    }

    await auth.admin
      .from('pengguna')
      .update({ wajib_ganti_pin: false })
      .eq('id', auth.pengguna.id);

    await auth.admin.from('cbt_log').insert({
      pelaku_id: auth.pengguna.id,
      aksi: 'ganti_pin',
    });

    return jsonResponse({ ok: true });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
