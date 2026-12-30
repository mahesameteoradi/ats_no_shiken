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

  const { admin, pengguna } = auth;

  try {
    const body = await req.json();
    const path = String(body?.path ?? '').trim();
    if (!path || !path.startsWith('soal/')) {
      return jsonResponse({ error: 'Path media tidak valid.' }, 400);
    }

    let allowed = false;
    if (pengguna.peran === 'admin') {
      allowed = true;
    } else if (pengguna.peran === 'guru' && path.startsWith(`soal/${pengguna.id}/`)) {
      allowed = true;
    } else if (pengguna.peran === 'siswa') {
      // Siswa hanya boleh mengakses media jika sedang mengerjakan ujian yang memuat soal terkait
      const { data: soalRows } = await admin
        .from('cbt_soal')
        .select('id')
        .or(`gambar_path.eq.${path},audio_path.eq.${path}`)
        .limit(5);

      const soalIds = (soalRows ?? []).map((s) => s.id);
      if (soalIds.length > 0) {
        const { data: pesertaAktif } = await admin
          .from('cbt_peserta')
          .select('id, ujian_id')
          .eq('siswa_id', pengguna.id)
          .eq('status', 'mengerjakan')
          .gt('batas_waktu', new Date().toISOString());

        const ujianIds = (pesertaAktif ?? []).map((p) => p.ujian_id);
        if (ujianIds.length > 0) {
          const { data: match } = await admin
            .from('cbt_ujian_soal')
            .select('id')
            .in('ujian_id', ujianIds)
            .in('soal_id', soalIds)
            .limit(1);
          if (match && match.length > 0) {
            allowed = true;
          }
        }
      }
    }

    if (!allowed) {
      return jsonResponse({ error: 'Akses media ditolak.' }, 403);
    }

    const { data, error } = await admin.storage.from('cbt-media').createSignedUrl(path, 300);
    if (error || !data) {
      return jsonResponse({ error: 'Gagal membuat tautan media.' }, 500);
    }

    return jsonResponse({ signedUrl: data.signedUrl });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
