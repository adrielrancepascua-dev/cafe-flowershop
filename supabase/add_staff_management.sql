-- Staff management: branch assignment, onboarding, admin team controls
-- Run after schema_flowers_v2.sql

alter table public.flower_profiles
  add column if not exists branch_id text references public.flower_branches(id),
  add column if not exists onboarding_completed boolean not null default true,
  add column if not exists is_active boolean not null default true;

create or replace function public.flower_current_branch_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select branch_id from public.flower_profiles where id = auth.uid();
$$;

revoke all on function public.flower_current_branch_id() from public;
grant execute on function public.flower_current_branch_id() to authenticated;

-- Existing accounts are already set up
update public.flower_profiles
set onboarding_completed = true
where onboarding_completed is distinct from true;

-- Staff can only access expense entries assigned to their own branch.
drop policy if exists "flower_staff_expenses_access" on public.flower_staff_expenses;
create policy "flower_staff_expenses_access"
  on public.flower_staff_expenses for all
  to authenticated
  using (
    public.flower_current_role() in ('admin', 'co_admin')
    or (
      public.flower_current_role() = 'staff'
      and branch_id = public.flower_current_branch_id()
    )
  )
  with check (
    public.flower_current_role() in ('admin', 'co_admin')
    or (
      public.flower_current_role() = 'staff'
      and branch_id = public.flower_current_branch_id()
    )
  );

create policy "flower_profiles_update_own"
  on public.flower_profiles for update
  to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.flower_profiles p where p.id = auth.uid())
    and is_active = (select p.is_active from public.flower_profiles p where p.id = auth.uid())
  );

create policy "flower_profiles_update_admin"
  on public.flower_profiles for update
  to authenticated
  using (public.flower_current_role() = 'admin')
  with check (public.flower_current_role() = 'admin');

-- Staff completes first-login setup (branch + mark onboarded)
create or replace function public.complete_staff_onboarding(p_branch_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.flower_current_role() is distinct from 'staff' then
    raise exception 'Only staff accounts can complete onboarding.';
  end if;

  if p_branch_id is null or length(trim(p_branch_id)) = 0 then
    raise exception 'Branch is required.';
  end if;

  if not exists (
    select 1 from public.flower_branches b
    where b.id = p_branch_id and b.is_active = true
  ) then
    raise exception 'Invalid branch.';
  end if;

  update public.flower_profiles
  set
    branch_id = p_branch_id,
    onboarding_completed = true
  where id = auth.uid()
    and onboarding_completed = false;
end;
$$;

grant execute on function public.complete_staff_onboarding(text) to authenticated;

-- Admin completes first-login setup (password only — no branch)
create or replace function public.complete_admin_onboarding()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.flower_current_role() is distinct from 'admin' then
    raise exception 'Only admin accounts can complete admin onboarding.';
  end if;

  update public.flower_profiles
  set onboarding_completed = true
  where id = auth.uid()
    and onboarding_completed = false;
end;
$$;

grant execute on function public.complete_admin_onboarding() to authenticated;
