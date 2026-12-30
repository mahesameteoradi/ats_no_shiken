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
    const penyebab = String(body?.penyebab ?? 'keluar').slice(0, 64);

    if (!ujianId) {
      return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);
    }

    const { data: peserta } = await admin
      .from('cbt_peserta')
      .select('id, status, batas_waktu, cbt_ujian(aturan_keluar_aktif)')
      .eq('ujian_id', ujianId)
      .eq('siswa_id', pengguna.id)
      .single();

    if (!peserta) {
      return jsonResponse({ error: 'Peserta tidak ditemukan.' }, 404);
    }
    if (peserta.status !== 'mengerjakan') {
      return jsonResponse({ ok: true, locked: peserta.status === 'terkunci' });
    }

    const aturanAktif = Boolean(
      (peserta.cbt_ujian as unknown as { aturan_keluar_aktif: boolean })?.aturan_keluar_aktif ?? true,
    );

    if (!aturanAktif) {
      await admin.from('cbt_log').insert({
        pelaku_id: pengguna.id,
        target_peserta_id: peserta.id,
        ujian_id: ujianId,
        aksi: 'keluar_tercatat_aturan_mati',
        penyebab,
      });
      return jsonResponse({ ok: true, locked: false });
    }

    const sisaDetik = peserta.batas_waktu
      ? Math.max(0, Math.floor((new Date(peserta.batas_waktu).getTime() - Date.now()) / 1000))
      : 0;

    await admin
      .from('cbt_peserta')
      .update({
        status: 'terkunci',
        cara_berakhir: 'keluar',
        sisa_detik_terkunci: sisaDetik,
        selesai_pada: new Date().toISOString(),
      })
      .eq('id', peserta.id);

    await admin.rpc('fn_hitung_nilai_peserta', { p_peserta_id: peserta.id });

    await admin.from('cbt_log').insert({
      pelaku_id: pengguna.id,
      target_peserta_id: peserta.id,
      ujian_id: ujianId,
      aksi: 'kunci_keluar',
      penyebab,
      detail: { sisa_detik_terkunci: sisaDetik },
    });

    return jsonResponse({ ok: true, locked: true });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
