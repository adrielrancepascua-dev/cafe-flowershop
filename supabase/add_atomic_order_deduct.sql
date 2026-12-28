-- Deduct a finished order's stock and mark it deducted in ONE transaction.
-- Run after add_inventory_movement_actor.sql.
--
-- Why: the app used to set inventory_deducted = true first and then remove each
-- product in separate requests. If the phone lost signal or the app closed in
-- between, the order stayed "deducted" with no stock removed, and nothing
-- retried it.
--
-- Returns true when this call marked the order as deducted.

create or replace function public.flower_deduct_order(p_order_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_order record;
  v_line record;
  v_receiver text;
begin
  v_role := public.flower_current_role();
  if v_role is null or v_role not in ('staff', 'admin', 'co_admin') then
    raise exception 'Unauthorized inventory update.' using errcode = '42501';
  end if;

  -- Row lock: a second device calling at the same time waits, then sees the flag.
  select id, branch_id, receiver, status, inventory_deducted
    into v_order
  from public.flower_orders
  where id = p_order_id
  for update;

  if not found
    or v_order.inventory_deducted
    or v_order.status not in ('picked_up', 'delivered', 'completed') then
    return false;
  end if;

  v_receiver := coalesce(nullif(trim(v_order.receiver), ''), 'Unknown');

  -- Only what is still missing: ordered minus what this order already removed.
  for v_line in
    select need.product_id, need.quantity - greatest(coalesce(done.net, 0), 0) as remaining
    from (
      select i.product_id, sum(i.quantity)::integer as quantity
      from public.flower_order_items i
      where i.order_id = p_order_id and coalesce(i.product_id, '') <> '' and i.quantity > 0
      group by i.product_id
    ) need
    left join (
      select m.product_id,
        sum(case
          when m.movement_type in ('order_deduct', 'stock_out', 'out') then m.quantity
          when m.movement_type in ('stock_in', 'in') then -m.quantity
          else 0
        end)::integer as net
      from public.flower_inventory_movements m
      where m.branch_id = v_order.branch_id and m.note like 'Order ' || p_order_id || ' %'
      group by m.product_id
    ) done on done.product_id = need.product_id
    order by need.product_id
  loop
    if v_line.remaining > 0 then
      perform public.adjust_flower_stock(
        v_order.branch_id,
        v_line.product_id,
        -v_line.remaining,
        'order_deduct',
        'Order ' || p_order_id || ' · ' || v_receiver || ' · day-close deduct',
        true
      );
    end if;
  end loop;

  update public.flower_orders set inventory_deducted = true where id = p_order_id;
  return true;
end;
$$;

revoke all on function public.flower_deduct_order(text) from public, anon;
grant execute on function public.flower_deduct_order(text) to authenticated;
