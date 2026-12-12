/**
 * Demo / local mode for online orders (VITE_APP_MODE=flower_demo).
 * Seeds a few realistic orders so staff can rehearse the workflow.
 */
import type {
  OnlineOrder,
  OnlineOrderActionInput,
  OnlineOrderActionResult,
  OnlineOrderEvent,
  OnlineOrderStatus,
  OnlineShopSettings,
} from '../../../modules/flowers/shared/types/flower-online-order';
import { computeDownpayment } from '../../../modules/flowers/shared/types/flower-online-order';

const ORDERS_KEY = 'flower_online_orders_demo_v1';
const EVENTS_KEY = 'flower_online_order_events_demo_v1';
const SETTINGS_KEY = 'flower_online_settings_demo_v1';

const BRANCH_NAMES: Record<string, string> = {
  'branch-dagupan': 'Dagupan',
  'branch-san-carlos': 'San Carlos',
  'branch-urdaneta': 'Urdaneta',
};

const RECEIPT_SVG = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="720" viewBox="0 0 360 720"><rect width="360" height="720" fill="#0b5bd8"/><rect x="24" y="160" width="312" height="300" rx="16" fill="#fff"/><text x="180" y="220" font-family="Arial" font-size="20" text-anchor="middle" fill="#0b5bd8">Payment sent</text><text x="180" y="290" font-family="Arial" font-size="36" font-weight="bold" text-anchor="middle" fill="#111">PHP 1,500.00</text><text x="180" y="350" font-family="Arial" font-size="14" text-anchor="middle" fill="#555">Ref. No. 4012 553 9981</text><text x="180" y="380" font-family="Arial" font-size="14" text-anchor="middle" fill="#555">Feb 3, 2027 10:42 AM</text></svg>',
)}`;

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function baseOrder(partial: Partial<OnlineOrder> & Pick<OnlineOrder, 'id' | 'reference' | 'branch_id' | 'status'>): OnlineOrder {
  const subtotal = partial.subtotal ?? 2500;
  const fee = partial.delivery_fee ?? 0;
  return {
    token: `demo-token-${partial.id}`,
    event_key: 'valentines-2027',
    branch_name: BRANCH_NAMES[partial.branch_id] ?? partial.branch_id,
    fulfillment: 'pickup',
    fulfillment_date: '2027-02-14',
    preferred_time: '',
    customer_name: 'Customer',
    customer_email: 'customer@example.com',
    customer_mobile: '09170000000',
    recipient_name: '',
    recipient_mobile: '',
    delivery_address: '',
    delivery_landmark: '',
    delivery_lat: null,
    delivery_lng: null,
    card_message: '',
    notes: '',
    lines: [
      {
        product_slug: 'tulip',
        product_name: 'Tulip Bouquet',
        quantity: 1,
        unit_price: subtotal,
        line_total: subtotal,
        details: [
          { label: 'Number of stems', value: '12 stems' },
          { label: 'Wrapper colour', value: 'Blush' },
          { label: 'Flower colours', value: '6 Pink, 6 White' },
        ],
      },
    ],
    subtotal,
    delivery_fee: fee,
    total: subtotal + fee,
    downpayment_percent: 50,
    downpayment_amount: 0,
    payment_deadline: null,
    payment_proof_path: '',
    payment_submitted_at: null,
    payment_reject_reason: '',
    confirmed_at: null,
    confirmed_by_name: '',
    paid_at: null,
    verified_by_name: '',
    out_for_delivery_at: null,
    cancelled_at: null,
    cancel_reason: '',
    expired_at: null,
    staff_note: '',
    back_office_order_id: null,
    created_at: hoursAgo(2),
    updated_at: hoursAgo(1),
    ...partial,
  };
}

function seed(): OnlineOrder[] {
  return [
    baseOrder({
      id: 'demo-1',
      reference: 'PP-7K2Q9M',
      branch_id: 'branch-dagupan',
      status: 'pending',
      fulfillment: 'delivery',
      customer_name: 'Juan Dela Cruz',
      customer_email: 'juan@example.com',
      customer_mobile: '09171234567',
      recipient_name: 'Maria Santos',
      recipient_mobile: '09175551234',
      delivery_address: '12 Arellano St., Poblacion, Dagupan City',
      delivery_landmark: 'Across the cathedral',
      delivery_lat: 16.0431,
      delivery_lng: 120.3342,
      card_message: 'Happy Valentine’s, my love. Always yours.',
      created_at: hoursAgo(13.5),
      subtotal: 3780,
      lines: [
        {
          product_slug: 'tulip',
          product_name: 'Tulip Bouquet',
          quantity: 1,
          unit_price: 3780,
          line_total: 3780,
          details: [
            { label: 'Number of stems', value: '18 stems' },
            { label: 'Wrapper colour', value: 'Lilac' },
            { label: 'Flower colours', value: '10 Pink, 1 White, 7 Violet' },
            { label: 'Extras', value: 'Ferrero Rocher × 1' },
          ],
        },
      ],
    }),
    baseOrder({
      id: 'demo-2',
      reference: 'PP-H3WD8R',
      branch_id: 'branch-dagupan',
      status: 'pending',
      customer_name: 'Andrea Reyes',
      customer_email: 'andrea@example.com',
      preferred_time: 'around 4 PM',
      created_at: hoursAgo(3),
      subtotal: 1550,
      lines: [
        {
          product_slug: 'local-rose',
          product_name: 'Local Rose Bouquet',
          quantity: 1,
          unit_price: 1550,
          line_total: 1550,
          details: [
            { label: 'Number of stems', value: '12 stems' },
            { label: 'Wrapper colour', value: 'Noir' },
            { label: 'Flower colours', value: '12 Red' },
          ],
        },
      ],
    }),
    baseOrder({
      id: 'demo-3',
      reference: 'PP-Q8NB4T',
      branch_id: 'branch-san-carlos',
      status: 'payment_submitted',
      customer_name: 'Paolo Garcia',
      customer_email: 'paolo@example.com',
      subtotal: 2950,
      confirmed_at: hoursAgo(20),
      confirmed_by_name: 'Staff',
      downpayment_amount: 1475,
      payment_deadline: new Date(Date.now() + 4 * 3_600_000).toISOString(),
      payment_proof_path: RECEIPT_SVG,
      payment_submitted_at: hoursAgo(1),
      created_at: hoursAgo(26),
    }),
    baseOrder({
      id: 'demo-4',
      reference: 'PP-ZC5V2L',
      branch_id: 'branch-urdaneta',
      status: 'confirmed',
      fulfillment: 'delivery',
      customer_name: 'Bea Mendoza',
      customer_email: 'bea@example.com',
      recipient_name: 'Lola Ising',
      recipient_mobile: '09189990000',
      delivery_address: 'Purok 3, San Vicente, Urdaneta City',
      delivery_lat: 15.9772,
      delivery_lng: 120.5702,
      subtotal: 650,
      delivery_fee: 120,
      downpayment_amount: computeDownpayment(770, 50),
      confirmed_at: hoursAgo(5),
      confirmed_by_name: 'Staff',
      payment_deadline: new Date(Date.now() + 19 * 3_600_000).toISOString(),
      created_at: hoursAgo(9),
    }),
    baseOrder({
      id: 'demo-5',
      reference: 'PP-M9RT6K',
      branch_id: 'branch-dagupan',
      status: 'paid',
      fulfillment: 'delivery',
      customer_name: 'Carla Tan',
      customer_email: 'carla@example.com',
      recipient_name: 'Mika Tan',
      recipient_mobile: '09175550123',
      delivery_address: '12 Rizal Ave, Poblacion, Dagupan City',
      delivery_landmark: 'Beside the blue gate pharmacy',
      delivery_lat: 16.0433,
      delivery_lng: 120.3333,
      subtotal: 2250,
      delivery_fee: 150,
      downpayment_amount: computeDownpayment(2400, 50),
      confirmed_at: hoursAgo(40),
      paid_at: hoursAgo(30),
      verified_by_name: 'Staff',
      back_office_order_id: null,
      created_at: hoursAgo(48),
    }),
  ];
}

function readOrders(): OnlineOrder[] {
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    if (raw) return JSON.parse(raw) as OnlineOrder[];
  } catch {
    /* fall through */
  }
  const seeded = seed();
  localStorage.setItem(ORDERS_KEY, JSON.stringify(seeded));
  return seeded;
}

function writeOrders(orders: OnlineOrder[]) {
  localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
}

function readEvents(): Record<string, OnlineOrderEvent[]> {
  try {
    return JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '{}') as Record<string, OnlineOrderEvent[]>;
  } catch {
    return {};
  }
}

function logEvent(orderId: string, from: OnlineOrderStatus | null, to: OnlineOrderStatus, actor: string, note = '') {
  const events = readEvents();
  const list = events[orderId] ?? [];
  list.push({ id: Date.now(), from_status: from, to_status: to, actor, note, created_at: new Date().toISOString() });
  events[orderId] = list;
  localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
}

function expireOverdue(orders: OnlineOrder[]): OnlineOrder[] {
  let changed = false;
  for (const order of orders) {
    if (order.status === 'confirmed' && order.payment_deadline && Date.parse(order.payment_deadline) < Date.now()) {
      order.status = 'expired';
      order.expired_at = new Date().toISOString();
      logEvent(order.id, 'confirmed', 'expired', 'system', 'Downpayment deadline passed');
      changed = true;
    }
  }
  if (changed) writeOrders(orders);
  return orders;
}

export async function listOnlineOrdersLocal(options: { branchId?: string; statuses?: OnlineOrderStatus[] }): Promise<OnlineOrder[]> {
  return expireOverdue(readOrders())
    .filter((order) => !options.branchId || order.branch_id === options.branchId)
    .filter((order) => !options.statuses?.length || options.statuses.includes(order.status))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function countOnlineOrdersByStatusLocal(branchId?: string): Promise<Record<OnlineOrderStatus, number>> {
  const counts: Record<OnlineOrderStatus, number> = { pending: 0, confirmed: 0, payment_submitted: 0, paid: 0, expired: 0, cancelled: 0 };
  for (const order of readOrders()) if (!branchId || order.branch_id === branchId) counts[order.status] += 1;
  return counts;
}

export async function listOnlineOrderEventsLocal(orderId: string): Promise<OnlineOrderEvent[]> {
  return readEvents()[orderId] ?? [];
}

export async function getPaymentProofUrlLocal(path: string): Promise<string> {
  return path;
}

const ALLOWED: Record<string, OnlineOrderStatus[]> = {
  confirm: ['pending'],
  verify_payment: ['payment_submitted'],
  reject_payment: ['payment_submitted'],
  cancel: ['pending', 'confirmed', 'payment_submitted', 'paid', 'expired'],
  expire: ['confirmed'],
  reopen: ['expired'],
  out_for_delivery: ['paid'],
};

export async function runOnlineOrderActionLocal(input: OnlineOrderActionInput, actorName: string): Promise<OnlineOrderActionResult> {
  const orders = readOrders();
  const order = orders.find((entry) => entry.id === input.orderId);
  if (!order) throw new Error('Order not found.');
  if (!ALLOWED[input.action]?.includes(order.status)) {
    throw new Error('This order changed in the meantime. Refresh and try again.');
  }
  const settings = await getOnlineShopSettingsLocal();
  const now = new Date().toISOString();
  const from = order.status;

  switch (input.action) {
    case 'confirm':
    case 'reopen': {
      if (input.action === 'confirm') {
        const fee = order.fulfillment === 'delivery' ? Number(input.deliveryFee) : 0;
        if (!Number.isFinite(fee) || fee < 0) throw new Error('Enter a valid delivery fee.');
        order.delivery_fee = fee;
        order.total = order.subtotal + fee;
        order.downpayment_amount = computeDownpayment(order.total, order.downpayment_percent);
        order.confirmed_at = now;
        order.confirmed_by_name = actorName;
      }
      order.status = 'confirmed';
      order.payment_deadline = new Date(Date.now() + (settings.paymentWindowHours ?? 24) * 3_600_000).toISOString();
      break;
    }
    case 'verify_payment':
      order.status = 'paid';
      order.paid_at = now;
      order.verified_by_name = actorName;
      order.back_office_order_id = `PP-${Date.now()}-demo`;
      break;
    case 'reject_payment':
      order.status = 'confirmed';
      order.payment_reject_reason = input.reason?.trim() || 'Please upload a clearer screenshot that shows the reference number.';
      break;
    case 'out_for_delivery':
      order.out_for_delivery_at = now;
      break;
    case 'cancel':
      order.status = 'cancelled';
      order.cancelled_at = now;
      order.cancel_reason = input.reason?.trim() ?? '';
      break;
    case 'expire':
      order.status = 'expired';
      order.expired_at = now;
      break;
  }
  if (input.staffNote !== undefined) order.staff_note = input.staffNote;
  order.updated_at = now;
  writeOrders(orders);
  if (order.status !== from || input.action === 'out_for_delivery') {
    logEvent(order.id, from, order.status, actorName, input.action === 'out_for_delivery' ? 'Out for delivery' : input.reason ?? '');
  }
  const emails = ['confirm', 'reopen', 'verify_payment', 'out_for_delivery', 'reject_payment'];
  return { order: { ...order }, emailSent: emails.includes(input.action) };
}

const DEFAULT_LOCAL_SETTINGS: OnlineShopSettings = {
  eventName: "Valentine's Day 2027",
  orderingOpen: true,
  cutoffAt: '2027-02-11T23:59:00+08:00',
  fulfillmentDates: ['2027-02-12', '2027-02-13', '2027-02-14'],
  dailyCap: 80,
  capOverrides: {},
  downpaymentPercent: 50,
  paymentWindowHours: 24,
  confirmTargetHours: 12,
};

export async function getOnlineShopSettingsLocal(): Promise<Partial<OnlineShopSettings>> {
  try {
    return { ...DEFAULT_LOCAL_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<OnlineShopSettings>) };
  } catch {
    return DEFAULT_LOCAL_SETTINGS;
  }
}

export async function saveOnlineShopSettingsLocal(patch: Partial<OnlineShopSettings>): Promise<Partial<OnlineShopSettings>> {
  const next = { ...(await getOnlineShopSettingsLocal()), ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}
