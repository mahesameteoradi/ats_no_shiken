import { corsHeaders, jsonResponse, requireAuthUser } from '../_shared/supabase.ts';

const JFT_BAGIAN = ['huruf_kosakata', 'percakapan_ungkapan', 'menyimak', 'membaca'];
const JLPT_BAGIAN = ['pengetahuan_bahasa', 'membaca', 'menyimak'];
const JLPT_LEVEL = ['N5', 'N4', 'N3', 'N2', 'N1'];
const ALLOWED_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'mp3', 'm4a', 'ogg', 'wav']);

interface OpsiItem {
  id: string;
  teks: string;
}

function validateSoalPayload(body: Record<string, unknown>) {
  const jenis = body.jenis;
  const level = jenis === 'JLPT' ? body.level : null;
  const bagian = body.bagian;
  const teksSoal = String(body.teks_soal ?? '').trim();
  const kunciOpsiId = String(body.kunci_opsi_id ?? '').trim();
  const pembahasan = body.pembahasan ? String(body.pembahasan).trim() : null;
  const gambarPath = body.gambar_path ? String(body.gambar_path).trim() : null;
  const audioPath = body.audio_path ? String(body.audio_path).trim() : null;
  const isContoh = Boolean(body.is_contoh);

  if (jenis !== 'JFT' && jenis !== 'JLPT') {
    return { error: 'Jenis soal harus JFT atau JLPT.' };
  }
  if (jenis === 'JFT') {
    if (!JFT_BAGIAN.includes(String(bagian))) {
      return { error: 'Bagian JFT tidak valid.' };
    }
  } else {
    if (!JLPT_LEVEL.includes(String(level))) {
      return { error: 'Level JLPT harus N5 sampai N1.' };
    }
    if (!JLPT_BAGIAN.includes(String(bagian))) {
      return { error: 'Bagian JLPT tidak valid.' };
    }
  }

  if (!teksSoal) {
    return { error: 'Teks soal wajib diisi.' };
  }

  const rawOpsi = Array.isArray(body.opsi) ? body.opsi : [];
  const opsi: OpsiItem[] = rawOpsi
    .map((o: Record<string, unknown>, idx: number) => ({
      id: String(o?.id ?? String.fromCharCode(65 + idx)).trim(),
      teks: String(o?.teks ?? '').trim(),
    }))
    .filter((o) => o.teks.length > 0);

  if (opsi.length < 2 || opsi.length > 4) {
    return { error: 'Pilihan jawaban harus 2 sampai 4 opsi yang terisi.' };
  }
  if (!opsi.some((o) => o.id === kunciOpsiId)) {
    return { error: 'Kunci jawaban harus sesuai salah satu opsi.' };
  }

  return {
    data: {
      jenis,
      level,
      bagian,
      teks_soal: teksSoal,
      opsi,
      kunci_opsi_id: kunciOpsiId,
      pembahasan,
      gambar_path: gambarPath,
      audio_path: audioPath,
      is_contoh: isContoh,
    },
  };
}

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
  if (auth.pengguna.peran !== 'guru' && auth.pengguna.peran !== 'admin') {
    return jsonResponse({ error: 'Hanya guru atau admin yang diizinkan.' }, 403);
  }

  const { admin, pengguna } = auth;

  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'list') {
      const jenis = body?.jenis === 'JLPT' ? 'JLPT' : 'JFT';
      let query = admin
        .from('cbt_soal')
        .select('id, jenis, level, bagian, teks_soal, gambar_path, audio_path, opsi, kunci_opsi_id, pembahasan, is_contoh, dibuat_pada')
        .eq('jenis', jenis)
        .eq('aktif', true)
        .order('dibuat_pada', { ascending: false });

      if (pengguna.peran === 'guru') {
        query = query.eq('pembuat_id', pengguna.id);
      }
      if (jenis === 'JLPT' && body?.level && JLPT_LEVEL.includes(body.level)) {
        query = query.eq('level', body.level);
      }
      if (body?.bagian) {
        query = query.eq('bagian', body.bagian);
      }

      const { data: rows, error } = await query;
      if (error) return jsonResponse({ error: error.message }, 400);

      // Buat signed URL sementara untuk pratinjau media milik guru
      const pathsToSign = new Set<string>();
      for (const r of rows ?? []) {
        if (r.gambar_path) pathsToSign.add(r.gambar_path);
        if (r.audio_path) pathsToSign.add(r.audio_path);
      }

      const urlMap = new Map<string, string>();
      if (pathsToSign.size > 0) {
        const { data: signedList } = await admin.storage
          .from('cbt-media')
          .createSignedUrls(Array.from(pathsToSign), 600);
        for (const item of signedList ?? []) {
          if (item.path && item.signedUrl) {
            urlMap.set(item.path, item.signedUrl);
          }
        }
      }

      const soal = (rows ?? []).map((r) => ({
        ...r,
        gambar_url: r.gambar_path ? (urlMap.get(r.gambar_path) ?? null) : null,
        audio_url: r.audio_path ? (urlMap.get(r.audio_path) ?? null) : null,
      }));

      return jsonResponse({ soal });
    }

    if (action === 'upload_url') {
      const ext = String(body?.ext ?? '').toLowerCase().replace(/^\./, '');
      if (!ALLOWED_EXT.has(ext)) {
        return jsonResponse({ error: 'Format berkas tidak didukung. Gunakan PNG/JPG/WEBP atau MP3/M4A/OGG/WAV.' }, 400);
      }
      const path = `soal/${pengguna.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await admin.storage.from('cbt-media').createSignedUploadUrl(path);
      if (error || !data) {
        return jsonResponse({ error: error?.message ?? 'Gagal membuat URL unggah.' }, 500);
      }
      return jsonResponse({ path, signedUrl: data.signedUrl, token: data.token });
    }

    if (action === 'create') {
      const valid = validateSoalPayload(body);
      if ('error' in valid) return jsonResponse({ error: valid.error }, 400);

      const { data, error } = await admin
        .from('cbt_soal')
        .insert({ ...valid.data, pembuat_id: pengguna.id })
        .select()
        .single();
      if (error) return jsonResponse({ error: error.message }, 400);

      return jsonResponse({ soal: data });
    }

    if (action === 'update') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID soal wajib diisi.' }, 400);
      const valid = validateSoalPayload(body);
      if ('error' in valid) return jsonResponse({ error: valid.error }, 400);

      let q = admin.from('cbt_soal').update(valid.data).eq('id', id);
      if (pengguna.peran === 'guru') {
        q = q.eq('pembuat_id', pengguna.id);
      }

      const { data, error } = await q.select().single();
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ soal: data });
    }

    if (action === 'delete') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID soal wajib diisi.' }, 400);

      let q = admin.from('cbt_soal').update({ aktif: false }).eq('id', id);
      if (pengguna.peran === 'guru') {
        q = q.eq('pembuat_id', pengguna.id);
      }
      const { error } = await q;
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
