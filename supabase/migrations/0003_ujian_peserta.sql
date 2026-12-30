-- Tahap 3: Tabel cbt_ujian, cbt_ujian_soal, cbt_peserta, cbt_jawaban, & RLS

create table if not exists public.cbt_ujian (
  id uuid primary key default gen_random_uuid(),
  judul text not null,
  jenis text not null check (jenis in ('JFT', 'JLPT')),
  level text null,
  kelas_id uuid not null references public.kelas(id) on delete restrict,
  guru_id uuid not null references public.pengguna(id) on delete cascade,
  waktu_menit integer not null check (waktu_menit > 0),
  jadwal_buka timestamptz not null,
  jadwal_tutup timestamptz not null,
  token_kode text not null,
  nilai_lulus numeric not null default 0 check (nilai_lulus >= 0),
  nilai_min_bagian jsonb null,
  batas_putar_audio integer not null default 2 check (batas_putar_audio >= 0),
  acak_soal boolean not null default false,
  acak_opsi boolean not null default false,
  tampilkan_pembahasan boolean not null default false,
  aturan_keluar_aktif boolean not null default true,
  status text not null default 'draf' check (status in ('draf', 'terbit', 'ditutup')),
  dibuat_pada timestamptz not null default now(),
  constraint cbt_ujian_jenis_level_check check (
    (jenis = 'JFT' and level is null)
    or
    (jenis = 'JLPT' and level in ('N5', 'N4', 'N3', 'N2', 'N1'))
  ),
  constraint cbt_ujian_jadwal_check check (jadwal_tutup > jadwal_buka)
);

create index if not exists idx_cbt_ujian_guru on public.cbt_ujian(guru_id, jenis);
create index if not exists idx_cbt_ujian_kelas on public.cbt_ujian(kelas_id);

create table if not exists public.cbt_ujian_soal (
  id uuid primary key default gen_random_uuid(),
  ujian_id uuid not null references public.cbt_ujian(id) on delete cascade,
  soal_id uuid not null references public.cbt_soal(id) on delete restrict,
  urutan integer not null check (urutan >= 1),
  nilai numeric not null default 1 check (nilai >= 0),
  unique (ujian_id, soal_id)
);

create index if not exists idx_cbt_ujian_soal_ujian on public.cbt_ujian_soal(ujian_id, urutan);

create table if not exists public.cbt_peserta (
  id uuid primary key default gen_random_uuid(),
  ujian_id uuid not null references public.cbt_ujian(id) on delete cascade,
  siswa_id uuid not null references public.pengguna(id) on delete cascade,
  status text not null default 'belum_mulai' check (status in ('belum_mulai', 'mengerjakan', 'selesai', 'terkunci')),
  cara_berakhir text null check (cara_berakhir in ('selesai', 'waktu_habis', 'keluar')),
  mulai_pada timestamptz null,
  batas_waktu timestamptz null,
  sisa_detik_terkunci integer null,
  selesai_pada timestamptz null,
  urutan_soal jsonb null,
  sesi_perangkat_token text null,
  skor_total numeric null,
  skor_bagian jsonb null,
  lulus boolean null,
  dibuat_pada timestamptz not null default now(),
  unique (ujian_id, siswa_id)
);

create index if not exists idx_cbt_peserta_ujian on public.cbt_peserta(ujian_id, status);
create index if not exists idx_cbt_peserta_siswa on public.cbt_peserta(siswa_id);

create table if not exists public.cbt_jawaban (
  id uuid primary key default gen_random_uuid(),
  peserta_id uuid not null references public.cbt_peserta(id) on delete cascade,
  soal_id uuid not null references public.cbt_soal(id) on delete restrict,
  opsi_id text null,
  ragu_ragu boolean not null default false,
  jumlah_putar_audio integer not null default 0 check (jumlah_putar_audio >= 0),
  diperbarui_pada timestamptz not null default now(),
  unique (peserta_id, soal_id)
);

create index if not exists idx_cbt_jawaban_peserta on public.cbt_jawaban(peserta_id);

