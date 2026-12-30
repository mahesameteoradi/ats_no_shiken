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
    if (!ujianId) return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);

    await admin.rpc('fn_tutup_ujian_kadaluarsa', { p_ujian_id: ujianId });

    const { data: peserta, error: pErr } = await admin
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
        cbt_ujian (
          id,
          judul,
          jenis,
          level,
          nilai_lulus,
          nilai_min_bagian,
          tampilkan_pembahasan,
          hasil_dibuka,
          jadwal_tutup,
          status
        )
      `)
      .eq('ujian_id', ujianId)
      .eq('siswa_id', pengguna.id)
      .single();

    if (pErr || !peserta || !peserta.cbt_ujian) {
      return jsonResponse({ error: 'Data hasil ujian tidak ditemukan.' }, 404);
    }

    if (peserta.status === 'selesai' && peserta.skor_total === null) {
      await admin.rpc('fn_hitung_nilai_peserta', { p_peserta_id: peserta.id });
      const { data: refreshed } = await admin
        .from('cbt_peserta')
        .select('skor_total, skor_bagian, lulus')
        .eq('id', peserta.id)
        .single();
      if (refreshed) {
        peserta.skor_total = refreshed.skor_total;
        peserta.skor_bagian = refreshed.skor_bagian;
        peserta.lulus = refreshed.lulus;
      }
    }

    const ujian = peserta.cbt_ujian as unknown as {
      id: string;
      judul: string;
      jenis: 'JFT' | 'JLPT';
      level: string | null;
      nilai_lulus: number;
      tampilkan_pembahasan: boolean;
      hasil_dibuka: boolean;
      jadwal_tutup: string;
      status: string;
    };

    if (!ujian.hasil_dibuka) {
      return jsonResponse({
        menunggu_acc: true,
        ujian: {
          id: ujian.id,
          judul: ujian.judul,
          jenis: ujian.jenis,
          level: ujian.level,
          hasil_dibuka: false,
        },
        peserta: {
          status: peserta.status,
          cara_berakhir: peserta.cara_berakhir,
          selesai_pada: peserta.selesai_pada,
        },
        pembahasan: null,
      });
    }

    const sudahTutup = ujian.status === 'ditutup' || new Date() > new Date(ujian.jadwal_tutup);
    const bolehPembahasan =
      ujian.tampilkan_pembahasan && sudahTutup && peserta.status === 'selesai';

    let pembahasan: Array<{
      urutan: number;
      bagian: string;
      teks_soal: string;
      opsi: Array<{ id: string; teks: string }>;
      kunci_opsi_id: string;
      jawaban_siswa: string | null;
      nilai: number;
      pembahasan: string | null;
    }> | null = null;

    if (bolehPembahasan) {
      const [{ data: usRows }, { data: jRows }] = await Promise.all([
        admin
          .from('cbt_ujian_soal')
          .select('urutan, nilai, cbt_soal(id, bagian, teks_soal, opsi, kunci_opsi_id, pembahasan)')
          .eq('ujian_id', ujianId)
          .order('urutan'),
        admin.from('cbt_jawaban').select('soal_id, opsi_id').eq('peserta_id', peserta.id),
      ]);

      const jMap = new Map((jRows ?? []).map((j) => [j.soal_id, j.opsi_id]));
      pembahasan = (usRows ?? []).map((r) => {
        const s = r.cbt_soal as unknown as {
          id: string;
          bagian: string;
          teks_soal: string;
          opsi: Array<{ id: string; teks: string }>;
          kunci_opsi_id: string;
          pembahasan: string | null;
        };
        return {
          urutan: r.urutan,
          bagian: s.bagian,
          teks_soal: s.teks_soal,
          opsi: s.opsi,
          kunci_opsi_id: s.kunci_opsi_id,
          jawaban_siswa: jMap.get(s.id) ?? null,
          nilai: r.nilai,
          pembahasan: s.pembahasan,
        };
      });
    }

    return jsonResponse({
      ujian: {
        id: ujian.id,
        judul: ujian.judul,
        jenis: ujian.jenis,
        level: ujian.level,
        nilai_lulus: ujian.nilai_lulus,
        tampilkan_pembahasan: ujian.tampilkan_pembahasan,
        sudah_tutup: sudahTutup,
      },
      peserta: {
        status: peserta.status,
        cara_berakhir: peserta.cara_berakhir,
        mulai_pada: peserta.mulai_pada,
        selesai_pada: peserta.selesai_pada,
        skor_total: peserta.skor_total,
        skor_bagian: peserta.skor_bagian,
        lulus: peserta.lulus,
      },
      pembahasan,
    });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
