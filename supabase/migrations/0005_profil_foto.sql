-- Tahap 8: Tambahan foto profil pengguna pada tabel pengguna & bucket cbt-media

alter table public.pengguna
  add column if not exists foto_path text null;

-- Kebijakan Storage untuk folder profil/<pengguna_id>/...
create policy "media_profil_insert" on storage.objects
  for insert
  with check (
    bucket_id = 'cbt-media'
    and (storage.foldername(name))[1] = 'profil'
    and (storage.foldername(name))[2] = public.cbt_current_pengguna_id()::text
  );

create policy "media_profil_select" on storage.objects
  for select
  using (
    bucket_id = 'cbt-media'
    and (storage.foldername(name))[1] = 'profil'
  );
