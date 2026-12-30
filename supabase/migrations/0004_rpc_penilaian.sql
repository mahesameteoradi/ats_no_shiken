-- Tahap 4: RPC Penilaian Server & Auto-Submit Ujian Kadaluarsa

create or replace function public.fn_hitung_nilai_peserta(p_peserta_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ujian_id uuid;
  v_nilai_lulus numeric;
  v_min_bagian jsonb;
  v_skor_total numeric := 0;
  v_skor_bagian jsonb := '{}'::jsonb;
  v_lulus boolean := true;
  v_rec record;
  v_key text;
  v_min_val numeric;
begin
  select p.ujian_id, u.nilai_lulus, u.nilai_min_bagian
  into v_ujian_id, v_nilai_lulus, v_min_bagian
  from public.cbt_peserta p
  join public.cbt_ujian u on u.id = p.ujian_id
  where p.id = p_peserta_id;

  if v_ujian_id is null then
    return jsonb_build_object('error', 'Peserta tidak ditemukan');
  end if;

  for v_rec in
    select
      s.bagian,
      sum(
        case
          when j.opsi_id is not null and j.opsi_id = s.kunci_opsi_id then us.nilai
          else 0
        end
      ) as nilai_bagian
    from public.cbt_ujian_soal us
    join public.cbt_soal s on s.id = us.soal_id
    left join public.cbt_jawaban j on j.peserta_id = p_peserta_id and j.soal_id = us.soal_id
    where us.ujian_id = v_ujian_id
    group by s.bagian
  loop
    v_skor_total := v_skor_total + coalesce(v_rec.nilai_bagian, 0);
    v_skor_bagian := jsonb_set(
      v_skor_bagian,
      array[v_rec.bagian],
      to_jsonb(coalesce(v_rec.nilai_bagian, 0))
    );
  end loop;

  if v_skor_total < coalesce(v_nilai_lulus, 0) then
    v_lulus := false;
  end if;

  if v_min_bagian is not null then
    for v_key, v_min_val in
      select key, (value::text)::numeric
      from jsonb_each(v_min_bagian)
    loop
      if coalesce((v_skor_bagian ->> v_key)::numeric, 0) < v_min_val then
        v_lulus := false;
      end if;
    end loop;
  end if;

  update public.cbt_peserta
  set skor_total = v_skor_total,
      skor_bagian = v_skor_bagian,
      lulus = v_lulus
  where id = p_peserta_id;

  return jsonb_build_object(
    'skor_total', v_skor_total,
    'skor_bagian', v_skor_bagian,
    'lulus', v_lulus
  );
end;
$$;

create or replace function public.fn_tutup_ujian_kadaluarsa(p_ujian_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    select id, batas_waktu
    from public.cbt_peserta
    where status = 'mengerjakan'
      and batas_waktu is not null
      and batas_waktu < now()
      and (p_ujian_id is null or ujian_id = p_ujian_id)
  loop
    update public.cbt_peserta
    set status = 'selesai',
        cara_berakhir = 'waktu_habis',
        selesai_pada = v_row.batas_waktu
    where id = v_row.id
      and status = 'mengerjakan';

    perform public.fn_hitung_nilai_peserta(v_row.id);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;
