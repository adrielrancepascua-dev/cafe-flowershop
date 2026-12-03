-- Papers & Petals — Flowers v2 schema (Supabase)
-- Run in Supabase SQL editor when connecting production auth/storage.

create table if not exists public.flower_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null,
  role text not null check (role in ('staff', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.flower_branches (
  id text primary key,
  name text not null,
  is_active boolean not null default true
);

insert into public.flower_branches (id, name, is_active) values
  ('branch-dagupan', 'Dagupan', true),
  ('branch-san-carlos', 'San Carlos', true),
  ('branch-urdaneta', 'Urdaneta', true)
on conflict (id) do update set name = excluded.name;

alter table public.flower_profiles
  add column if not exists branch_id text references public.flower_branches(id);

create table if not exists public.flower_products (
  id text primary key,
  name text not null,
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.flower_orders (
  id text primary key,
  branch_id text not null references public.flower_branches(id),
  receiver text not null,
  customer_social text not null,
  scheduled_for timestamptz not null,
  status text not null,
  claim_mode text not null check (claim_mode in ('pickup', 'delivery', 'walk_in')),
  wrapper_color text not null default '',
  greeting_card text not null default '',
  special_instructions text not null default '',
  downpayment numeric(12,2) not null default 0,
  payment_reference text not null default '',
  total_amount numeric(12,2) not null check (total_amount >= 0),
  balance numeric(12,2) not null default 0,
  notes text not null default '',
  photo_inspo_data_url text not null default '',
  proof_dp_data_url text not null default '',
  order_form_ss_data_url text not null default '',
  ready_photo_data_url text not null default '',
  created_by_id text not null,
  created_by_name text not null,
  inventory_deducted boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.flower_order_items (
  id bigint generated always as identity primary key,
  order_id text not null references public.flower_orders(id) on delete cascade,
  product_id text not null references public.flower_products(id),
  item_name text not null,
  quantity integer not null check (quantity > 0)
);

create table if not exists public.flower_inventory_stock (
  branch_id text not null references public.flower_branches(id),
  product_id text not null references public.flower_products(id),
  on_hand integer not null default 0,
  updated_at timestamptz,
  primary key (branch_id, product_id)
);

create table if not exists public.flower_inventory_movements (
  id bigint generated always as identity primary key,
  branch_id text not null references public.flower_branches(id),
  product_id text not null references public.flower_products(id),
  movement_type text not null,
  quantity integer not null check (quantity > 0),
  previous_on_hand integer not null,
  new_on_hand integer not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.flower_staff_expenses (
  id text primary key,
  staff_id text not null,
  staff_name text not null,
  branch_id text not null references public.flower_branches(id),
  amount numeric(12,2) not null check (amount >= 0),
  description text not null,
  expense_date date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.flower_supplier_costs (
  id text primary key,
  branch_id text not null references public.flower_branches(id),
  product_id text references public.flower_products(id),
  amount numeric(12,2) not null check (amount >= 0),
  description text not null,
  cost_date date not null,
  created_by_id text not null,
  created_by_name text not null,
  created_at timestamptz not null default now()
);

alter table public.flower_profiles enable row level security;
alter table public.flower_branches enable row level security;
alter table public.flower_orders enable row level security;
alter table public.flower_order_items enable row level security;
alter table public.flower_products enable row level security;
alter table public.flower_inventory_stock enable row level security;
alter table public.flower_inventory_movements enable row level security;
alter table public.flower_staff_expenses enable row level security;
alter table public.flower_supplier_costs enable row level security;

-- Helper: current user's flower role (null if no profile)
create or replace function public.flower_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.flower_profiles where id = auth.uid();
$$;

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

-- Profiles: users read their own row; admins read all profiles
create policy "flower_profiles_select_own"
  on public.flower_profiles for select
  to authenticated
  using (id = auth.uid());

create policy "flower_profiles_select_admin"
  on public.flower_profiles for select
  to authenticated
  using (public.flower_current_role() = 'admin');

create policy "flower_branches_read"
  on public.flower_branches for select
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'));

-- Operational tables: any authenticated user with a flower profile
create policy "flower_orders_access"
  on public.flower_orders for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

create policy "flower_order_items_access"
  on public.flower_order_items for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

create policy "flower_products_access"
  on public.flower_products for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

create policy "flower_inventory_stock_access"
  on public.flower_inventory_stock for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

create policy "flower_inventory_movements_access"
  on public.flower_inventory_movements for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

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

create policy "flower_supplier_costs_access"
  on public.flower_supplier_costs for all
  to authenticated
  using (public.flower_current_role() in ('staff', 'admin'))
  with check (public.flower_current_role() in ('staff', 'admin'));

-- Order photo attachments (public bucket; writes require auth)
insert into storage.buckets (id, name, public)
values ('order-attachments', 'order-attachments', true)
on conflict (id) do update set public = excluded.public;

create policy "flower_order_attachments_select"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'order-attachments');

create policy "flower_order_attachments_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'order-attachments');

create policy "flower_order_attachments_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'order-attachments');

create policy "flower_order_attachments_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'order-attachments')
  with check (bucket_id = 'order-attachments');
