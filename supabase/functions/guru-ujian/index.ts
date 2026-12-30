import { corsHeaders, jsonResponse, requireAuthUser, signFotoUrlMap } from '../_shared/supabase.ts';

function randomToken(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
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

      let kelasQ = admin.from('kelas').select('id, nama, guru_id').eq('aktif', true).order('nama');
      if (pengguna.peran === 'guru') {
        kelasQ = kelasQ.eq('guru_id', pengguna.id);
      }
      const { data: kelasList } = await kelasQ;
      const kelasIds = (kelasList ?? []).map((k) => k.id);

      let siswaList: Array<{ id: string; login_id: string; nama: string; kelas_id: string | null; foto_url: string | null }> = [];
      if (kelasIds.length > 0) {
        const { data: sData } = await admin
          .from('pengguna')
          .select('id, login_id, nama, kelas_id, foto_path')
          .eq('peran', 'siswa')
          .eq('aktif', true)
          .in('kelas_id', kelasIds)
          .order('nama');
        const fotoMap = await signFotoUrlMap(admin, (sData ?? []).map((s) => s.foto_path));
        siswaList = (sData ?? []).map((s) => ({
          id: s.id,
          login_id: s.login_id,
          nama: s.nama,
          kelas_id: s.kelas_id,
          foto_url: s.foto_path ? (fotoMap.get(s.foto_path) ?? null) : null,
        }));
      }

      let ujianQ = admin
        .from('cbt_ujian')
        .select('*')
        .eq('jenis', jenis)
        .order('dibuat_pada', { ascending: false });
      if (pengguna.peran === 'guru') {
        ujianQ = ujianQ.eq('guru_id', pengguna.id);
      }
      const { data: ujianRows, error: uErr } = await ujianQ;
      if (uErr) return jsonResponse({ error: uErr.message }, 400);

      const ujianIds = (ujianRows ?? []).map((u) => u.id);
      const soalStats = new Map<string, { count: number; total: number }>();
      const pesertaStats = new Map<string, { total: number; attempted: boolean }>();

      if (ujianIds.length > 0) {
        const [{ data: usRows }, { data: pRows }] = await Promise.all([
          admin.from('cbt_ujian_soal').select('ujian_id, nilai').in('ujian_id', ujianIds),
          admin.from('cbt_peserta').select('ujian_id, status').in('ujian_id', ujianIds),
        ]);

        for (const r of usRows ?? []) {
          const cur = soalStats.get(r.ujian_id) ?? { count: 0, total: 0 };
          cur.count += 1;
          cur.total += Number(r.nilai ?? 0);
          soalStats.set(r.ujian_id, cur);
        }

        for (const p of pRows ?? []) {
          const cur = pesertaStats.get(p.ujian_id) ?? { total: 0, attempted: false };
          cur.total += 1;
          if (p.status !== 'belum_mulai') cur.attempted = true;
          pesertaStats.set(p.ujian_id, cur);
        }
      }

      const ujian = (ujianRows ?? []).map((u) => {
        const ss = soalStats.get(u.id) ?? { count: 0, total: 0 };
        const ps = pesertaStats.get(u.id) ?? { total: 0, attempted: false };
        return {
          ...u,
          jumlah_soal: ss.count,
          total_nilai: ss.total,
          jumlah_peserta: ps.total,
          sudah_dikerjakan: ps.attempted,
        };
      });

      return jsonResponse({ kelas: kelasList ?? [], siswa: siswaList, ujian });
    }

    if (action === 'get') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID ujian wajib diisi.' }, 400);

      let uQ = admin.from('cbt_ujian').select('*').eq('id', id);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { data: ujian, error: uErr } = await uQ.single();
      if (uErr || !ujian) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);

      const [{ data: usRows }, { data: pRows }] = await Promise.all([
        admin.from('cbt_ujian_soal').select('soal_id, urutan, nilai').eq('ujian_id', id).order('urutan'),
        admin.from('cbt_peserta').select('siswa_id, status').eq('ujian_id', id),
      ]);

      const sudahDikerjakan = (pRows ?? []).some((p) => p.status !== 'belum_mulai');
      return jsonResponse({
        ujian,
        soal_terpilih: usRows ?? [],
        peserta_ids: (pRows ?? []).map((p) => p.siswa_id),
        sudah_dikerjakan: sudahDikerjakan,
      });
    }

    if (action === 'save') {
      const id = body?.id || null;
      const judul = String(body?.judul ?? '').trim();
      const jenis = body?.jenis;
      const level = jenis === 'JLPT' ? body?.level : null;
      const kelasId = body?.kelas_id;
      const waktuMenit = Number(body?.waktu_menit ?? 0);
      const jadwalBuka = body?.jadwal_buka;
      const jadwalTutup = body?.jadwal_tutup;
      const tokenKode = String(body?.token_kode ?? randomToken()).trim().toUpperCase();
      const nilaiLulus = Number(body?.nilai_lulus ?? 0);
      const nilaiMinBagian = body?.nilai_min_bagian && typeof body.nilai_min_bagian === 'object' ? body.nilai_min_bagian : null;
      const batasPutarAudio = Number(body?.batas_putar_audio ?? (jenis === 'JFT' ? 2 : 1));
      const acakSoal = Boolean(body?.acak_soal);
      const acakOpsi = Boolean(body?.acak_opsi);
      const tampilkanPembahasan = Boolean(body?.tampilkan_pembahasan);
      const status = body?.status === 'terbit' ? 'terbit' : 'draf';
      const soalItems = Array.isArray(body?.soal_items) ? body.soal_items : [];
      const pesertaIds = Array.isArray(body?.peserta_ids) ? body.peserta_ids : [];

      if (!judul) return jsonResponse({ error: 'Judul ujian wajib diisi.' }, 400);
      if (jenis !== 'JFT' && jenis !== 'JLPT') return jsonResponse({ error: 'Jenis ujian tidak valid.' }, 400);
      if (jenis === 'JLPT' && !['N5', 'N4', 'N3', 'N2', 'N1'].includes(String(level))) {
        return jsonResponse({ error: 'Level JLPT wajib dipilih (N5–N1).' }, 400);
      }
      if (!kelasId) return jsonResponse({ error: 'Kelas wajib dipilih.' }, 400);
      if (!Number.isInteger(waktuMenit) || waktuMenit <= 0) {
        return jsonResponse({ error: 'Waktu total (menit) harus lebih dari 0.' }, 400);
      }
      if (!jadwalBuka || !jadwalTutup || new Date(jadwalTutup) <= new Date(jadwalBuka)) {
        return jsonResponse({ error: 'Jadwal tutup harus lebih akhir dari jadwal buka.' }, 400);
      }
      if (tokenKode.length < 4 || tokenKode.length > 12) {
        return jsonResponse({ error: 'Token ujian harus 4–12 karakter.' }, 400);
      }
      if (status === 'terbit' && soalItems.length === 0) {
        return jsonResponse({ error: 'Minimal pilih 1 soal sebelum menerbitkan ujian.' }, 400);
      }

      // Validasi soal sesuai jenis dan level
      const soalIds = soalItems.map((s: Record<string, unknown>) => String(s.soal_id));
      if (soalIds.length > 0) {
        const { data: validSoal } = await admin
          .from('cbt_soal')
          .select('id, jenis, level')
          .in('id', soalIds)
          .eq('aktif', true);

        if (!validSoal || validSoal.length !== soalIds.length) {
          return jsonResponse({ error: 'Sebagian soal tidak ditemukan atau tidak aktif.' }, 400);
        }
        for (const vs of validSoal) {
          if (vs.jenis !== jenis || (jenis === 'JLPT' && vs.level !== level)) {
            return jsonResponse({ error: 'Semua soal harus sesuai jenis dan level ujian.' }, 400);
          }
        }
      }

      let ujianId = id;
      if (id) {
        const { data: existing } = await admin.from('cbt_ujian').select('id, jenis, guru_id').eq('id', id).single();
        if (!existing) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);
        if (pengguna.peran === 'guru' && existing.guru_id !== pengguna.id) {
          return jsonResponse({ error: 'Akses ditolak.' }, 403);
        }

        const [{ count: attemptedCount }, { count: existingSoalCount }] = await Promise.all([
          admin.from('cbt_peserta').select('id', { count: 'exact', head: true }).eq('ujian_id', id).neq('status', 'belum_mulai'),
          admin.from('cbt_ujian_soal').select('id', { count: 'exact', head: true }).eq('ujian_id', id),
        ]);

        if ((attemptedCount ?? 0) > 0) {
          return jsonResponse({ error: 'Ujian yang sudah dikerjakan tidak bisa diubah, hanya disalin.' }, 400);
        }
        if ((existingSoalCount ?? 0) > 0 && existing.jenis !== jenis) {
          return jsonResponse({ error: 'Jenis ujian tidak bisa diganti setelah ada soal.' }, 400);
        }

        const { error: updErr } = await admin
          .from('cbt_ujian')
          .update({
            judul,
            jenis,
            level,
            kelas_id: kelasId,
            waktu_menit: waktuMenit,
            jadwal_buka: jadwalBuka,
            jadwal_tutup: jadwalTutup,
            token_kode: tokenKode,
            nilai_lulus: nilaiLulus,
            nilai_min_bagian: nilaiMinBagian,
            batas_putar_audio: batasPutarAudio,
            acak_soal: acakSoal,
            acak_opsi: acakOpsi,
            tampilkan_pembahasan: tampilkanPembahasan,
            status,
          })
          .eq('id', id);

        if (updErr) return jsonResponse({ error: updErr.message }, 400);
      } else {
        const { data: ins, error: insErr } = await admin
          .from('cbt_ujian')
          .insert({
            judul,
            jenis,
            level,
            kelas_id: kelasId,
            guru_id: pengguna.id,
            waktu_menit: waktuMenit,
            jadwal_buka: jadwalBuka,
            jadwal_tutup: jadwalTutup,
            token_kode: tokenKode,
            nilai_lulus: nilaiLulus,
            nilai_min_bagian: nilaiMinBagian,
            batas_putar_audio: batasPutarAudio,
            acak_soal: acakSoal,
            acak_opsi: acakOpsi,
            tampilkan_pembahasan: tampilkanPembahasan,
            status,
          })
          .select('id')
          .single();

        if (insErr || !ins) return jsonResponse({ error: insErr?.message ?? 'Gagal menyimpan ujian.' }, 400);
        ujianId = ins.id;
      }

      // Sinkronkan cbt_ujian_soal
      await admin.from('cbt_ujian_soal').delete().eq('ujian_id', ujianId);
      if (soalItems.length > 0) {
        const rows = soalItems.map((s: Record<string, unknown>, idx: number) => ({
          ujian_id: ujianId,
          soal_id: String(s.soal_id),
          urutan: idx + 1,
          nilai: Math.max(0, Number(s.nilai ?? 1)),
        }));
        const { error: usErr } = await admin.from('cbt_ujian_soal').insert(rows);
        if (usErr) return jsonResponse({ error: usErr.message }, 400);
      }

      // Sinkronkan cbt_peserta
      await admin.from('cbt_peserta').delete().eq('ujian_id', ujianId);
      if (pesertaIds.length > 0) {
        const uniqueSiswa = Array.from(new Set(pesertaIds.map((x: unknown) => String(x))));
        const pRows = uniqueSiswa.map((sid) => ({
          ujian_id: ujianId,
          siswa_id: sid,
          status: 'belum_mulai',
        }));
        const { error: pErr } = await admin.from('cbt_peserta').insert(pRows);
        if (pErr) return jsonResponse({ error: pErr.message }, 400);
      }

      return jsonResponse({ ok: true, id: ujianId, token_kode: tokenKode });
    }

    if (action === 'duplicate') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID ujian wajib diisi.' }, 400);

      let uQ = admin.from('cbt_ujian').select('*').eq('id', id);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { data: src, error: sErr } = await uQ.single();
      if (sErr || !src) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);

      const newToken = randomToken();
      const { data: copy, error: cErr } = await admin
        .from('cbt_ujian')
        .insert({
          judul: `Salinan - ${src.judul}`,
          jenis: src.jenis,
          level: src.level,
          kelas_id: src.kelas_id,
          guru_id: pengguna.id,
          waktu_menit: src.waktu_menit,
          jadwal_buka: src.jadwal_buka,
          jadwal_tutup: src.jadwal_tutup,
          token_kode: newToken,
          nilai_lulus: src.nilai_lulus,
          nilai_min_bagian: src.nilai_min_bagian,
          batas_putar_audio: src.batas_putar_audio,
          acak_soal: src.acak_soal,
          acak_opsi: src.acak_opsi,
          tampilkan_pembahasan: src.tampilkan_pembahasan,
          aturan_keluar_aktif: true,
          status: 'draf',
        })
        .select('id')
        .single();

      if (cErr || !copy) return jsonResponse({ error: cErr?.message ?? 'Gagal menyalin ujian.' }, 400);

      const [{ data: usRows }, { data: pRows }] = await Promise.all([
        admin.from('cbt_ujian_soal').select('soal_id, urutan, nilai').eq('ujian_id', id).order('urutan'),
        admin.from('cbt_peserta').select('siswa_id').eq('ujian_id', id),
      ]);

      if (usRows && usRows.length > 0) {
        await admin.from('cbt_ujian_soal').insert(
          usRows.map((r) => ({ ujian_id: copy.id, soal_id: r.soal_id, urutan: r.urutan, nilai: r.nilai })),
        );
      }
      if (pRows && pRows.length > 0) {
        await admin.from('cbt_peserta').insert(
          pRows.map((p) => ({ ujian_id: copy.id, siswa_id: p.siswa_id, status: 'belum_mulai' })),
        );
      }

      return jsonResponse({ ok: true, id: copy.id });
    }

    if (action === 'preview') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID ujian wajib diisi.' }, 400);

      let uQ = admin.from('cbt_ujian').select('*').eq('id', id);
      if (pengguna.peran === 'guru') uQ = uQ.eq('guru_id', pengguna.id);
      const { data: ujian } = await uQ.single();
      if (!ujian) return jsonResponse({ error: 'Ujian tidak ditemukan.' }, 404);

      const { data: usRows } = await admin
        .from('cbt_ujian_soal')
        .select('urutan, nilai, cbt_soal(id, bagian, teks_soal, gambar_path, audio_path, opsi)')
        .eq('ujian_id', id)
        .order('urutan');

      const paths = new Set<string>();
      for (const r of usRows ?? []) {
        const s = r.cbt_soal as unknown as { gambar_path: string | null; audio_path: string | null } | null;
        if (s?.gambar_path) paths.add(s.gambar_path);
        if (s?.audio_path) paths.add(s.audio_path);
      }

      const urlMap = new Map<string, string>();
      if (paths.size > 0) {
        const { data: signed } = await admin.storage.from('cbt-media').createSignedUrls(Array.from(paths), 600);
        for (const item of signed ?? []) {
          if (item.path && item.signedUrl) urlMap.set(item.path, item.signedUrl);
        }
      }

      const soal = (usRows ?? []).map((r) => {
        const s = r.cbt_soal as unknown as {
          id: string;
          bagian: string;
          teks_soal: string;
          gambar_path: string | null;
          audio_path: string | null;
          opsi: Array<{ id: string; teks: string }>;
        };
        return {
          urutan: r.urutan,
          nilai: r.nilai,
          id: s.id,
          bagian: s.bagian,
          teks_soal: s.teks_soal,
          opsi: s.opsi,
          gambar_url: s.gambar_path ? (urlMap.get(s.gambar_path) ?? null) : null,
          audio_url: s.audio_path ? (urlMap.get(s.audio_path) ?? null) : null,
        };
      });

      return jsonResponse({ ujian, soal });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
