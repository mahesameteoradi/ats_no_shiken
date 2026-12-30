import { corsHeaders, jsonResponse, requireAuthUser, signFotoUrlMap } from '../_shared/supabase.ts';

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
  if (auth.pengguna.peran !== 'admin') {
    return jsonResponse({ error: 'Hanya admin yang diizinkan.' }, 403);
  }

  const { admin, pengguna: adminUser } = auth;

  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'list') {
      const [{ data: ujian }, { data: terkunci }] = await Promise.all([
        admin
          .from('cbt_ujian')
          .select('id, judul, jenis, level, status, aturan_keluar_aktif, jadwal_buka, jadwal_tutup, kelas(nama)')
          .order('dibuat_pada', { ascending: false }),
        admin
          .from('cbt_peserta')
          .select('id, ujian_id, sisa_detik_terkunci, pengguna(login_id, nama, foto_path), cbt_ujian(judul, jenis, level)')
          .eq('status', 'terkunci')
          .order('dibuat_pada', { ascending: false }),
      ]);

      const fotoMap = await signFotoUrlMap(
        admin,
        (terkunci ?? []).map((t) => (t.pengguna as unknown as { foto_path?: string | null } | null)?.foto_path),
      );
      const terkunciWithFoto = (terkunci ?? []).map((t) => {
        const pg = t.pengguna as unknown as { login_id: string; nama: string; foto_path?: string | null } | null;
        return {
          ...t,
          pengguna: pg ? { login_id: pg.login_id, nama: pg.nama, foto_url: pg.foto_path ? (fotoMap.get(pg.foto_path) ?? null) : null } : null,
        };
      });

      return jsonResponse({ ujian: ujian ?? [], terkunci: terkunciWithFoto });
    }

    if (action === 'toggle_aturan') {
      const ujianId = body?.ujian_id;
      const aktif = Boolean(body?.aktif);
      const alasan = String(body?.alasan ?? '').trim();
      if (!ujianId || !alasan) {
        return jsonResponse({ error: 'ID ujian dan alasan wajib diisi.' }, 400);
      }

      const { error } = await admin
        .from('cbt_ujian')
        .update({ aturan_keluar_aktif: aktif })
        .eq('id', ujianId);
      if (error) return jsonResponse({ error: error.message }, 400);

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        ujian_id: ujianId,
        aksi: aktif ? 'admin_aktifkan_aturan_keluar' : 'admin_matikan_aturan_keluar',
        alasan,
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'batal_kunci') {
      const pesertaId = body?.peserta_id;
      const alasan = String(body?.alasan ?? '').trim();
      if (!pesertaId || !alasan) {
        return jsonResponse({ error: 'ID peserta dan alasan wajib diisi.' }, 400);
      }

      const { data: p } = await admin
        .from('cbt_peserta')
        .select('id, ujian_id, status, sisa_detik_terkunci')
        .eq('id', pesertaId)
        .single();
      if (!p) return jsonResponse({ error: 'Peserta tidak ditemukan.' }, 404);
      if (p.status !== 'terkunci') {
        return jsonResponse({ error: 'Peserta tidak dalam status terkunci.' }, 400);
      }

      const sisa = Math.max(60, p.sisa_detik_terkunci ?? 0);
      const newBatas = new Date(Date.now() + sisa * 1000).toISOString();

      await admin
        .from('cbt_peserta')
        .update({
          status: 'mengerjakan',
          cara_berakhir: null,
          selesai_pada: null,
          sisa_detik_terkunci: null,
          batas_waktu: newBatas,
        })
        .eq('id', p.id);

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        target_peserta_id: p.id,
        ujian_id: p.ujian_id,
        aksi: 'admin_batal_kunci',
        alasan,
      });

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
