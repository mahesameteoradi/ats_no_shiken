import { corsHeaders, jsonResponse, requireAuthUser } from '../_shared/supabase.ts';

const ALLOWED_EXT = new Set(['png', 'jpg', 'jpeg', 'webp']);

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
    const action = body?.action;

    if (action === 'get') {
      let kelasNama: string | null = null;
      if (pengguna.kelas_id) {
        const { data: k } = await admin.from('kelas').select('nama').eq('id', pengguna.kelas_id).single();
        kelasNama = k?.nama ?? null;
      }

      return jsonResponse({
        pengguna: {
          ...pengguna,
          kelas_nama: kelasNama,
        },
      });
    }

    if (action === 'upload_url') {
      const ext = String(body?.ext ?? '').toLowerCase().replace(/^\./, '');
      if (!ALLOWED_EXT.has(ext)) {
        return jsonResponse({ error: 'Gunakan gambar PNG, JPG, atau WEBP.' }, 400);
      }
      const path = `profil/${pengguna.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await admin.storage.from('cbt-media').createSignedUploadUrl(path);
      if (error || !data) {
        return jsonResponse({ error: error?.message ?? 'Gagal membuat URL unggah.' }, 500);
      }
      return jsonResponse({ path, signedUrl: data.signedUrl });
    }

    if (action === 'save_foto') {
      const fotoPath = body?.foto_path ? String(body.foto_path).trim() : null;
      if (fotoPath && !fotoPath.startsWith(`profil/${pengguna.id}/`)) {
        return jsonResponse({ error: 'Path foto tidak valid.' }, 400);
      }

      const { error } = await admin
        .from('pengguna')
        .update({ foto_path: fotoPath })
        .eq('id', pengguna.id);
      if (error) return jsonResponse({ error: error.message }, 400);

      let fotoUrl: string | null = null;
      if (fotoPath) {
        const { data: signed } = await admin.storage.from('cbt-media').createSignedUrl(fotoPath, 21600);
        fotoUrl = signed?.signedUrl ?? null;
      }

      return jsonResponse({ ok: true, foto_path: fotoPath, foto_url: fotoUrl });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
