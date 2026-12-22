/**
 * Online pre-orders placed on the customer site (papers-and-petals-shop).
 * They live in `flower_online_orders` until the downpayment is verified, at
 * which point a regular `flower_orders` row is created for the day's work.
 */
export type OnlineOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'payment_submitted'
  | 'paid'
  | 'expired'
  | 'cancelled';

export type OnlineOrderAction =
  | 'confirm'
  | 'verify_payment'
  | 'reject_payment'
  | 'out_for_delivery'
  | 'cancel'
  | 'expire'
  | 'reopen';

export const ONLINE_ORDER_STATUS_LABELS: Record<OnlineOrderStatus, string> = {
  pending: 'Needs confirmation',
  confirmed: 'Awaiting downpayment',
  payment_submitted: 'Check payment',
  paid: 'Paid',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

export const ONLINE_ORDER_STATUS_STYLES: Record<OnlineOrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-900 border-amber-200',
  confirmed: 'bg-sky-50 text-sky-900 border-sky-200',
  payment_submitted: 'bg-violet-100 text-violet-900 border-violet-200',
  paid: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  expired: 'bg-stone-100 text-stone-600 border-stone-200',
  cancelled: 'bg-red-50 text-red-800 border-red-200',
};

export interface OnlineOrderLineDetail {
  label: string;
  value: string;
}

export interface OnlineOrderLine {
  product_slug: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  details: OnlineOrderLineDetail[];
}

export interface OnlineOrder {
  id: string;
  token: string;
  reference: string;
  event_key: string;
  branch_id: string;
  branch_name: string;
  status: OnlineOrderStatus;
  fulfillment: 'pickup' | 'delivery';
  fulfillment_date: string;
  preferred_time: string;
  customer_name: string;
  customer_email: string;
  customer_mobile: string;
  recipient_name: string;
  recipient_mobile: string;
  delivery_address: string;
  delivery_landmark: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  card_message: string;
  notes: string;
  lines: OnlineOrderLine[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  downpayment_percent: number;
  downpayment_amount: number;
  payment_deadline: string | null;
  payment_proof_path: string;
  payment_submitted_at: string | null;
  payment_reject_reason: string;
  confirmed_at: string | null;
  confirmed_by_name: string;
  paid_at: string | null;
  verified_by_name: string;
  out_for_delivery_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string;
  expired_at: string | null;
  staff_note: string;
  back_office_order_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface OnlineOrderEvent {
  id: number;
  from_status: OnlineOrderStatus | null;
  to_status: OnlineOrderStatus;
  actor: string;
  note: string;
  created_at: string;
}

export interface OnlineOrderActionInput {
  orderId: string;
  action: OnlineOrderAction;
  deliveryFee?: number;
  reason?: string;
  staffNote?: string;
}

export interface OnlineOrderActionResult {
  order: OnlineOrder;
  emailSent: boolean;
  emailError?: string;
}

/** Subset of the customer site's settings that the back office edits. */
export interface OnlineShopSettings {
  eventName: string;
  orderingOpen: boolean;
  cutoffAt: string;
  fulfillmentDates: string[];
  dailyCap: number;
  /** Per-branch max paid orders per day, keyed by branch id. Missing = dailyCap. */
  branchCaps?: Record<string, number>;
  capOverrides: Record<string, number>;
  downpaymentPercent: number;
  paymentWindowHours: number;
  confirmTargetHours: number;
  /**
   * Limited bouquets and add-on stock, one total for all branches (the website's
   * shared/stock.ts explains the keys). Missing key = no limit.
   */
  stockLimits?: Record<string, number>;
}

/** Pending orders older than this are flagged against the 12-hour target. */
export function hoursSince(iso: string, now: number = Date.now()): number {
  return (now - new Date(iso).getTime()) / 3_600_000;
}

export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function formatPeso(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function computeDownpayment(total: number, percent: number): number {
  if (total <= 0) return 0;
  return Math.ceil((total * Math.min(100, Math.max(1, percent))) / 100);
}
