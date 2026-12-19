-- Daily count confirmation: an admin / co-admin checks each branch's count and confirms it.
-- Staff reports stay locked until today's count is confirmed. An admin can also send a count
-- back so the branch can recount and submit again. Additive only.

alter table public.flower_daily_inventory_counts
  add column if not exists confirmed_by_id text,
  add column if not exists confirmed_by_name text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists sent_back_by_name text,
  add column if not exists sent_back_at timestamptz;
