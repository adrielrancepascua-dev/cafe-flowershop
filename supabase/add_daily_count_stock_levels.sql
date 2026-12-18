-- Daily count: fillers and some flowers are marked by stock level instead of counted.
-- Run after add_flower_daily_inventory.sql. Additive only: existing count lines keep their numbers.
--
-- stock_level: 'out' (out of stock), 'low' (low in stock), 'well' (well-stocked).
-- Lines recorded by level have actual_count and variance left null.

alter table public.flower_daily_inventory_count_lines
  add column if not exists stock_level text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'flower_daily_inventory_count_lines_stock_level_check'
  ) then
    alter table public.flower_daily_inventory_count_lines
      add constraint flower_daily_inventory_count_lines_stock_level_check
      check (stock_level is null or stock_level in ('out', 'low', 'well'));
  end if;
end $$;

alter table public.flower_daily_inventory_count_lines
  alter column actual_count drop not null,
  alter column variance drop not null;

-- Every line has either a number or a stock level.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'flower_daily_inventory_count_lines_count_or_level_check'
  ) then
    alter table public.flower_daily_inventory_count_lines
      add constraint flower_daily_inventory_count_lines_count_or_level_check
      check (
        (stock_level is null and actual_count is not null and variance is not null)
        or (stock_level is not null and actual_count is null and variance is null)
      );
  end if;
end $$;
