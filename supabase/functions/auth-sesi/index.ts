import { corsHeaders, getAnonClient, jsonResponse, requireAuthUser } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Metode tidak diizinkan' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action === 'refresh' && typeof body?.refresh_token === 'string') {
      const anon = getAnonClient();
      const { data, error } = await anon.auth.refreshSession({ refresh_token: body.refresh_token });
      if (error || !data.session) {
        return jsonResponse({ error: 'Gagal menyegarkan sesi.' }, 401);
      }
      return jsonResponse({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      });
    }

    const auth = await requireAuthUser(req);
    if ('error' in auth) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    let fotoUrl: string | null = null;
    if (auth.pengguna.foto_path) {
      const { data: signed } = await auth.admin.storage.from('cbt-media').createSignedUrl(auth.pengguna.foto_path, 21600);
      fotoUrl = signed?.signedUrl ?? null;
    }

    return jsonResponse({ pengguna: { ...auth.pengguna, foto_url: fotoUrl } });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
