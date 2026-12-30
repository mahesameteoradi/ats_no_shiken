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
    // Pastikan ujian yang sudah lewat batas waktunya otomatis dikumpulkan
    await admin.rpc('fn_tutup_ujian_kadaluarsa');

    const body = await req.json().catch(() => ({}));
    const jenisFilter = body?.jenis === 'JFT' || body?.jenis === 'JLPT' ? body.jenis : null;

    const { data: rows, error } = await admin
      .from('cbt_peserta')
      .select(`
        id,
        ujian_id,
        status,
        cara_berakhir,
        mulai_pada,
        batas_waktu,
        selesai_pada,
        skor_total,
        lulus,
        cbt_ujian (
          id,
          judul,
          jenis,
          level,
          waktu_menit,
          jadwal_buka,
          jadwal_tutup,
          nilai_lulus,
          status,
          tampilkan_pembahasan,
          hasil_dibuka
        )
      `)
      .eq('siswa_id', pengguna.id)
      .order('dibuat_pada', { ascending: false });

    if (error) return jsonResponse({ error: error.message }, 400);

    const validRows = (rows ?? []).filter((r) => {
      const u = r.cbt_ujian as unknown as { status: string; jenis: string } | null;
      if (!u || u.status === 'draf') return false;
      if (jenisFilter && u.jenis !== jenisFilter) return false;
      return true;
    });

    const ujianIds = validRows.map((r) => r.ujian_id);
    const countMap = new Map<string, number>();
    if (ujianIds.length > 0) {
      const { data: usRows } = await admin
        .from('cbt_ujian_soal')
        .select('ujian_id')
        .in('ujian_id', ujianIds);
      for (const us of usRows ?? []) {
        countMap.set(us.ujian_id, (countMap.get(us.ujian_id) ?? 0) + 1);
      }
    }

    const ujian = validRows.map((r) => {
      const u = r.cbt_ujian as unknown as { hasil_dibuka?: boolean };
      const acc = Boolean(u?.hasil_dibuka);
      return {
        peserta_id: r.id,
        ujian_id: r.ujian_id,
        status_peserta: r.status,
        cara_berakhir: r.cara_berakhir,
        batas_waktu: r.batas_waktu,
        selesai_pada: r.selesai_pada,
        skor_total: acc ? r.skor_total : null,
        lulus: acc ? r.lulus : null,
        jumlah_soal: countMap.get(r.ujian_id) ?? 0,
        ujian: r.cbt_ujian,
      };
    });

    return jsonResponse({ ujian, server_now: new Date().toISOString() });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
