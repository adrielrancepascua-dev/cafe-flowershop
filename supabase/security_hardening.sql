-- Security hardening before the public launch. Changes access rules only: no orders,
-- stock, photos or accounts are changed. Safe to run more than once.

-- 1. Removed/disabled accounts lose access at once, not only on the login screen.
create or replace function public.flower_current_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.flower_profiles where id = auth.uid() and coalesce(is_active, true);
$$;
create or replace function public.flower_current_branch_id()
returns text language sql stable security definer set search_path = public as $$
  select branch_id from public.flower_profiles where id = auth.uid() and coalesce(is_active, true);
$$;

-- 2. Order photos: strangers can't list them, and only real staff can add or replace them.
-- (Photos still open in the back office: a public bucket serves a known link without a policy.)
drop policy if exists "flower_order_attachments_public_read" on storage.objects;
drop policy if exists "flower_order_attachments_select" on storage.objects;
create policy "flower_order_attachments_select" on storage.objects for select to authenticated
  using (bucket_id = 'order-attachments' and public.flower_current_role() in ('staff', 'admin', 'co_admin'));
drop policy if exists "flower_order_attachments_insert" on storage.objects;
create policy "flower_order_attachments_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'order-attachments' and public.flower_current_role() in ('staff', 'admin', 'co_admin'));
drop policy if exists "flower_order_attachments_update" on storage.objects;
create policy "flower_order_attachments_update" on storage.objects for update to authenticated
  using (bucket_id = 'order-attachments' and public.flower_current_role() in ('staff', 'admin', 'co_admin'))
  with check (bucket_id = 'order-attachments' and public.flower_current_role() in ('staff', 'admin', 'co_admin'));

-- 3. Old photo-cleanup functions the app no longer uses: a stranger could call them.
revoke all on function public.mark_order_photos_removed(text[]) from public, anon, authenticated;
revoke all on function public.list_expired_order_attachment_paths(integer) from public, anon, authenticated;

-- 4. Staff can't switch their own account to another branch. (First login uses a function, not this.)
drop policy if exists "flower_profiles_update_own" on public.flower_profiles;

-- 5. Functions that need a login are not callable without one.
revoke execute on function public.adjust_flower_stock(text, text, integer, text, text, boolean) from public, anon;
revoke execute on function public.complete_admin_onboarding() from public, anon;
revoke execute on function public.complete_staff_onboarding(text) from public, anon;
revoke execute on function public.create_flower_staff(text) from public, anon;
revoke execute on function public.delete_flower_staff(uuid) from public, anon;
revoke execute on function public.update_flower_transfer_billing(uuid, numeric, boolean) from public, anon;
revoke execute on function public.flower_online_expire_overdue() from public, anon;
revoke execute on function public.flower_online_booked_counts(text) from public, anon;
grant execute on function public.adjust_flower_stock(text, text, integer, text, text, boolean) to authenticated, service_role;
grant execute on function public.complete_admin_onboarding() to authenticated;
grant execute on function public.complete_staff_onboarding(text) to authenticated;
grant execute on function public.create_flower_staff(text) to authenticated;
grant execute on function public.delete_flower_staff(uuid) to authenticated;
grant execute on function public.update_flower_transfer_billing(uuid, numeric, boolean) to authenticated;
grant execute on function public.flower_online_expire_overdue() to authenticated, service_role;
grant execute on function public.flower_online_booked_counts(text) to authenticated, service_role;
