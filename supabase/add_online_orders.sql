-- ════════════════════════════════════════════════════════════════════════════
--  Papers & Petals — Online pre-orders (customer site + back office screens)
--  Run in the Supabase SQL editor AFTER the existing back-office migrations.
--  Safe to re-run. The same file lives in both repositories.
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ── Settings (one row per season / event) ──────────────────────────────────
create table if not exists public.flower_online_settings (
  id text primary key default 'current',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by_name text not null default ''
);

insert into public.flower_online_settings (id) values ('current')
on conflict (id) do nothing;

-- ── Orders ────────────────────────────────────────────────────────────────
create table if not exists public.flower_online_orders (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  reference text not null unique,
  event_key text not null default '',
  branch_id text not null references public.flower_branches(id),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'payment_submitted', 'paid', 'expired', 'cancelled')),
  fulfillment text not null check (fulfillment in ('pickup', 'delivery')),
  fulfillment_date date not null,
  preferred_time text not null default '',

  customer_name text not null,
  customer_email text not null,
  customer_mobile text not null,
  recipient_name text not null default '',
  recipient_mobile text not null default '',
  delivery_address text not null default '',
  delivery_landmark text not null default '',
  delivery_lat double precision,
  delivery_lng double precision,
  card_message text not null default '',
  notes text not null default '',

  lines jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null check (subtotal >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  total numeric(12,2) not null check (total >= 0),
  downpayment_percent integer not null default 50 check (downpayment_percent between 1 and 100),
  downpayment_amount numeric(12,2) not null default 0 check (downpayment_amount >= 0),

  payment_deadline timestamptz,
  payment_proof_path text not null default '',
  payment_submitted_at timestamptz,
  payment_reject_reason text not null default '',

  confirmed_at timestamptz,
  confirmed_by_name text not null default '',
  paid_at timestamptz,
  verified_by_name text not null default '',
  out_for_delivery_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text not null default '',
  expired_at timestamptz,
  staff_note text not null default '',
  -- Who made the latest change and why; copied into the audit trail by the trigger.
  last_actor text not null default '',
  last_note text not null default '',

  -- Filled when payment is verified: the regular back-office order this became.
  back_office_order_id text references public.flower_orders(id) on delete set null,

  client_ip_hash text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists flower_online_orders_branch_status_idx
  on public.flower_online_orders (branch_id, status, created_at desc);
create index if not exists flower_online_orders_slots_idx
  on public.flower_online_orders (branch_id, fulfillment_date) where status = 'paid';
create index if not exists flower_online_orders_deadline_idx
  on public.flower_online_orders (payment_deadline) where status = 'confirmed';
create index if not exists flower_online_orders_ip_idx
  on public.flower_online_orders (client_ip_hash, created_at desc);
create index if not exists flower_online_orders_email_idx
  on public.flower_online_orders (customer_email, created_at desc);

-- Audit trail of every status change (who / when / why).
create table if not exists public.flower_online_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.flower_online_orders(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists flower_online_order_events_order_idx
  on public.flower_online_order_events (order_id, created_at);

-- ── State machine guard: illegal jumps are refused by the database itself ──
create or replace function public.flower_online_orders_transition_guard()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();

  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('confirmed', 'cancelled')) or
      (old.status = 'confirmed' and new.status in ('payment_submitted', 'expired', 'cancelled')) or
      (old.status = 'payment_submitted' and new.status in ('paid', 'confirmed', 'cancelled')) or
      (old.status = 'paid' and new.status = 'cancelled') or
      (old.status = 'expired' and new.status in ('confirmed', 'cancelled'))
    ) then
      raise exception 'Order % cannot move from % to %.', old.reference, old.status, new.status;
    end if;

    insert into public.flower_online_order_events (order_id, from_status, to_status, actor, note)
    values (
      new.id,
      old.status,
      new.status,
      coalesce(nullif(new.last_actor, ''), 'system'),
      coalesce(new.last_note, '')
    );
  end if;

  return new;
end;
$$;

drop trigger if exists flower_online_orders_transition_guard on public.flower_online_orders;
create trigger flower_online_orders_transition_guard
  before update on public.flower_online_orders
  for each row execute function public.flower_online_orders_transition_guard();