-- Lengkapi foreign key pada cbt_log
alter table public.cbt_log
  drop constraint if exists cbt_log_target_peserta_fkey,
  add constraint cbt_log_target_peserta_fkey
    foreign key (target_peserta_id) references public.cbt_peserta(id) on delete set null;

alter table public.cbt_log
  drop constraint if exists cbt_log_ujian_fkey,
  add constraint cbt_log_ujian_fkey
    foreign key (ujian_id) references public.cbt_ujian(id) on delete set null;

-- Aktifkan RLS
alter table public.cbt_ujian enable row level security;
alter table public.cbt_ujian_soal enable row level security;
alter table public.cbt_peserta enable row level security;
alter table public.cbt_jawaban enable row level security;

-- RLS cbt_ujian (siswa tidak punya SELECT langsung agar token_kode tidak bocor)
create policy "ujian_admin_select" on public.cbt_ujian
  for select using (public.cbt_current_peran() = 'admin');

create policy "ujian_admin_update" on public.cbt_ujian
  for update using (public.cbt_current_peran() = 'admin')
  with check (public.cbt_current_peran() = 'admin');

create policy "ujian_guru_all_own" on public.cbt_ujian
  for all
  using (public.cbt_current_peran() = 'guru' and guru_id = public.cbt_current_pengguna_id())
  with check (public.cbt_current_peran() = 'guru' and guru_id = public.cbt_current_pengguna_id());

-- RLS cbt_ujian_soal
create policy "ujian_soal_admin_select" on public.cbt_ujian_soal
  for select using (public.cbt_current_peran() = 'admin');

create policy "ujian_soal_guru_all_own" on public.cbt_ujian_soal
  for all
  using (
    public.cbt_current_peran() = 'guru'
    and ujian_id in (select id from public.cbt_ujian where guru_id = public.cbt_current_pengguna_id())
  )
  with check (
    public.cbt_current_peran() = 'guru'
    and ujian_id in (select id from public.cbt_ujian where guru_id = public.cbt_current_pengguna_id())
  );

-- RLS cbt_peserta
create policy "peserta_admin_select" on public.cbt_peserta
  for select using (public.cbt_current_peran() = 'admin');

create policy "peserta_admin_update" on public.cbt_peserta
  for update using (public.cbt_current_peran() = 'admin')
  with check (public.cbt_current_peran() = 'admin');

create policy "peserta_guru_all_own" on public.cbt_peserta
  for all
  using (
    public.cbt_current_peran() = 'guru'
    and ujian_id in (select id from public.cbt_ujian where guru_id = public.cbt_current_pengguna_id())
  )
  with check (
    public.cbt_current_peran() = 'guru'
    and ujian_id in (select id from public.cbt_ujian where guru_id = public.cbt_current_pengguna_id())
  );

create policy "peserta_siswa_select_own" on public.cbt_peserta
  for select
  using (public.cbt_current_peran() = 'siswa' and siswa_id = public.cbt_current_pengguna_id());

-- RLS cbt_jawaban (siswa hanya SELECT milik sendiri; tulis lewat Edge Function)
create policy "jawaban_admin_select" on public.cbt_jawaban
  for select using (public.cbt_current_peran() = 'admin');

create policy "jawaban_guru_select_own" on public.cbt_jawaban
  for select
  using (
    public.cbt_current_peran() = 'guru'
    and peserta_id in (
      select p.id from public.cbt_peserta p
      join public.cbt_ujian u on u.id = p.ujian_id
      where u.guru_id = public.cbt_current_pengguna_id()
    )
  );

create policy "jawaban_siswa_select_own" on public.cbt_jawaban
  for select
  using (
    public.cbt_current_peran() = 'siswa'
    and peserta_id in (
      select id from public.cbt_peserta where siswa_id = public.cbt_current_pengguna_id()
    )
  );

-- Tambahan RLS cbt_log agar guru bisa melihat log ujian miliknya
create policy "log_guru_select_ujian" on public.cbt_log
  for select
  using (
    public.cbt_current_peran() = 'guru'
    and ujian_id in (select id from public.cbt_ujian where guru_id = public.cbt_current_pengguna_id())
  );
