-- Track whether a staff expense was paid from cash or GCash.
-- GCash expenses should not reduce expected cash on hand on Reports.

alter table public.flower_staff_expenses
  add column if not exists payment_mode text not null default 'cash'
    check (payment_mode in ('cash', 'gcash'));

-- Owner admins and co-admins can access all expenses; staff are limited to
-- expense rows for their assigned branch.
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
