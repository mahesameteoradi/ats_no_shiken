-- Tahap 1: Fondasi (kelas, pengguna, cbt_log, fungsi bantu RLS)

create extension if not exists pgcrypto;

-- 1. Tabel kelas
create table if not exists public.kelas (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  keterangan text not null default '',
  guru_id uuid null,
  aktif boolean not null default true,
  dibuat_pada timestamptz not null default now()
);

-- 2. Tabel pengguna (satu akun satu peran)
create table if not exists public.pengguna (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  login_id text not null unique,
  nama text not null,
  peran text not null check (peran in ('siswa', 'guru', 'admin')),
  kelas_id uuid null references public.kelas(id) on delete set null,
  aktif boolean not null default true,
  wajib_ganti_pin boolean not null default true,
  gagal_login integer not null default 0,
  terkunci_hingga timestamptz null,
  sesi_berakhir_pada timestamptz null,
  dibuat_pada timestamptz not null default now(),
  constraint login_id_format check (login_id ~ '^[a-zA-Z0-9._-]{3,32}$')
);

alter table public.kelas
  add constraint kelas_guru_id_fkey
  foreign key (guru_id) references public.pengguna(id) on delete set null;

create index if not exists idx_pengguna_peran on public.pengguna(peran);
create index if not exists idx_pengguna_kelas on public.pengguna(kelas_id);

-- 3. Tabel cbt_log
create table if not exists public.cbt_log (
  id uuid primary key default gen_random_uuid(),
  waktu timestamptz not null default now(),
  pelaku_id uuid null references public.pengguna(id) on delete set null,
  target_peserta_id uuid null,
  ujian_id uuid null,
  aksi text not null,
  penyebab text null,
  alasan text null,
  detail jsonb not null default '{}'::jsonb
);

create index if not exists idx_cbt_log_waktu on public.cbt_log(waktu desc);
create index if not exists idx_cbt_log_aksi on public.cbt_log(aksi);

-- 4. Fungsi bantu RLS (SECURITY DEFINER untuk mencegah rekursi)
create or replace function public.cbt_current_pengguna_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.pengguna
  where auth_user_id = auth.uid()
    and aktif = true
  limit 1;
$$;

create or replace function public.cbt_current_peran()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select peran
  from public.pengguna
  where auth_user_id = auth.uid()
    and aktif = true
  limit 1;
$$;

create or replace function public.cbt_current_kelas_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select kelas_id
  from public.pengguna
  where auth_user_id = auth.uid()
    and aktif = true
  limit 1;
$$;

-- 5. Aktifkan RLS di semua tabel
alter table public.kelas enable row level security;
alter table public.pengguna enable row level security;
alter table public.cbt_log enable row level security;

-- Kebijakan RLS: kelas
create policy "kelas_admin_all" on public.kelas
  for all
  using (public.cbt_current_peran() = 'admin')
  with check (public.cbt_current_peran() = 'admin');

create policy "kelas_guru_select" on public.kelas
  for select
  using (
    public.cbt_current_peran() = 'guru'
    and guru_id = public.cbt_current_pengguna_id()
  );

create policy "kelas_siswa_select" on public.kelas
  for select
  using (
    public.cbt_current_peran() = 'siswa'
    and id = public.cbt_current_kelas_id()
  );

-- Kebijakan RLS: pengguna
create policy "pengguna_admin_all" on public.pengguna
  for all
  using (public.cbt_current_peran() = 'admin')
  with check (public.cbt_current_peran() = 'admin');

create policy "pengguna_self_select" on public.pengguna
  for select
  using (auth_user_id = auth.uid());

create policy "pengguna_guru_select_siswa_kelas" on public.pengguna
  for select
  using (
    public.cbt_current_peran() = 'guru'
    and peran = 'siswa'
    and kelas_id in (
      select id from public.kelas where guru_id = public.cbt_current_pengguna_id()
    )
  );

-- Kebijakan RLS: cbt_log
create policy "log_admin_select" on public.cbt_log
  for select
  using (public.cbt_current_peran() = 'admin');

create policy "log_guru_select_own" on public.cbt_log
  for select
  using (
    public.cbt_current_peran() = 'guru'
    and pelaku_id = public.cbt_current_pengguna_id()
  );
