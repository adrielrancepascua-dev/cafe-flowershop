-- Limit staff expense access to the signed-in staff member's assigned branch.
-- Admin and co-admin roles retain access across all branches.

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
