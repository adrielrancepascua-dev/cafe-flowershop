-- Order photo cleanup (agreed with the shop):
-- photos of an order are removed once the order is finished (picked up,
-- delivered or completed) AND it has been at least 30 days since it was
-- finished. Orders that are not finished keep their photos, however old
-- the files are (e.g. orders scheduled far ahead).
--
-- "Finished at" is taken conservatively as the latest of: the scheduled
-- pickup/delivery time, the last photo uploaded for the order, and the last
-- content edit. Only the photo files and the links to them are touched
-- (links become 'expired');
-- nothing else on the order changes.
--
-- Files themselves must be deleted through the Storage API (direct deletes
-- on storage.objects are blocked), which /api/cleanup-order-photos does.

create or replace function public.flower_order_photos_due_for_cleanup(
  p_min_age interval default interval '30 days',
  p_limit integer default 1000
)
returns table (order_id text, object_name text, bytes bigint)
language sql
stable
security definer
set search_path = public, storage
as $$
  with files as (
    select
      o.name,
      split_part(o.name, '/', 1) as order_id,
      coalesce((o.metadata ->> 'size')::bigint, 0) as bytes,
      o.created_at
    from storage.objects o
    where o.bucket_id = 'order-attachments'
  ),
  per_order as (
    select f.order_id, max(f.created_at) as last_upload
    from files f
    group by f.order_id
  )
  select f.order_id, f.name, f.bytes
  from files f
  join per_order p on p.order_id = f.order_id
  join public.flower_orders fo on fo.id = f.order_id
  where fo.status in ('picked_up', 'delivered', 'completed')
    and greatest(fo.scheduled_for, p.last_upload, coalesce(fo.content_edited_at, fo.scheduled_for))
        < now() - p_min_age
  order by f.name
  limit greatest(1, least(p_limit, 5000));
$$;

-- After the files are gone, mark only the links that point at files which no
-- longer exist as 'expired' (the same marker earlier cleanups used), so the
-- back office does not try to load a missing image.
create or replace function public.flower_order_clear_missing_photo_links(p_order_ids text[])
returns integer
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_count integer;
begin
  with missing as (
    select fo.id,
      case when fo.photo_inspo_data_url like '%/order-attachments/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'order-attachments'
          and o.name = split_part(fo.photo_inspo_data_url, '/order-attachments/', 2)) then true else false end as c1,
      case when fo.proof_dp_data_url like '%/order-attachments/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'order-attachments'
          and o.name = split_part(fo.proof_dp_data_url, '/order-attachments/', 2)) then true else false end as c2,
      case when fo.proof_balance_data_url like '%/order-attachments/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'order-attachments'
          and o.name = split_part(fo.proof_balance_data_url, '/order-attachments/', 2)) then true else false end as c3,
      case when fo.order_form_ss_data_url like '%/order-attachments/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'order-attachments'
          and o.name = split_part(fo.order_form_ss_data_url, '/order-attachments/', 2)) then true else false end as c4,
      case when fo.ready_photo_data_url like '%/order-attachments/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'order-attachments'
          and o.name = split_part(fo.ready_photo_data_url, '/order-attachments/', 2)) then true else false end as c5
    from public.flower_orders fo
    where fo.id = any(p_order_ids)
      and fo.status in ('picked_up', 'delivered', 'completed')
  )
  update public.flower_orders fo set
    photo_inspo_data_url = case when m.c1 then 'expired' else fo.photo_inspo_data_url end,
    proof_dp_data_url = case when m.c2 then 'expired' else fo.proof_dp_data_url end,
    proof_balance_data_url = case when m.c3 then 'expired' else fo.proof_balance_data_url end,
    order_form_ss_data_url = case when m.c4 then 'expired' else fo.order_form_ss_data_url end,
    ready_photo_data_url = case when m.c5 then 'expired' else fo.ready_photo_data_url end
  from missing m
  where fo.id = m.id and (m.c1 or m.c2 or m.c3 or m.c4 or m.c5);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.flower_order_photos_due_for_cleanup(interval, integer) from public, anon, authenticated;
revoke all on function public.flower_order_clear_missing_photo_links(text[]) from public, anon, authenticated;
grant execute on function public.flower_order_photos_due_for_cleanup(interval, integer) to service_role;
grant execute on function public.flower_order_clear_missing_photo_links(text[]) to service_role;
