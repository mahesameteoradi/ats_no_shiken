import { corsHeaders, jsonResponse, requireAuthUser } from '../_shared/supabase.ts';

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
  if (auth.pengguna.peran !== 'siswa') {
    return jsonResponse({ error: 'Hanya siswa yang diizinkan.' }, 403);
  }

  const { admin, pengguna } = auth;

  try {
    const body = await req.json();
    const ujianId = body?.ujian_id;
    const cara = body?.cara_berakhir === 'waktu_habis' ? 'waktu_habis' : 'selesai';

    if (!ujianId) {
      return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);
    }

    const { data: peserta } = await admin
      .from('cbt_peserta')
      .select('id, status')
      .eq('ujian_id', ujianId)
      .eq('siswa_id', pengguna.id)
      .single();

    if (!peserta) {
      return jsonResponse({ error: 'Peserta tidak ditemukan.' }, 404);
    }
    if (peserta.status === 'selesai') {
      return jsonResponse({ ok: true, already_done: true });
    }
    if (peserta.status === 'terkunci') {
      return jsonResponse({ error: 'Ujian sedang terkunci.' }, 423);
    }

    await admin
      .from('cbt_peserta')
      .update({
        status: 'selesai',
        cara_berakhir: cara,
        selesai_pada: new Date().toISOString(),
      })
      .eq('id', peserta.id);

    await admin.rpc('fn_hitung_nilai_peserta', { p_peserta_id: peserta.id });

    return jsonResponse({ ok: true });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
