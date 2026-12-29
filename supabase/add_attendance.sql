-- Attendance: selfie clock in / clock out on the shop's device.
-- NOT YET RUN ON THE LIVE DATABASE. Only adds new things; nothing existing is changed.
-- Safe to run more than once. Run after add_co_admin_role.sql.

create table if not exists public.flower_attendance_people (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  branch_id text not null references public.flower_branches(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.flower_attendance_records (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.flower_attendance_people(id) on delete restrict,
  branch_id text not null references public.flower_branches(id),
  work_date date not null,
  time_in timestamptz not null default now(),
  time_out timestamptz,
  selfie_in text not null default '',
  selfie_out text not null default '',
  constraint flower_attendance_one_per_day unique (person_id, work_date),
  constraint flower_attendance_out_after_in check (time_out is null or time_out >= time_in)
);

create index if not exists idx_flower_attendance_records_date
  on public.flower_attendance_records(work_date, branch_id);

alter table public.flower_attendance_people enable row level security;
alter table public.flower_attendance_records enable row level security;

-- Admin and co-admin manage the list; a branch sees only its own people.
drop policy if exists "flower_attendance_people_admin" on public.flower_attendance_people;
create policy "flower_attendance_people_admin"
  on public.flower_attendance_people for all to authenticated
  using (public.flower_is_admin()) with check (public.flower_is_admin());

drop policy if exists "flower_attendance_people_branch_read" on public.flower_attendance_people;
create policy "flower_attendance_people_branch_read"
  on public.flower_attendance_people for select to authenticated
  using (public.flower_current_role() = 'staff' and branch_id = public.flower_current_branch_id());

-- Branches see only today and yesterday (for shifts past midnight). Nobody writes times
-- directly: clocking goes through the function below, which uses the server's clock.
drop policy if exists "flower_attendance_records_read" on public.flower_attendance_records;
create policy "flower_attendance_records_read"
  on public.flower_attendance_records for select to authenticated
  using (
    public.flower_is_admin()
    or (
      public.flower_current_role() = 'staff'
      and branch_id = public.flower_current_branch_id()
      and work_date >= (now() at time zone 'Asia/Manila')::date - 1
    )
  );

drop policy if exists "flower_attendance_records_admin_delete" on public.flower_attendance_records;
create policy "flower_attendance_records_admin_delete"
  on public.flower_attendance_records for delete to authenticated
  using (public.flower_is_admin());

create or replace function public.flower_attendance_clock(
  p_person_id uuid,
  p_action text,
  p_selfie_path text
)
returns public.flower_attendance_records
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.flower_current_role();
  v_person public.flower_attendance_people;
  v_row public.flower_attendance_records;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if v_role is null or v_role not in ('staff', 'admin', 'co_admin') then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;

  select * into v_person from public.flower_attendance_people where id = p_person_id and is_active;
  if not found or (v_role = 'staff' and v_person.branch_id is distinct from public.flower_current_branch_id()) then
    raise exception 'This name is not on your branch''s list.' using errcode = '42501';
  end if;

  if coalesce(p_selfie_path, '') not like v_person.branch_id || '/' || v_person.id::text || '/%' then
    raise exception 'A selfie is needed to clock in or out.';
  end if;

  if p_action = 'in' then
    insert into public.flower_attendance_records (person_id, branch_id, work_date, selfie_in)
    values (v_person.id, v_person.branch_id, v_today, p_selfie_path)
    on conflict (person_id, work_date) do nothing
    returning * into v_row;
    if v_row.id is null then
      raise exception '% already clocked in today.', v_person.name;
    end if;
  elsif p_action = 'out' then
    -- Today's day first; otherwise a shift that ran past midnight.
    select * into v_row
    from public.flower_attendance_records
    where person_id = v_person.id
      and (work_date = v_today or time_in > now() - interval '16 hours')
    order by work_date desc
    limit 1
    for update;
    if not found then
      raise exception '% has not clocked in yet.', v_person.name;
    end if;
    if v_row.time_out is not null then
      raise exception '% already clocked out.', v_person.name;
    end if;
    update public.flower_attendance_records
    set time_out = now(), selfie_out = p_selfie_path
    where id = v_row.id
    returning * into v_row;
  else
    raise exception 'Unknown action.';
  end if;

  return v_row;
end;
$$;

-- For a wrong tap on OUT.
create or replace function public.flower_attendance_undo_out(p_record_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.flower_is_admin() then
    raise exception 'Only admins can change attendance.' using errcode = '42501';
  end if;
  update public.flower_attendance_records set time_out = null, selfie_out = '' where id = p_record_id;
end;
$$;

revoke all on function public.flower_attendance_clock(uuid, text, text) from public, anon;
revoke all on function public.flower_attendance_undo_out(uuid) from public, anon;
grant execute on function public.flower_attendance_clock(uuid, text, text) to authenticated;
grant execute on function public.flower_attendance_undo_out(uuid) to authenticated;
revoke insert, update on public.flower_attendance_records from anon, authenticated;

-- Selfies are private: only admin and co-admin can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attendance-selfies', 'attendance-selfies', false, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "flower_attendance_selfies_insert" on storage.objects;
create policy "flower_attendance_selfies_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attendance-selfies'
    and (
      public.flower_is_admin()
      or (
        public.flower_current_role() = 'staff'
        and split_part(name, '/', 1) = public.flower_current_branch_id()
      )
    )
  );

drop policy if exists "flower_attendance_selfies_admin_read" on storage.objects;
create policy "flower_attendance_selfies_admin_read"
  on storage.objects for select to authenticated
  using (bucket_id = 'attendance-selfies' and public.flower_is_admin());

drop policy if exists "flower_attendance_selfies_admin_delete" on storage.objects;
create policy "flower_attendance_selfies_admin_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'attendance-selfies' and public.flower_is_admin());
