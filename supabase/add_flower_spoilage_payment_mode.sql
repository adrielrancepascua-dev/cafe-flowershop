-- Spoilage: wilted flowers written off at ₱0 (run in Supabase SQL editor; safe to re-run).
-- Stock is still deducted and the flower cost counts in COGS, but nothing is added to sales.
-- Only admin and co-admin may record it (requires add_co_admin_role.sql for flower_is_admin()).

alter table public.flower_orders
  drop constraint if exists flower_orders_payment_mode_check;

alter table public.flower_orders
  add constraint flower_orders_payment_mode_check
  check (
    payment_mode in (
      'cash',
      'gcash',
      'metrobank',
      'metrobank_card',
      'bpi',
      'eastwest',
      'bank',
      'spoilage'
    )
  );

create or replace function public.flower_orders_spoilage_admin_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.payment_mode = 'spoilage'
     and (tg_op = 'INSERT' or old.payment_mode is distinct from 'spoilage')
     and auth.uid() is not null
     and not public.flower_is_admin() then
    raise exception 'Only the admin and co-admin can record spoilage.';
  end if;

  if new.payment_mode = 'spoilage' and (new.total_amount <> 0 or new.downpayment <> 0) then
    raise exception 'Spoilage entries must be ₱0.';
  end if;

  return new;
end;
$$;

drop trigger if exists flower_orders_spoilage_admin_only on public.flower_orders;
create trigger flower_orders_spoilage_admin_only
  before insert or update of payment_mode, total_amount, downpayment on public.flower_orders
  for each row execute function public.flower_orders_spoilage_admin_only();
