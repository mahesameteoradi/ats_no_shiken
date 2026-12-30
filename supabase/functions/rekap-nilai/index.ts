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
  if (auth.pengguna.peran !== 'guru' && auth.pengguna.peran !== 'admin') {
    return jsonResponse({ error: 'Hanya guru atau admin yang diizinkan.' }, 403);
  }

  const { admin, pengguna } = auth;

  try {
    await admin.rpc('fn_tutup_ujian_kadaluarsa');

    const body = await req.json();
    const action = body?.action;
    const jenis = body?.jenis === 'JLPT' ? 'JLPT' : 'JFT';

    if (action === 'filters') {
      let uQ = admin
        .from('cbt_ujian')
        .select('id, judul, jenis, level, kelas_id, nilai_lulus')
        .eq('jenis', jenis)
        .order('dibuat_pada', { ascending: false });
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);

      let sQ = admin.from('pengguna').select('id, login_id, nama, kelas_id').eq('peran', 'siswa').order('nama');
      if (pengguna.peran === 'guru') {
        const { data: kelasRows } = await admin.from('kelas').select('id').eq('guru_id', pengguna.id);
        const kIds = (kelasRows ?? []).map((k) => k.id);
        if (kIds.length > 0) {
          sQ = sQ.in('kelas_id', kIds);
        } else {
          return jsonResponse({ ujian: [], siswa: [] });
        }
      }

      const [{ data: ujian }, { data: siswa }] = await Promise.all([uQ, sQ]);
      return jsonResponse({ ujian: ujian ?? [], siswa: siswa ?? [] });
    }

    if (action === 'per_ujian') {
      const ujianId = body?.ujian_id;
      if (!ujianId) return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);

      let uQ = admin.from('cbt_ujian').select('*').eq('id', ujianId).eq('jenis', jenis);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { data: ujian } = await uQ.single();
      if (!ujian) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);

      const { data: rows } = await admin
        .from('cbt_peserta')
        .select('id, status, cara_berakhir, mulai_pada, selesai_pada, skor_total, skor_bagian, lulus, pengguna(login_id, nama, foto_path)')
        .eq('ujian_id', ujianId)
        .order('dibuat_pada');

      const fotoMap = await signFotoUrlMap(
        admin,
        (rows ?? []).map((r) => (r.pengguna as unknown as { foto_path?: string | null } | null)?.foto_path),
      );
      const mapped = (rows ?? []).map((r) => {
        const pg = r.pengguna as unknown as { login_id: string; nama: string; foto_path?: string | null } | null;
        return {
          ...r,
          pengguna: pg ? { login_id: pg.login_id, nama: pg.nama, foto_url: pg.foto_path ? (fotoMap.get(pg.foto_path) ?? null) : null } : null,
        };
      });

      return jsonResponse({ ujian, rows: mapped });
    }

    if (action === 'per_siswa') {
      const siswaId = body?.siswa_id;
      if (!siswaId) return jsonResponse({ error: 'siswa_id wajib diisi.' }, 400);

      let q = admin
        .from('cbt_peserta')
        .select(`
          id,
          status,
          cara_berakhir,
          mulai_pada,
          selesai_pada,
          skor_total,
          skor_bagian,
          lulus,
          cbt_ujian!inner (
            id,
            judul,
            jenis,
            level,
            nilai_lulus,
            guru_id
          )
        `)
        .eq('siswa_id', siswaId)
        .eq('cbt_ujian.jenis', jenis)
        .order('dibuat_pada', { ascending: false });

      if (pengguna.peran === 'guru') {
        q = q.eq('cbt_ujian.guru_id', pengguna.id);
      }

      const { data: rows, error } = await q;
      if (error) return jsonResponse({ error: error.message }, 400);

      return jsonResponse({ rows: rows ?? [] });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
