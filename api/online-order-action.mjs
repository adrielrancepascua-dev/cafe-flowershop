import { createClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from './_flower-admin-auth.mjs';
import { sendOrderEmail } from './_online-order-email.mjs';

/**
 * POST /api/online-order-action  (staff, admin, co-admin)
 * Body: { orderId, action, deliveryFee?, reason?, staffNote? }
 *
 * Every status change of an online order goes through here so that:
 *  - staff can only act on their own branch,
 *  - each change is conditional on the current status (no double-confirms),
 *  - the customer is emailed, and
 *  - a verified order becomes a regular back-office order (Orders calendar).
 */

const DEFAULTS = { paymentWindowHours: 24, onlinePaymentMode: 'gcash', downpaymentPercent: 50 };
const MAX_DELIVERY_FEE = 5000;
const REJECT_GRACE_HOURS = 12;

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function requireFlowerStaff(token) {
  const { supabaseUrl, anonKey, serviceRoleKey } = getSupabaseEnv();
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    throw httpError(500, 'Server is missing Supabase configuration (URL, anon key, or service role key).');
  }
  const userClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) throw httpError(401, 'Your session expired. Please sign in again.');

  const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error } = await db
    .from('flower_profiles')
    .select('id, display_name, role, branch_id, is_active')
    .eq('id', userData.user.id)
    .single();
  if (error || !profile || profile.is_active === false || !['staff', 'admin', 'co_admin'].includes(profile.role)) {
    throw httpError(403, 'Staff access required.');
  }
  return { db, profile };
}

function addHours(hours) {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

function downpayment(total, percent) {
  if (total <= 0) return 0;
  return Math.ceil((total * Math.min(100, Math.max(1, percent))) / 100);
}

async function loadSettings(db) {
  const { data } = await db.from('flower_online_settings').select('settings').eq('id', 'current').maybeSingle();
  return { ...DEFAULTS, ...(data?.settings ?? {}) };
}

/** Conditional update: only applies when the order is still in one of `from`. */
async function transition(db, orderId, from, patch) {
  const { data, error } = await db
    .from('flower_online_orders')
    .update(patch)
    .eq('id', orderId)
    .in('status', from)
    .select('*, flower_branches ( name )')
    .maybeSingle();
  if (error) throw httpError(400, error.message);
  if (!data) throw httpError(409, 'This order was changed by someone else. Refresh and try again.');
  return data;
}

function branchName(order) {
  const branch = Array.isArray(order.flower_branches) ? order.flower_branches[0] : order.flower_branches;
  return branch?.name ?? order.branch_id;
}

function scheduledFor(order) {
  // Delivery window opens 7 AM; pickup has no fixed time — use 9 AM as the calendar slot.
  const time = order.fulfillment === 'delivery' ? '07:00:00' : '09:00:00';
  return new Date(`${String(order.fulfillment_date).slice(0, 10)}T${time}+08:00`).toISOString();
}

function describeLines(order) {
  return (order.lines || [])
    .map((line) => {
      const details = (line.details || []).map((detail) => `${detail.label}: ${detail.value}`).join('; ');
      return `${line.quantity} × ${line.product_name}${details ? ` — ${details}` : ''}`;
    })
    .join('\n');
}

async function copyProofToAttachments(db, order, backOfficeId) {
  if (!order.payment_proof_path) return '';
  const { data: file, error } = await db.storage.from('online-order-payments').download(order.payment_proof_path);
  if (error || !file) return '';
  const extension = order.payment_proof_path.split('.').pop() || 'jpg';
  const path = `${backOfficeId}/proof_dp-online-${Date.now()}.${extension}`;
  const { error: uploadError } = await db.storage
    .from('order-attachments')
    .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: true });
  if (uploadError) return '';
  return db.storage.from('order-attachments').getPublicUrl(path).data.publicUrl;
}

