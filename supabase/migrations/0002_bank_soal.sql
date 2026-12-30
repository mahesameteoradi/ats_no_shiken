-- Tahap 2: Tabel cbt_soal, RLS, dan bucket Storage privat cbt-media

create table if not exists public.cbt_soal (
  id uuid primary key default gen_random_uuid(),
  jenis text not null check (jenis in ('JFT', 'JLPT')),
  level text null,
  bagian text not null,
  teks_soal text not null,
  gambar_path text null,
  audio_path text null,
  opsi jsonb not null,
  kunci_opsi_id text not null,
  pembahasan text null,
  is_contoh boolean not null default false,
  pembuat_id uuid not null references public.pengguna(id) on delete cascade,
  aktif boolean not null default true,
  dibuat_pada timestamptz not null default now(),
  constraint cbt_soal_jenis_level_check check (
    (jenis = 'JFT' and level is null and bagian in ('huruf_kosakata', 'percakapan_ungkapan', 'menyimak', 'membaca'))
    or
    (jenis = 'JLPT' and level in ('N5', 'N4', 'N3', 'N2', 'N1') and bagian in ('pengetahuan_bahasa', 'membaca', 'menyimak'))
  ),
  constraint cbt_soal_opsi_len_check check (
    jsonb_typeof(opsi) = 'array' and jsonb_array_length(opsi) between 2 and 4
  )
);

create index if not exists idx_cbt_soal_jenis_level on public.cbt_soal(jenis, level, bagian);
create index if not exists idx_cbt_soal_pembuat on public.cbt_soal(pembuat_id);

alter table public.cbt_soal enable row level security;

-- RLS cbt_soal: Siswa TIDAK punya akses SELECT langsung (kunci_opsi_id tetap rahasia)
create policy "soal_admin_select" on public.cbt_soal
  for select
  using (public.cbt_current_peran() = 'admin');

create policy "soal_guru_all_own" on public.cbt_soal
  for all
  using (
    public.cbt_current_peran() = 'guru'
    and pembuat_id = public.cbt_current_pengguna_id()
  )
  with check (
    public.cbt_current_peran() = 'guru'
    and pembuat_id = public.cbt_current_pengguna_id()
  );

-- Bucket Storage privat untuk gambar & audio soal
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cbt-media',
  'cbt-media',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760;

-- Kebijakan Storage: hanya guru pemilik folder soal/<pengguna_id>/... & admin
create policy "media_guru_insert" on storage.objects
  for insert
  with check (
    bucket_id = 'cbt-media'
    and public.cbt_current_peran() in ('guru', 'admin')
    and (storage.foldername(name))[1] = 'soal'
    and (storage.foldername(name))[2] = public.cbt_current_pengguna_id()::text
  );

create policy "media_guru_select" on storage.objects
  for select
  using (
    bucket_id = 'cbt-media'
    and (
      public.cbt_current_peran() = 'admin'
      or (
        public.cbt_current_peran() = 'guru'
        and (storage.foldername(name))[1] = 'soal'
        and (storage.foldername(name))[2] = public.cbt_current_pengguna_id()::text
      )
    )
  );

create policy "media_guru_delete" on storage.objects
  for delete
  using (
    bucket_id = 'cbt-media'
    and (
      public.cbt_current_peran() = 'admin'
      or (
        public.cbt_current_peran() = 'guru'
        and (storage.foldername(name))[1] = 'soal'
        and (storage.foldername(name))[2] = public.cbt_current_pengguna_id()::text
      )
    )
  );
