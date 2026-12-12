import { requireSupabaseAuthSession } from '../../../lib/auth/flower-auth.service';
import { getSupabaseClient } from '../../../lib/supabase/client';
import type {
  OnlineOrder,
  OnlineOrderActionInput,
  OnlineOrderActionResult,
  OnlineOrderEvent,
  OnlineOrderStatus,
  OnlineShopSettings,
} from '../../../modules/flowers/shared/types/flower-online-order';

const PAYMENT_BUCKET = 'online-order-payments';

const LIST_SELECT = `
  id, token, reference, event_key, branch_id, status, fulfillment, fulfillment_date, preferred_time,
  customer_name, customer_email, customer_mobile, recipient_name, recipient_mobile,
  delivery_address, delivery_landmark, delivery_lat, delivery_lng, card_message, notes,
  lines, subtotal, delivery_fee, total, downpayment_percent, downpayment_amount,
  payment_deadline, payment_proof_path, payment_submitted_at, payment_reject_reason,
  confirmed_at, confirmed_by_name, paid_at, verified_by_name, out_for_delivery_at,
  cancelled_at, cancel_reason, expired_at, staff_note, back_office_order_id, created_at, updated_at,
  flower_branches ( name )
`;

async function client() {
  await requireSupabaseAuthSession();
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

type Row = Omit<OnlineOrder, 'branch_name'> & { flower_branches?: { name: string } | { name: string }[] | null };

function mapRow(row: Row): OnlineOrder {
  const branch = Array.isArray(row.flower_branches) ? row.flower_branches[0] : row.flower_branches;
  const { flower_branches: _ignored, ...rest } = row;
  void _ignored;
  return {
    ...rest,
    branch_name: branch?.name ?? row.branch_id,
    fulfillment_date: String(row.fulfillment_date).slice(0, 10),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    total: Number(row.total),
    downpayment_amount: Number(row.downpayment_amount),
    lines: Array.isArray(row.lines) ? row.lines : [],
  };
}

export async function listOnlineOrdersSupabase(options: {
  branchId?: string;
  statuses?: OnlineOrderStatus[];
  limit?: number;
}): Promise<OnlineOrder[]> {
  const supabase = await client();
  // Flip overdue orders to "expired" before reading (cheap, idempotent).
  await supabase.rpc('flower_online_expire_overdue');

  let query = supabase.from('flower_online_orders').select(LIST_SELECT).order('created_at', { ascending: true });
  if (options.branchId) query = query.eq('branch_id', options.branchId);
  if (options.statuses?.length) query = query.in('status', options.statuses);
  query = query.limit(options.limit ?? 300);

  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown as Row[]).map(mapRow);
}

export async function countOnlineOrdersByStatusSupabase(branchId?: string): Promise<Record<OnlineOrderStatus, number>> {
  const supabase = await client();
  let query = supabase.from('flower_online_orders').select('status');
  if (branchId) query = query.eq('branch_id', branchId);
  const { data, error } = await query;
  if (error) throw error;
  const counts: Record<OnlineOrderStatus, number> = {
    pending: 0,
    confirmed: 0,
    payment_submitted: 0,
    paid: 0,
    expired: 0,
    cancelled: 0,
  };
  for (const row of (data ?? []) as { status: OnlineOrderStatus }[]) counts[row.status] += 1;
  return counts;
}

export async function listOnlineOrderEventsSupabase(orderId: string): Promise<OnlineOrderEvent[]> {
  const supabase = await client();
  const { data, error } = await supabase
    .from('flower_online_order_events')
    .select('id, from_status, to_status, actor, note, created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as OnlineOrderEvent[];
}

export async function getPaymentProofUrlSupabase(path: string): Promise<string> {
  if (!path) return '';
  const supabase = await client();
  const { data, error } = await supabase.storage.from(PAYMENT_BUCKET).createSignedUrl(path, 60 * 30);
  if (error) throw error;
  return data.signedUrl;
}

/** Status changes go through the server so emails are sent and rules enforced. */
export async function runOnlineOrderActionSupabase(input: OnlineOrderActionInput): Promise<OnlineOrderActionResult> {
  const supabase = await client();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Your session expired. Please sign out and sign in again.');

  const response = await fetch('/api/online-order-action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  const body = (await response.json().catch(() => ({}))) as Partial<OnlineOrderActionResult> & { error?: string };
  if (!response.ok || !body.order) {
    throw new Error(body.error || 'Could not update the order.');
  }
  return { order: mapRow(body.order as Row), emailSent: Boolean(body.emailSent), emailError: body.emailError };
}

export async function getOnlineShopSettingsSupabase(): Promise<Partial<OnlineShopSettings>> {
  const supabase = await client();
  const { data, error } = await supabase.from('flower_online_settings').select('settings').eq('id', 'current').maybeSingle();
  if (error) throw error;
  return (data?.settings ?? {}) as Partial<OnlineShopSettings>;
}

export async function saveOnlineShopSettingsSupabase(
  patch: Partial<OnlineShopSettings>,
  updatedByName: string,
): Promise<Partial<OnlineShopSettings>> {
  const supabase = await client();
  const current = await getOnlineShopSettingsSupabase();
  const next = { ...current, ...patch };
  const { error } = await supabase
    .from('flower_online_settings')
    .update({ settings: next, updated_at: new Date().toISOString(), updated_by_name: updatedByName })
    .eq('id', 'current');
  if (error) throw error;
  return next;
}
