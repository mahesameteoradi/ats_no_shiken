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
    const body = await req.json();
    const action = body?.action;

    if (action === 'list') {
      const ujianId = body?.ujian_id;
      if (!ujianId) return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);

      await admin.rpc('fn_tutup_ujian_kadaluarsa', { p_ujian_id: ujianId });

      let uQ = admin.from('cbt_ujian').select('*').eq('id', ujianId);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { data: ujian } = await uQ.single();
      if (!ujian) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);

      const [{ data: pesertaRows }, { count: totalSoal }] = await Promise.all([
        admin
          .from('cbt_peserta')
          .select('id, siswa_id, status, cara_berakhir, mulai_pada, batas_waktu, sisa_detik_terkunci, selesai_pada, skor_total, lulus, pengguna(login_id, nama, foto_path)')
          .eq('ujian_id', ujianId)
          .order('dibuat_pada'),
        admin.from('cbt_ujian_soal').select('id', { count: 'exact', head: true }).eq('ujian_id', ujianId),
      ]);

      const fotoMap = await signFotoUrlMap(
        admin,
        (pesertaRows ?? []).map((p) => (p.pengguna as unknown as { foto_path?: string | null } | null)?.foto_path),
      );

      const pesertaIds = (pesertaRows ?? []).map((p) => p.id);
      const answeredCount = new Map<string, number>();
      if (pesertaIds.length > 0) {
        const { data: jRows } = await admin
          .from('cbt_jawaban')
          .select('peserta_id, opsi_id')
          .in('peserta_id', pesertaIds)
          .not('opsi_id', 'is', null);
        for (const j of jRows ?? []) {
          answeredCount.set(j.peserta_id, (answeredCount.get(j.peserta_id) ?? 0) + 1);
        }
      }

      const peserta = (pesertaRows ?? []).map((p) => {
        const pg = p.pengguna as unknown as { login_id: string; nama: string; foto_path?: string | null } | null;
        return {
          ...p,
          pengguna: pg ? { login_id: pg.login_id, nama: pg.nama, foto_url: pg.foto_path ? (fotoMap.get(pg.foto_path) ?? null) : null } : null,
          jumlah_terjawab: answeredCount.get(p.id) ?? 0,
          total_soal: totalSoal ?? 0,
        };
      });

      return jsonResponse({ ujian, peserta, server_now: new Date().toISOString() });
    }

    if (action === 'reopen') {
      const pesertaId = body?.peserta_id;
      const alasan = String(body?.alasan ?? '').trim();
      const tambahMenit = Math.max(0, Number(body?.tambah_menit ?? 0));

      if (!pesertaId || !alasan) {
        return jsonResponse({ error: 'Peserta dan alasan pembukaan ulang wajib diisi.' }, 400);
      }

      const { data: peserta } = await admin
        .from('cbt_peserta')
        .select('id, ujian_id, status, sisa_detik_terkunci, cbt_ujian(guru_id)')
        .eq('id', pesertaId)
        .single();

      if (!peserta) return jsonResponse({ error: 'Peserta tidak ditemukan.' }, 404);
      const guruId = (peserta.cbt_ujian as unknown as { guru_id: string })?.guru_id;
      if (pengguna.peran === 'guru' && guruId !== pengguna.id) {
        return jsonResponse({ error: 'Akses ditolak.' }, 403);
      }
      if (peserta.status !== 'terkunci') {
        return jsonResponse({ error: 'Hanya peserta berstatus terkunci yang dapat dibuka ulang.' }, 400);
      }

      const totalDetik = Math.max(60, (peserta.sisa_detik_terkunci ?? 0) + Math.round(tambahMenit * 60));
      const newBatas = new Date(Date.now() + totalDetik * 1000).toISOString();

      await admin
        .from('cbt_peserta')
        .update({
          status: 'mengerjakan',
          cara_berakhir: null,
          selesai_pada: null,
          sisa_detik_terkunci: null,
          batas_waktu: newBatas,
        })
        .eq('id', peserta.id);

      await admin.from('cbt_log').insert({
        pelaku_id: pengguna.id,
        target_peserta_id: peserta.id,
        ujian_id: peserta.ujian_id,
        aksi: 'buka_ulang',
        alasan,
        detail: { tambah_menit: tambahMenit, batas_waktu_baru: newBatas },
      });

      return jsonResponse({ ok: true, batas_waktu: newBatas });
    }

    if (action === 'toggle_hasil') {
      const ujianId = body?.ujian_id;
      const dibuka = Boolean(body?.hasil_dibuka);
      if (!ujianId) return jsonResponse({ error: 'ujian_id wajib diisi.' }, 400);

      let uQ = admin.from('cbt_ujian').update({ hasil_dibuka: dibuka }).eq('id', ujianId);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { error } = await uQ;
      if (error) return jsonResponse({ error: error.message }, 400);

      await admin.from('cbt_log').insert({
        pelaku_id: pengguna.id,
        ujian_id: ujianId,
        aksi: dibuka ? 'guru_acc_hasil' : 'guru_tutup_hasil',
      });

      return jsonResponse({ ok: true, hasil_dibuka: dibuka });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
