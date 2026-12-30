import { corsHeaders, jsonResponse, requireAuthUser } from '../_shared/supabase.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface UrutanItem {
  soal_id: string;
  opsi_order: string[];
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
  if (auth.pengguna.peran !== 'siswa') {
    return jsonResponse({ error: 'Hanya siswa yang diizinkan.' }, 403);
  }

  const { admin, pengguna } = auth;

  try {
    const body = await req.json();
    const action = body?.action === 'start' ? 'start' : 'prepare';
    const ujianId = body?.ujian_id;
    const tokenInput = String(body?.token ?? '').trim().toUpperCase();

    if (!ujianId) {
      return jsonResponse({ error: 'ID ujian wajib diisi.' }, 400);
    }

    await admin.rpc('fn_tutup_ujian_kadaluarsa', { p_ujian_id: ujianId });

    const { data: peserta, error: pErr } = await admin
      .from('cbt_peserta')
      .select('*, cbt_ujian(*)')
      .eq('ujian_id', ujianId)
      .eq('siswa_id', pengguna.id)
      .single();

    if (pErr || !peserta || !peserta.cbt_ujian) {
      return jsonResponse({ error: 'Anda tidak terdaftar pada ujian ini.' }, 404);
    }

    const ujian = peserta.cbt_ujian as {
      id: string;
      judul: string;
      jenis: 'JFT' | 'JLPT';
      level: string | null;
      waktu_menit: number;
      jadwal_buka: string;
      jadwal_tutup: string;
      token_kode: string;
      batas_putar_audio: number;
      acak_soal: boolean;
      acak_opsi: boolean;
      aturan_keluar_aktif: boolean;
      status: string;
    };

    if (peserta.status === 'selesai') {
      return jsonResponse({ error: 'Ujian ini sudah Anda selesaikan.', code: 'ALREADY_DONE' }, 409);
    }
    if (peserta.status === 'terkunci') {
      return jsonResponse({ error: 'Ujian Anda terkunci. Hubungi guru untuk membuka ulang.', code: 'LOCKED' }, 423);
    }

    if (ujian.status !== 'terbit') {
      return jsonResponse({ error: 'Ujian belum dibuka atau sudah ditutup.' }, 403);
    }

    const now = new Date();
    if (peserta.status === 'belum_mulai') {
      if (now < new Date(ujian.jadwal_buka)) {
        return jsonResponse({ error: 'Ujian belum memasuki jadwal buka.' }, 403);
      }
      if (now > new Date(ujian.jadwal_tutup)) {
        return jsonResponse({ error: 'Jadwal ujian sudah ditutup.' }, 403);
      }
      if (!tokenInput || tokenInput !== ujian.token_kode.toUpperCase()) {
        return jsonResponse({ error: 'Token ujian tidak sesuai.' }, 400);
      }
    }

    // Ambil daftar soal (TANPA kunci_opsi_id)
    const { data: usRows, error: usErr } = await admin
      .from('cbt_ujian_soal')
      .select('urutan, cbt_soal(id, bagian, teks_soal, gambar_path, audio_path, opsi)')
      .eq('ujian_id', ujianId)
      .order('urutan');

    if (usErr || !usRows || usRows.length === 0) {
      return jsonResponse({ error: 'Soal ujian belum tersedia.' }, 400);
    }

    const paths = new Set<string>();
    const soalMap = new Map<
      string,
      { id: string; bagian: string; teks_soal: string; gambar_path: string | null; audio_path: string | null; opsi: Array<{ id: string; teks: string }> }
    >();

    for (const r of usRows) {
      const s = r.cbt_soal as unknown as {
        id: string;
        bagian: string;
        teks_soal: string;
        gambar_path: string | null;
        audio_path: string | null;
        opsi: Array<{ id: string; teks: string }>;
      };
      if (!s) continue;
      soalMap.set(s.id, s);
      if (s.gambar_path) paths.add(s.gambar_path);
      if (s.audio_path) paths.add(s.audio_path);
    }

    const urlMap = new Map<string, string>();
    if (paths.size > 0) {
      const { data: signed } = await admin.storage
        .from('cbt-media')
        .createSignedUrls(Array.from(paths), Math.max(3600, ujian.waktu_menit * 60 + 900));
      for (const item of signed ?? []) {
        if (item.path && item.signedUrl) urlMap.set(item.path, item.signedUrl);
      }
    }

    if (action === 'prepare') {
      const mediaUrls: Array<{ type: 'image' | 'audio'; url: string }> = [];
      for (const s of soalMap.values()) {
        if (s.gambar_path && urlMap.get(s.gambar_path)) {
          mediaUrls.push({ type: 'image', url: urlMap.get(s.gambar_path)! });
        }
        if (s.audio_path && urlMap.get(s.audio_path)) {
          mediaUrls.push({ type: 'audio', url: urlMap.get(s.audio_path)! });
        }
      }
      return jsonResponse({
        ujian: {
          id: ujian.id,
          judul: ujian.judul,
          jenis: ujian.jenis,
          level: ujian.level,
          waktu_menit: ujian.waktu_menit,
          batas_putar_audio: ujian.batas_putar_audio,
          aturan_keluar_aktif: ujian.aturan_keluar_aktif,
          jumlah_soal: soalMap.size,
        },
        status_peserta: peserta.status,
        media_urls: mediaUrls,
      });
    }

    // action === 'start'
    let urutanSoal = (peserta.urutan_soal as UrutanItem[] | null) ?? null;
    let batasWaktu = peserta.batas_waktu as string | null;
    let deviceToken = peserta.sesi_perangkat_token as string | null;
    const reqDeviceToken = body?.device_token ? String(body.device_token) : null;

    if (peserta.status === 'belum_mulai') {
      // Kelompokkan soal berdasarkan bagian agar pengacakan tetap di dalam bagiannya
      const groups = new Map<string, typeof usRows>();
      for (const r of usRows) {
        const s = r.cbt_soal as unknown as { bagian: string };
        const list = groups.get(s.bagian) ?? [];
        list.push(r);
        groups.set(s.bagian, list);
      }

      const orderedItems: UrutanItem[] = [];
      for (const list of groups.values()) {
        const arranged = ujian.acak_soal ? shuffleArray(list) : list;
        for (const r of arranged) {
          const s = r.cbt_soal as unknown as { id: string; opsi: Array<{ id: string }> };
          const opsiOrder = ujian.acak_opsi
            ? shuffleArray(s.opsi.map((o) => o.id))
            : s.opsi.map((o) => o.id);
          orderedItems.push({ soal_id: s.id, opsi_order: opsiOrder });
        }
      }

      urutanSoal = orderedItems;
      batasWaktu = new Date(now.getTime() + ujian.waktu_menit * 60 * 1000).toISOString();
      deviceToken = reqDeviceToken || crypto.randomUUID();

      await admin
        .from('cbt_peserta')
        .update({
          status: 'mengerjakan',
          mulai_pada: now.toISOString(),
          batas_waktu: batasWaktu,
          urutan_soal: urutanSoal,
          sesi_perangkat_token: deviceToken,
        })
        .eq('id', peserta.id);
    } else if (peserta.status === 'mengerjakan') {
      // Jika dibuka di perangkat lain saat aturan keluar aktif -> kunci (detail di Tahap 5)
      if (reqDeviceToken && deviceToken && reqDeviceToken !== deviceToken && ujian.aturan_keluar_aktif) {
        const sisaDetik = batasWaktu ? Math.max(0, Math.floor((new Date(batasWaktu).getTime() - now.getTime()) / 1000)) : 0;
        await admin
          .from('cbt_peserta')
          .update({ status: 'terkunci', sisa_detik_terkunci: sisaDetik })
          .eq('id', peserta.id);
        await admin.from('cbt_log').insert({
          pelaku_id: pengguna.id,
          target_peserta_id: peserta.id,
          ujian_id: ujian.id,
          aksi: 'kunci_keluar',
          penyebab: 'perangkat_lain',
        });
        return jsonResponse({ error: 'Ujian terkunci karena dibuka di perangkat lain.', code: 'LOCKED' }, 423);
      }
      if (!deviceToken) {
        deviceToken = reqDeviceToken || crypto.randomUUID();
        await admin.from('cbt_peserta').update({ sesi_perangkat_token: deviceToken }).eq('id', peserta.id);
      }
    }

    const { data: jawabanRows } = await admin
      .from('cbt_jawaban')
      .select('soal_id, opsi_id, ragu_ragu, jumlah_putar_audio')
      .eq('peserta_id', peserta.id);

    const soalResponse = (urutanSoal ?? []).map((item, idx) => {
      const s = soalMap.get(item.soal_id)!;
      const opsiMap = new Map(s.opsi.map((o) => [o.id, o]));
      const orderedOpsi = item.opsi_order.map((oid) => opsiMap.get(oid)).filter(Boolean);
      return {
        nomor: idx + 1,
        id: s.id,
        bagian: s.bagian,
        teks_soal: s.teks_soal,
        opsi: orderedOpsi,
        gambar_url: s.gambar_path ? (urlMap.get(s.gambar_path) ?? null) : null,
        audio_url: s.audio_path ? (urlMap.get(s.audio_path) ?? null) : null,
      };
    });

    return jsonResponse({
      ujian: {
        id: ujian.id,
        judul: ujian.judul,
        jenis: ujian.jenis,
        level: ujian.level,
        waktu_menit: ujian.waktu_menit,
        batas_putar_audio: ujian.batas_putar_audio,
        aturan_keluar_aktif: ujian.aturan_keluar_aktif,
      },
      peserta: {
        id: peserta.id,
        batas_waktu: batasWaktu,
        sesi_perangkat_token: deviceToken,
      },
      soal: soalResponse,
      jawaban: jawabanRows ?? [],
      server_now: now.toISOString(),
    });
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