create or replace function public.flower_online_orders_log_insert()
returns trigger
language plpgsql
as $$
begin
  insert into public.flower_online_order_events (order_id, from_status, to_status, actor, note)
  values (new.id, null, new.status, 'customer', 'Order placed online');
  return new;
end;
$$;

drop trigger if exists flower_online_orders_log_insert on public.flower_online_orders;
create trigger flower_online_orders_log_insert
  after insert on public.flower_online_orders
  for each row execute function public.flower_online_orders_log_insert();

-- ── Expire unpaid confirmed orders past their deadline ─────────────────────
create or replace function public.flower_online_expire_overdue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  update public.flower_online_orders
  set status = 'expired', expired_at = now(),
      last_actor = 'system', last_note = 'Downpayment deadline passed'
  where status = 'confirmed'
    and payment_deadline is not null
    and payment_deadline < now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.flower_online_expire_overdue() from public;
grant execute on function public.flower_online_expire_overdue() to authenticated, service_role;

-- ── Booked (paid) slots per branch/day — the only thing that holds capacity ─
create or replace function public.flower_online_booked_counts(p_event_key text)
returns table (branch_id text, fulfillment_date date, booked bigint)
language sql
stable
security definer
set search_path = public
as $$
  select o.branch_id, o.fulfillment_date, count(*)::bigint
  from public.flower_online_orders o
  where o.status = 'paid' and o.event_key = p_event_key
  group by o.branch_id, o.fulfillment_date;
$$;

revoke all on function public.flower_online_booked_counts(text) from public;
grant execute on function public.flower_online_booked_counts(text) to authenticated, service_role;

-- ── Row level security ─────────────────────────────────────────────────────
-- Customers NEVER talk to these tables directly: the customer site's server
-- functions use the service role and look orders up by their secret token.
-- Staff read/update through the back office (branch-scoped for staff).
alter table public.flower_online_settings enable row level security;
alter table public.flower_online_orders enable row level security;
alter table public.flower_online_order_events enable row level security;

drop policy if exists "flower_online_settings_read" on public.flower_online_settings;
create policy "flower_online_settings_read"
  on public.flower_online_settings for select
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin', 'co_admin'));

drop policy if exists "flower_online_settings_admin_write" on public.flower_online_settings;
create policy "flower_online_settings_admin_write"
  on public.flower_online_settings for update
  to authenticated
  using (public.flower_current_role() in ('admin', 'co_admin'))
  with check (public.flower_current_role() in ('admin', 'co_admin'));

drop policy if exists "flower_online_orders_staff_read" on public.flower_online_orders;
create policy "flower_online_orders_staff_read"
  on public.flower_online_orders for select
  to authenticated
  using (
    public.flower_current_role() in ('admin', 'co_admin')
    or (
      public.flower_current_role() = 'staff'
      and branch_id = public.flower_current_branch_id()
    )
  );

-- Status changes go through the back office API (/api/online-order-action),
-- which uses the service role, so no update policy is granted to clients.

drop policy if exists "flower_online_order_events_staff_read" on public.flower_online_order_events;
create policy "flower_online_order_events_staff_read"
  on public.flower_online_order_events for select
  to authenticated
  using (
    exists (
      select 1 from public.flower_online_orders o
      where o.id = order_id
        and (
          public.flower_current_role() in ('admin', 'co_admin')
          or (public.flower_current_role() = 'staff' and o.branch_id = public.flower_current_branch_id())
        )
    )
  );

-- ── Private bucket for payment screenshots ─────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('online-order-payments', 'online-order-payments', false, 6291456,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Staff may view (signed URLs); only the server (service role) uploads.
drop policy if exists "flower_online_payments_staff_read" on storage.objects;
create policy "flower_online_payments_staff_read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'online-order-payments'
    and public.flower_current_role() in ('staff', 'admin', 'co_admin')
  );

-- Optional: if pg_cron is enabled, expire overdue orders every 15 minutes.
-- select cron.schedule('flower-online-expire', '*/15 * * * *', $$select public.flower_online_expire_overdue();$$);
