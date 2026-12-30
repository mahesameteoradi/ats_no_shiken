-- Tahap 9: Persetujuan (ACC) guru sebelum siswa dapat melihat hasil ujian

alter table public.cbt_ujian
  add column if not exists hasil_dibuka boolean not null default false;
