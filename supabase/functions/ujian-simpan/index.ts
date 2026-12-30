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
    const soalId = body?.soal_id;
    const incrementAudio = Boolean(body?.increment_audio);

    if (!ujianId || !soalId) {
      return jsonResponse({ error: 'ujian_id dan soal_id wajib diisi.' }, 400);
    }

    const { data: peserta, error: pErr } = await admin
      .from('cbt_peserta')
      .select('id, status, batas_waktu, cbt_ujian(batas_putar_audio)')
      .eq('ujian_id', ujianId)
      .eq('siswa_id', pengguna.id)
      .single();

    if (pErr || !peserta) {
      return jsonResponse({ error: 'Peserta tidak ditemukan.' }, 404);
    }
    if (peserta.status !== 'mengerjakan') {
      return jsonResponse({ error: 'Ujian tidak dalam status mengerjakan.', code: peserta.status.toUpperCase() }, 409);
    }

    // Tolak jawaban melewati batas waktu server (toleransi jaringan 5 detik)
    if (peserta.batas_waktu && Date.now() > new Date(peserta.batas_waktu).getTime() + 5000) {
      await admin.rpc('fn_tutup_ujian_kadaluarsa', { p_ujian_id: ujianId });
      return jsonResponse({ error: 'Waktu ujian telah habis.', code: 'TIME_UP' }, 409);
    }

    const { data: existing } = await admin
      .from('cbt_jawaban')
      .select('id, opsi_id, ragu_ragu, jumlah_putar_audio')
      .eq('peserta_id', peserta.id)
      .eq('soal_id', soalId)
      .maybeSingle();

    const batasAudio = Number((peserta.cbt_ujian as unknown as { batas_putar_audio: number })?.batas_putar_audio ?? 2);
    let audioCount = existing?.jumlah_putar_audio ?? 0;

    if (incrementAudio) {
      if (batasAudio > 0 && audioCount >= batasAudio) {
        return jsonResponse({ error: 'Batas putar audio untuk soal ini telah habis.', jumlah_putar_audio: audioCount }, 400);
      }
      audioCount += 1;
    }

    const opsiId = body?.opsi_id !== undefined ? (body.opsi_id || null) : (existing?.opsi_id ?? null);
    const raguRagu = body?.ragu_ragu !== undefined ? Boolean(body.ragu_ragu) : (existing?.ragu_ragu ?? false);

    const { error: upErr } = await admin
      .from('cbt_jawaban')
      .upsert(
        {
          peserta_id: peserta.id,
          soal_id: soalId,
          opsi_id: opsiId,
          ragu_ragu: raguRagu,
          jumlah_putar_audio: audioCount,
          diperbarui_pada: new Date().toISOString(),
        },
        { onConflict: 'peserta_id,soal_id' },
      );

    if (upErr) return jsonResponse({ error: upErr.message }, 400);

    return jsonResponse({
      ok: true,
      jumlah_putar_audio: audioCount,
      server_now: new Date().toISOString(),
    });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
