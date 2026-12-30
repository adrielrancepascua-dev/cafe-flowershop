-- Attendance selfies are deleted after 20 days (agreed with the shop).
-- Names, dates and times are never deleted. Safe to run more than once. Run after add_attendance.sql.

create or replace function public.flower_attendance_selfies_due(p_limit integer default 500)
returns table (object_name text)
language sql
stable
security definer
set search_path = public
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'attendance-selfies'
    and o.created_at < now() - interval '20 days'
  order by o.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

-- Clears the link only when the file is really gone, so the page can say "Photo deleted".
create or replace function public.flower_attendance_clear_missing_selfies()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.flower_attendance_records r
  set selfie_in = case when f.in_gone then '' else r.selfie_in end,
      selfie_out = case when f.out_gone then '' else r.selfie_out end
  from (
    select x.id,
      x.selfie_in <> '' and not exists (
        select 1 from storage.objects o where o.bucket_id = 'attendance-selfies' and o.name = x.selfie_in) as in_gone,
      x.selfie_out <> '' and not exists (
        select 1 from storage.objects o where o.bucket_id = 'attendance-selfies' and o.name = x.selfie_out) as out_gone
    from public.flower_attendance_records x
    where x.time_in < now() - interval '19 days'
      and (x.selfie_in <> '' or x.selfie_out <> '')
  ) f
  where f.id = r.id and (f.in_gone or f.out_gone);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.flower_attendance_selfies_due(integer) from public, anon, authenticated;
revoke all on function public.flower_attendance_clear_missing_selfies() from public, anon, authenticated;
grant execute on function public.flower_attendance_selfies_due(integer) to service_role;
grant execute on function public.flower_attendance_clear_missing_selfies() to service_role;

notify pgrst, 'reload schema';
