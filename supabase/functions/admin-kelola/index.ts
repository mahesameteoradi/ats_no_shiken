import {
  corsHeaders,
  generateRandomPin,
  internalEmail,
  isValidLoginId,
  isValidPin,
  jsonResponse,
  requireAuthUser,
  signFotoUrlMap,
} from '../_shared/supabase.ts';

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

    if (action === 'list_data') {
      const [kelasRes, akunRes, logRes] = await Promise.all([
        admin.from('kelas').select('id, nama, keterangan, guru_id, aktif, dibuat_pada').order('nama'),
        admin
          .from('pengguna')
          .select('id, login_id, nama, peran, kelas_id, aktif, wajib_ganti_pin, terkunci_hingga, dibuat_pada, foto_path')
          .order('dibuat_pada', { ascending: false }),
        admin
          .from('cbt_log')
          .select('id, waktu, pelaku_id, aksi, penyebab, alasan')
          .order('waktu', { ascending: false })
          .limit(100),
      ]);

      const akunRows = akunRes.data ?? [];
      const fotoMap = await signFotoUrlMap(admin, akunRows.map((a) => a.foto_path));
      const akun = akunRows.map((a) => ({
        ...a,
        foto_url: a.foto_path ? (fotoMap.get(a.foto_path) ?? null) : null,
      }));

      return jsonResponse({
        kelas: kelasRes.data ?? [],
        akun,
        logs: logRes.data ?? [],
      });
    }

    if (action === 'create_kelas') {
      const nama = String(body?.nama ?? '').trim();
      const keterangan = String(body?.keterangan ?? '').trim();
      const guruId = body?.guru_id || null;
      if (!nama) return jsonResponse({ error: 'Nama kelas wajib diisi.' }, 400);

      const { data, error } = await admin
        .from('kelas')
        .insert({ nama, keterangan, guru_id: guruId })
        .select()
        .single();
      if (error) return jsonResponse({ error: error.message }, 400);

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        aksi: 'admin_buat_kelas',
        detail: { kelas_id: data.id, nama },
      });
      return jsonResponse({ kelas: data });
    }

    if (action === 'update_kelas') {
      const id = body?.id;
      const nama = String(body?.nama ?? '').trim();
      const keterangan = String(body?.keterangan ?? '').trim();
      const guruId = body?.guru_id || null;
      const aktif = typeof body?.aktif === 'boolean' ? body.aktif : true;
      if (!id || !nama) return jsonResponse({ error: 'ID dan nama kelas wajib diisi.' }, 400);

      const { data, error } = await admin
        .from('kelas')
        .update({ nama, keterangan, guru_id: guruId, aktif })
        .eq('id', id)
        .select()
        .single();
      if (error) return jsonResponse({ error: error.message }, 400);

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        aksi: 'admin_ubah_kelas',
        detail: { kelas_id: id, nama, aktif },
      });
      return jsonResponse({ kelas: data });
    }

    if (action === 'create_akun') {
      const rawId = body?.login_id;
      const nama = String(body?.nama ?? '').trim();
      const peran = body?.peran;
      const kelasId = peran === 'siswa' ? (body?.kelas_id || null) : null;
      const pin = body?.pin ? String(body.pin) : generateRandomPin();

      if (!isValidLoginId(rawId)) {
        return jsonResponse({ error: 'Login ID harus 3-32 karakter (huruf, angka, ., _, -).' }, 400);
      }
      if (!nama) return jsonResponse({ error: 'Nama wajib diisi.' }, 400);
      if (!['siswa', 'guru', 'admin'].includes(peran)) {
        return jsonResponse({ error: 'Peran tidak valid.' }, 400);
      }
      if (!isValidPin(pin)) {
        return jsonResponse({ error: 'PIN harus 6 angka.' }, 400);
      }

      const loginId = rawId.trim().toLowerCase();
      const { data: authCreated, error: authErr } = await admin.auth.admin.createUser({
        email: internalEmail(loginId),
        password: pin,
        email_confirm: true,
      });

      if (authErr || !authCreated.user) {
        return jsonResponse({ error: authErr?.message ?? 'Gagal membuat akun auth.' }, 400);
      }

      const { data: pData, error: pErr } = await admin
        .from('pengguna')
        .insert({
          auth_user_id: authCreated.user.id,
          login_id: loginId,
          nama,
          peran,
          kelas_id: kelasId,
          wajib_ganti_pin: true,
        })
        .select('id, login_id, nama, peran, kelas_id, aktif, wajib_ganti_pin')
        .single();

      if (pErr) {
        await admin.auth.admin.deleteUser(authCreated.user.id);
        return jsonResponse({ error: pErr.message }, 400);
      }

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        aksi: 'admin_buat_akun',
        detail: { target_id: pData.id, login_id: loginId, peran },
      });

      return jsonResponse({ akun: pData, pin_sementara: pin });
    }

    if (action === 'update_akun') {
      const id = body?.id;
      const nama = String(body?.nama ?? '').trim();
      const peran = body?.peran;
      const kelasId = peran === 'siswa' ? (body?.kelas_id || null) : null;
      const aktif = Boolean(body?.aktif);

      if (!id || !nama || !['siswa', 'guru', 'admin'].includes(peran)) {
        return jsonResponse({ error: 'Data akun tidak lengkap.' }, 400);
      }
      if (id === adminUser.id && !aktif) {
        return jsonResponse({ error: 'Tidak dapat menonaktifkan akun sendiri.' }, 400);
      }

      const { data: existing, error: exErr } = await admin
        .from('pengguna')
        .select('id, auth_user_id, login_id')
        .eq('id', id)
        .single();
      if (exErr || !existing) {
        return jsonResponse({ error: 'Akun tidak ditemukan.' }, 404);
      }

      let loginId = existing.login_id;
      if (body?.login_id !== undefined) {
        if (!isValidLoginId(body.login_id)) {
          return jsonResponse({ error: 'Login ID harus 3-32 karakter (huruf, angka, ., _, -).' }, 400);
        }
        loginId = String(body.login_id).trim().toLowerCase();
      }

      if (loginId !== existing.login_id) {
        const { error: authUpdErr } = await admin.auth.admin.updateUserById(existing.auth_user_id, {
          email: internalEmail(loginId),
          email_confirm: true,
        });
        if (authUpdErr) {
          return jsonResponse({ error: authUpdErr.message ?? 'ID Pengguna sudah digunakan.' }, 400);
        }
      }

      const { data, error } = await admin
        .from('pengguna')
        .update({ login_id: loginId, nama, peran, kelas_id: kelasId, aktif })
        .eq('id', id)
        .select('id, login_id, nama, peran, kelas_id, aktif, wajib_ganti_pin')
        .single();
      if (error) {
        if (loginId !== existing.login_id) {
          await admin.auth.admin.updateUserById(existing.auth_user_id, {
            email: internalEmail(existing.login_id),
            email_confirm: true,
          });
        }
        return jsonResponse({ error: error.message }, 400);
      }

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        aksi: 'admin_ubah_akun',
        detail: { target_id: id, login_id: loginId, peran, aktif },
      });

      return jsonResponse({ akun: data });
    }

    if (action === 'reset_pin') {
      const id = body?.id;
      if (!id) return jsonResponse({ error: 'ID akun wajib diisi.' }, 400);

      const { data: target, error: tErr } = await admin
        .from('pengguna')
        .select('id, auth_user_id, login_id')
        .eq('id', id)
        .single();
      if (tErr || !target) return jsonResponse({ error: 'Akun tidak ditemukan.' }, 404);

      const pinBaru = body?.pin ? String(body.pin) : generateRandomPin();
      if (!isValidPin(pinBaru)) return jsonResponse({ error: 'PIN harus 6 angka.' }, 400);

      const { error: uErr } = await admin.auth.admin.updateUserById(target.auth_user_id, {
        password: pinBaru,
      });
      if (uErr) return jsonResponse({ error: 'Gagal reset PIN.' }, 500);

      await admin
        .from('pengguna')
        .update({ wajib_ganti_pin: true, gagal_login: 0, terkunci_hingga: null })
        .eq('id', target.id);

      await admin.from('cbt_log').insert({
        pelaku_id: adminUser.id,
        aksi: 'admin_reset_pin',
        detail: { target_id: target.id, login_id: target.login_id },
      });

      return jsonResponse({ ok: true, pin_sementara: pinBaru });
    }

    if (action === 'bulk_create_siswa') {
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      if (rows.length === 0) {
        return jsonResponse({ error: 'Tidak ada baris data siswa untuk diimpor.' }, 400);
      }
      if (rows.length > 200) {
        return jsonResponse({ error: 'Maksimal 200 siswa per sekali impor.' }, 400);
      }

      const { data: kelasRows } = await admin.from('kelas').select('id, nama');
      const kelasByName = new Map<string, { id: string; nama: string }>();
      for (const k of kelasRows ?? []) {
        kelasByName.set(k.nama.trim().toLowerCase(), k);
      }

      const created: Array<{ login_id: string; nama: string; kelas: string; pin_sementara: string }> = [];
      const errors: Array<{ baris: number; login_id: string; error: string }> = [];

      for (let i = 0; i < rows.length; i++) {
        const item = rows[i] as Record<string, unknown>;
        const rawId = String(item?.login_id ?? '').trim();
        const nama = String(item?.nama ?? '').trim();
        const kelasRaw = String(item?.kelas ?? '').trim();
        const rawPin = item?.pin ? String(item.pin).trim() : '';
        const pin = rawPin || generateRandomPin();

        if (!isValidLoginId(rawId)) {
          errors.push({ baris: i + 1, login_id: rawId || '-', error: 'Login ID harus 3-32 karakter (huruf/angka/._-).' });
          continue;
        }
        if (!nama) {
          errors.push({ baris: i + 1, login_id: rawId, error: 'Nama wajib diisi.' });
          continue;
        }
        if (!isValidPin(pin)) {
          errors.push({ baris: i + 1, login_id: rawId, error: 'PIN harus 6 angka.' });
          continue;
        }

        let kelasId: string | null = null;
        let kelasLabel = '-';
        if (kelasRaw) {
          const matched = kelasByName.get(kelasRaw.toLowerCase());
          if (!matched) {
            errors.push({ baris: i + 1, login_id: rawId, error: `Kelas "${kelasRaw}" tidak ditemukan.` });
            continue;
          }
          kelasId = matched.id;
          kelasLabel = matched.nama;
        }

        const loginId = rawId.toLowerCase();
        const { data: authCreated, error: authErr } = await admin.auth.admin.createUser({
          email: internalEmail(loginId),
          password: pin,
          email_confirm: true,
        });

        if (authErr || !authCreated.user) {
          errors.push({ baris: i + 1, login_id: loginId, error: authErr?.message ?? 'Gagal membuat akun auth.' });
          continue;
        }

        const { error: pErr } = await admin.from('pengguna').insert({
          auth_user_id: authCreated.user.id,
          login_id: loginId,
          nama,
          peran: 'siswa',
          kelas_id: kelasId,
          wajib_ganti_pin: true,
        });

        if (pErr) {
          await admin.auth.admin.deleteUser(authCreated.user.id);
          errors.push({ baris: i + 1, login_id: loginId, error: pErr.message });
          continue;
        }

        created.push({ login_id: loginId, nama, kelas: kelasLabel, pin_sementara: pin });
      }

      if (created.length > 0) {
        await admin.from('cbt_log').insert({
          pelaku_id: adminUser.id,
          aksi: 'admin_import_siswa',
          detail: { berhasil: created.length, gagal: errors.length },
        });
      }

      return jsonResponse({ created, errors });
    }

    return jsonResponse({ error: 'Aksi tidak dikenal.' }, 400);
  } catch {
    return jsonResponse({ error: 'Permintaan tidak valid.' }, 400);
  }
});