/** A verified online order becomes a regular back-office order for the day's work. */
async function createBackOfficeOrder(db, order, profile, settings) {
  const id = `PP-${Date.now()}-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`;
  const total = Number(order.total);
  const dp = Number(order.downpayment_amount);
  const balance = Math.max(0, total - dp);
  const wrappers = (order.lines || [])
    .flatMap((line) => (line.details || []).filter((detail) => /wrapper|burlap/i.test(detail.label)).map((detail) => detail.value))
    .join(', ');
  const deliveryBits =
    order.fulfillment === 'delivery'
      ? [
          `Deliver to: ${order.recipient_name} (${order.recipient_mobile})`,
          `Address: ${order.delivery_address}`,
          order.delivery_landmark ? `Landmark: ${order.delivery_landmark}` : '',
          order.delivery_lat != null && order.delivery_lng != null
            ? `Pin: https://www.google.com/maps/search/?api=1&query=${order.delivery_lat},${order.delivery_lng}`
            : '',
        ]
      : [order.preferred_time ? `Preferred pickup: ${order.preferred_time}` : '', order.recipient_name ? `Pickup by: ${order.recipient_name} ${order.recipient_mobile}` : ''];

  const proofUrl = await copyProofToAttachments(db, order, id);

  const row = {
    id,
    branch_id: order.branch_id,
    receiver: order.fulfillment === 'delivery' ? order.recipient_name || order.customer_name : order.recipient_name || order.customer_name,
    customer_social: `${order.customer_name} · ${order.customer_mobile} · ${order.customer_email}`,
    scheduled_for: scheduledFor(order),
    status: 'not_started',
    claim_mode: order.fulfillment,
    wrapper_color: wrappers,
    greeting_card: order.card_message || '',
    special_instructions: [order.notes, ...deliveryBits].filter(Boolean).join('\n'),
    downpayment: dp,
    payment_mode: settings.onlinePaymentMode || 'gcash',
    payment_reference: `Online ${order.reference}`,
    total_amount: total,
    balance,
    balance_paid: balance === 0,
    balance_payment_mode: '',
    balance_payment_reference: '',
    notes: [
      `ONLINE ORDER ${order.reference}`,
      describeLines(order),
      order.fulfillment === 'delivery' ? `Total includes ₱${Number(order.delivery_fee)} delivery fee.` : '',
      'Add the actual flower items after assembling so inventory stays correct.',
    ]
      .filter(Boolean)
      .join('\n'),
    photo_inspo_data_url: '',
    proof_dp_data_url: proofUrl,
    proof_balance_data_url: '',
    order_form_ss_data_url: '',
    ready_photo_data_url: '',
    created_by_id: profile.id,
    created_by_name: `${profile.display_name} (online)`,
    inventory_deducted: false,
    created_at: new Date().toISOString(),
  };

  const { error } = await db.from('flower_orders').insert(row);
  if (error) throw error;
  await db.from('flower_online_orders').update({ back_office_order_id: id }).eq('id', order.id);
  return id;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Missing authorization token.' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const orderId = String(body.orderId || '');
  const action = String(body.action || '');
  const reason = String(body.reason || '').trim().slice(0, 300);
  const staffNote = body.staffNote === undefined ? undefined : String(body.staffNote).slice(0, 500);

  try {
    const { db, profile } = await requireFlowerStaff(token);
    const actor = `${profile.display_name} (${profile.role === 'staff' ? 'staff' : 'admin'})`;

    await db.rpc('flower_online_expire_overdue');

    const { data: current, error: loadError } = await db.from('flower_online_orders').select('*').eq('id', orderId).maybeSingle();
    if (loadError) throw httpError(400, loadError.message);
    if (!current) throw httpError(404, 'Order not found.');
    if (profile.role === 'staff' && profile.branch_id !== current.branch_id) {
      throw httpError(403, 'This order belongs to another branch.');
    }

    const settings = await loadSettings(db);
    const now = new Date().toISOString();
    const extra = staffNote !== undefined ? { staff_note: staffNote } : {};
    let updated;
    let emailKind = null;
    const warnings = [];

    switch (action) {
      case 'confirm': {
        let fee = 0;
        if (current.fulfillment === 'delivery') {
          fee = Number(body.deliveryFee);
          if (!Number.isFinite(fee) || fee < 0 || fee > MAX_DELIVERY_FEE || !Number.isInteger(fee)) {
            throw httpError(400, 'Enter the delivery fee in whole pesos (0 if free).');
          }
        }
        const total = Number(current.subtotal) + fee;
        updated = await transition(db, orderId, ['pending'], {
          status: 'confirmed',
          delivery_fee: fee,
          total,
          downpayment_amount: downpayment(total, current.downpayment_percent),
          payment_deadline: addHours(Number(settings.paymentWindowHours) || 24),
          confirmed_at: now,
          confirmed_by_name: profile.display_name,
          last_actor: actor,
          last_note: current.fulfillment === 'delivery' ? `Delivery fee ₱${fee}` : 'Pickup',
          ...extra,
        });
        emailKind = 'confirmed';
        break;
      }
      case 'reopen': {
        updated = await transition(db, orderId, ['expired'], {
          status: 'confirmed',
          payment_deadline: addHours(Number(settings.paymentWindowHours) || 24),
          expired_at: null,
          last_actor: actor,
          last_note: 'Re-opened with a new payment deadline',
          ...extra,
        });
        emailKind = 'confirmed';
        break;
      }
      case 'verify_payment': {
        updated = await transition(db, orderId, ['payment_submitted'], {
          status: 'paid',
          paid_at: now,
          verified_by_name: profile.display_name,
          payment_reject_reason: '',
          last_actor: actor,
          last_note: 'Downpayment verified',
          ...extra,
        });
        try {
          const backOfficeId = await createBackOfficeOrder(db, updated, profile, settings);
          updated.back_office_order_id = backOfficeId;
        } catch (error) {
          warnings.push(`Paid, but it could not be added to the Orders calendar automatically: ${error.message}. Please add it manually.`);
        }
        emailKind = 'paid';
        break;
      }
      case 'reject_payment': {
        const graceDeadline = addHours(REJECT_GRACE_HOURS);
        const deadline =
          current.payment_deadline && Date.parse(current.payment_deadline) > Date.parse(graceDeadline) ? current.payment_deadline : graceDeadline;
        updated = await transition(db, orderId, ['payment_submitted'], {
          status: 'confirmed',
          payment_reject_reason: reason || 'Please upload a clearer screenshot that shows the amount and reference number.',
          payment_deadline: deadline,
          last_actor: actor,
          last_note: reason || 'Asked for a new screenshot',
          ...extra,
        });
        emailKind = 'payment_rejected';
        break;
      }
      case 'out_for_delivery': {
        if (current.fulfillment !== 'delivery') throw httpError(400, 'Only delivery orders can be marked out for delivery.');
        if (current.out_for_delivery_at) throw httpError(409, 'Already marked as out for delivery.');
        updated = await transition(db, orderId, ['paid'], { out_for_delivery_at: now, last_actor: actor, last_note: 'Out for delivery', ...extra });
        await db.from('flower_online_order_events').insert({ order_id: orderId, from_status: 'paid', to_status: 'paid', actor, note: 'Out for delivery' });
        emailKind = 'out_for_delivery';
        break;
      }
      case 'cancel': {
        if (!reason) throw httpError(400, 'Please give a reason — the customer will see it.');
        updated = await transition(db, orderId, ['pending', 'confirmed', 'payment_submitted', 'paid', 'expired'], {
          status: 'cancelled',
          cancelled_at: now,
          cancel_reason: reason,
          last_actor: actor,
          last_note: reason,
          ...extra,
        });
        if (current.back_office_order_id) {
          const { data: bo } = await db.from('flower_orders').select('inventory_deducted').eq('id', current.back_office_order_id).maybeSingle();
          if (bo && !bo.inventory_deducted) {
            await db.from('flower_orders').update({ status: 'cancelled' }).eq('id', current.back_office_order_id);
          } else if (bo) {
            warnings.push('The matching order in Orders already deducted stock — cancel it there so inventory is restored.');
          }
        }
        break;
      }
      case 'expire': {
        updated = await transition(db, orderId, ['confirmed'], {
          status: 'expired',
          expired_at: now,
          last_actor: actor,
          last_note: 'Expired manually',
          ...extra,
        });
        break;
      }
      case 'note': {
        updated = await transition(db, orderId, [current.status], { staff_note: staffNote ?? '' });
        break;
      }
      default:
        throw httpError(400, 'Unknown action.');
    }

    let emailSent = false;
    let emailError;
    if (emailKind) {
      const result = await sendOrderEmail(emailKind, { ...updated, branch_name: branchName(updated) });
      emailSent = result.sent;
      emailError = result.error;
      if (!result.sent) console.warn('[online-order-action] email not sent:', result.error);
    }

    return res.status(200).json({
      order: updated,
      emailSent,
      emailError: [emailError, ...warnings].filter(Boolean).join(' ') || undefined,
    });
  } catch (error) {
    const statusCode = error?.statusCode ?? 500;
    if (statusCode >= 500) console.error('[online-order-action]', error);
    return res.status(statusCode).json({ error: error instanceof Error ? error.message : 'Could not update the order.' });
  }
}
