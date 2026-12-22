import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Clock, ExternalLink, Globe, MapPin, Phone, RefreshCw, Settings2, Truck, X } from 'lucide-react';
import { useFlowerAuth } from '../../../../lib/auth/FlowerAuthContext';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import { listFlowerBranches } from '../../../../services/flowers/inventory';
import {
  countOnlineOrdersByStatus,
  getOnlineShopSettings,
  getPaymentProofUrl,
  listOnlineOrderEvents,
  listOnlineOrders,
  runOnlineOrderAction,
  saveOnlineShopSettings,
} from '../../../../services/flowers/online-orders';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import {
  ONLINE_ORDER_STATUS_LABELS,
  ONLINE_ORDER_STATUS_STYLES,
  computeDownpayment,
  formatPeso,
  googleMapsUrl,
  hoursSince,
  type OnlineOrder,
  type OnlineOrderAction,
  type OnlineOrderEvent,
  type OnlineOrderStatus,
  type OnlineShopSettings,
} from '../../shared/types/flower-online-order';
import FlowerPageHeader from '../../shared/components/FlowerPageHeader';
import FlowerConfirmDialog from '../components/FlowerConfirmDialog';


/** Customers choose a downpayment or full payment; full payment is stored as 100%. */
const isFullPay = (order: { downpayment_percent: number }) => Number(order.downpayment_percent) >= 100;
const payWord = (order: { downpayment_percent: number }) => (isFullPay(order) ? 'full payment' : 'downpayment');

const TABS: { status: OnlineOrderStatus; label: string }[] = [
  { status: 'pending', label: 'To confirm' },
  { status: 'payment_submitted', label: 'Check payment' },
  { status: 'confirmed', label: 'Awaiting payment' },
  { status: 'paid', label: 'Paid' },
  { status: 'expired', label: 'Expired' },
  { status: 'cancelled', label: 'Cancelled' },
];

const EMPTY_COUNTS: Record<OnlineOrderStatus, number> = {
  pending: 0,
  confirmed: 0,
  payment_submitted: 0,
  paid: 0,
  expired: 0,
  cancelled: 0,
};

function formatDay(dateKey: string): string {
  return new Date(`${dateKey.slice(0, 10)}T00:00:00+08:00`).toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Manila',
  });
}

function formatStamp(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Manila',
  });
}

function ageLabel(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m ago`;
  if (hours < 48) return `${Math.floor(hours)}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function timeLeftLabel(deadline: string | null): string {
  if (!deadline) return '';
  const hours = (new Date(deadline).getTime() - Date.now()) / 3_600_000;
  if (hours <= 0) return 'Deadline passed';
  const minutes = Math.floor(hours * 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m left to pay`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m left to pay`;
}

function StatusPill({ status }: { status: OnlineOrderStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${ONLINE_ORDER_STATUS_STYLES[status]}`}>
      {ONLINE_ORDER_STATUS_LABELS[status]}
    </span>
  );
}

function OrderCard({
  order,
  targetHours,
  showBranch,
  onOpen,
}: {
  order: OnlineOrder;
  targetHours: number;
  showBranch: boolean;
  onOpen: () => void;
}) {
  const age = hoursSince(order.created_at);
  const overTarget = order.status === 'pending' && age >= targetHours;
  const nearTarget = order.status === 'pending' && !overTarget && age >= targetHours * 0.66;
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flower-card block w-full p-4 text-left transition hover:border-brand-accent active:scale-[0.99] ${
        overTarget ? 'border-red-300 ring-1 ring-red-200' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold tracking-wide text-brand-accent">{order.reference}</p>
          <h3 className="mt-0.5 truncate font-semibold text-brand-dark">{order.customer_name}</h3>
        </div>
        <StatusPill status={order.status} />
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-brand-brown/80">
        <span className="inline-flex items-center gap-1">
          {order.fulfillment === 'delivery' ? <Truck className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
          {order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'} · {formatDay(order.fulfillment_date)}
        </span>
        {showBranch ? <span>{order.branch_name}</span> : null}
        <span>
          {itemCount} item{itemCount === 1 ? '' : 's'} · {formatPeso(order.total)}
          {order.status === 'pending' && order.fulfillment === 'delivery' ? ' + fee' : ''}
        </span>
        {isFullPay(order) ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">Paying in full</span>
        ) : null}
      </div>

      <p className="mt-2 line-clamp-2 text-sm text-brand-dark/80">
        {order.lines.map((line) => `${line.quantity}× ${line.product_name}`).join(', ')}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
        {order.status === 'pending' ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
              overTarget ? 'bg-red-100 text-red-800' : nearTarget ? 'bg-amber-100 text-amber-900' : 'bg-brand-beige/80 text-brand-brown'
            }`}
          >
            <Clock className="h-3 w-3" />
            {ageLabel(age)}
            {overTarget ? ` · over ${targetHours}h target` : ''}
          </span>
        ) : null}
        {order.status === 'confirmed' ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-900">
            <Clock className="h-3 w-3" />
            {timeLeftLabel(order.payment_deadline)}
          </span>
        ) : null}
        {order.status === 'confirmed' && order.payment_reject_reason ? (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-800">Asked for new screenshot</span>
        ) : null}
        {order.out_for_delivery_at ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">Out for delivery</span>
        ) : null}
      </div>
    </button>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-3 py-2 text-sm">
      <dt className="text-brand-brown/60">{label}</dt>
      <dd className="min-w-0 break-words text-brand-dark">{children}</dd>
    </div>
  );
}

type PendingAction = { action: OnlineOrderAction; title: string; message: string; destructive?: boolean; needsReason?: boolean };

function OrderDetail({
  order,
  showBranch,
  actorName,
  onClose,
  onChanged,
}: {
  order: OnlineOrder;
  showBranch: boolean;
  actorName: string;
  onClose: () => void;
  onChanged: (order: OnlineOrder, notice: string) => void;
}) {
  const [events, setEvents] = useState<OnlineOrderEvent[]>([]);
  const [proofUrl, setProofUrl] = useState('');
  const [fee, setFee] = useState(order.fulfillment === 'delivery' ? '' : '0');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listOnlineOrderEvents(order.id).then((rows) => !cancelled && setEvents(rows)).catch(() => undefined);
    if (order.payment_proof_path) {
      void getPaymentProofUrl(order.payment_proof_path).then((url) => !cancelled && setProofUrl(url)).catch(() => undefined);
    } else {
      setProofUrl('');
    }
    return () => {
      cancelled = true;
    };
  }, [order.id, order.payment_proof_path, order.updated_at]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const feeNumber = order.fulfillment === 'delivery' ? Number(fee) : 0;
  const feeValid = order.fulfillment === 'pickup' || (fee.trim() !== '' && Number.isInteger(feeNumber) && feeNumber >= 0 && feeNumber <= 5000);
  const previewTotal = order.subtotal + (feeValid ? feeNumber : 0);

  async function run(action: OnlineOrderAction, extra: { reason?: string } = {}) {
    setBusy(true);
    setError('');
    try {
      const result = await runOnlineOrderAction(
        { orderId: order.id, action, deliveryFee: action === 'confirm' ? feeNumber : undefined, ...extra },
        actorName,
      );
      const emailNote = ['confirm', 'reopen', 'verify_payment', 'reject_payment', 'out_for_delivery'].includes(action)
        ? result.emailSent
          ? ' Customer emailed.'
          : ' Email not sent — please message the customer.'
        : '';
      const notice = `${order.reference}: ${ACTION_DONE[action]}.${emailNote}${result.emailError && result.emailSent ? ` ${result.emailError}` : ''}`;
      onChanged({ ...order, ...result.order, branch_name: order.branch_name }, notice);
      setPending(null);
      setReason('');
    } catch (caught) {
      setError(extractSupabaseErrorMessage(caught, 'Something went wrong.'));
      setPending(null);
    } finally {
      setBusy(false);
    }
  }

  const s = order.status;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-brand-dark/40 sm:items-center sm:p-4">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={busy ? undefined : onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-brand-cream shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-brand-muted/40 bg-white px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold tracking-wide text-brand-accent">{order.reference}</p>
            <h3 className="truncate font-serif text-xl font-semibold text-brand-dark">{order.customer_name}</h3>
            <div className="mt-1.5">
              <StatusPill status={s} />
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-brand-brown hover:bg-brand-beige/60" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flower-scroll flex-1 overflow-y-auto px-5 py-4">
          {error ? <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

          {/* ---- Primary action for the current status ---- */}
          {s === 'pending' ? (
            <section className="flower-card mb-4 p-4">
              <h4 className="font-semibold text-brand-dark">Confirm this order</h4>
              <p className="mt-1 text-sm text-brand-brown/75">
                Check that the branch can make it on {formatDay(order.fulfillment_date)}.
                {order.fulfillment === 'delivery' ? ' Look at the pin and set the delivery fee.' : ''} The customer gets an email with the
                payment details.
              </p>
              {order.fulfillment === 'delivery' ? (
                <label className="mt-3 block">
                  <span className="mb-1.5 block text-sm font-medium text-brand-brown">Delivery fee (₱)</span>
                  <input
                    className="flower-input"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder="e.g. 150"
                    value={fee}
                    onChange={(event) => setFee(event.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                  />
                </label>
              ) : null}
              <div className="mt-3 rounded-xl bg-brand-beige/50 px-3 py-2 text-sm">
                <div className="flex justify-between">
                  <span>Total</span>
                  <span className="font-semibold">{formatPeso(previewTotal)}</span>
                </div>
                <div className="flex justify-between text-brand-brown/75">
                  <span>{isFullPay(order) ? 'Full payment (customer chose to pay in full)' : `Downpayment (${order.downpayment_percent}%)`}</span>
                  <span>{formatPeso(computeDownpayment(previewTotal, order.downpayment_percent))}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={!feeValid || busy}
                className="flower-btn-primary mt-3 w-full"
                onClick={() =>
                  setPending({
                    action: 'confirm',
                    title: 'Confirm order?',
                    message: `${order.customer_name} will be emailed to pay ${formatPeso(
                      computeDownpayment(previewTotal, order.downpayment_percent),
                    )} ${payWord(order)}${order.fulfillment === 'delivery' ? ` (incl. ₱${feeNumber} delivery)` : ''}.`,
                  })
                }
              >
                Confirm & send payment details
              </button>
            </section>
          ) : null}

          {s === 'paid' ? (
            <section className="flower-card mb-4 p-4">
              <h4 className="font-semibold text-brand-dark">Paid · in the Orders calendar</h4>
              <p className="mt-1 text-sm text-brand-brown/75">
                Verified by {order.verified_by_name || '—'} on {formatStamp(order.paid_at)}.
                {order.back_office_order_id ? ` Order ID ${order.back_office_order_id}.` : ''} Add the actual flower items to that order when
                you assemble it, so stock stays right.
              </p>
              {order.fulfillment === 'delivery' && !order.out_for_delivery_at ? (
                <button
                  type="button"
                  className="flower-btn-primary mt-3 w-full"
                  disabled={busy}
                  onClick={() =>
                    setPending({
                      action: 'out_for_delivery',
                      title: 'Out for delivery?',
                      message: 'The customer gets an email that the bouquet is on its way.',
                    })
                  }
                >
                  <Truck className="mr-2 h-4 w-4" /> Mark out for delivery
                </button>
              ) : null}
              {order.out_for_delivery_at ? (
                <p className="mt-2 text-sm font-medium text-emerald-800">Out for delivery since {formatStamp(order.out_for_delivery_at)}</p>
              ) : null}
            </section>
          ) : null}

          {s === 'payment_submitted' || (s !== 'pending' && order.payment_proof_path) ? (
            <section className="flower-card mb-4 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-semibold text-brand-dark">Payment screenshot</h4>
                <span className="text-xs text-brand-brown/60">{formatStamp(order.payment_submitted_at)}</span>
              </div>
              <p className="mt-1 text-sm text-brand-brown/75">
                Expected {payWord(order)}: <strong>{formatPeso(order.downpayment_amount)}</strong> · Reference <span className="whitespace-nowrap">{order.reference}</span>
              </p>
              {proofUrl ? (
                <a href={proofUrl} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-xl border border-brand-muted/50 bg-white">
                  <img
                    src={proofUrl}
                    alt="Payment screenshot"
                    className={`mx-auto w-auto object-contain ${s === 'payment_submitted' ? 'max-h-[380px]' : 'max-h-[160px]'}`}
                  />
                </a>
              ) : order.payment_proof_path ? (
                <div className="mt-3 h-40 animate-pulse rounded-xl bg-brand-beige/60" />
              ) : null}
              {s === 'payment_submitted' ? (
                <>
                  <label className="mt-3 block">
                    <span className="mb-1.5 block text-sm font-medium text-brand-brown">If rejecting, tell the customer why</span>
                    <input
                      className="flower-input"
                      placeholder="e.g. Amount is ₱200 short"
                      value={reason}
                      maxLength={300}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="flower-btn-secondary"
                      disabled={busy}
                      onClick={() =>
                        setPending({
                          action: 'reject_payment',
                          title: 'Ask for a new screenshot?',
                          message: 'The order goes back to awaiting payment and the customer is emailed your reason.',
                          destructive: true,
                        })
                      }
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="flower-btn-primary"
                      disabled={busy}
                      onClick={() =>
                        setPending({
                          action: 'verify_payment',
                          title: 'Payment received?',
                          message: `Only verify after you see ${formatPeso(order.downpayment_amount)} in the account. The order is added to the Orders calendar and its slot is locked.`,
                        })
                      }
                    >
                      Verify payment
                    </button>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}

          {s === 'confirmed' ? (
            <section className="mb-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
              Waiting for the customer to pay {formatPeso(order.downpayment_amount)} · {timeLeftLabel(order.payment_deadline)} (until{' '}
              {formatStamp(order.payment_deadline)}).
              {order.payment_reject_reason ? <span className="mt-1 block text-red-800">Last rejection: {order.payment_reject_reason}</span> : null}
            </section>
          ) : null}

          {s === 'expired' ? (
            <section className="flower-card mb-4 p-4">
              <p className="text-sm text-brand-brown/80">
                No payment by the deadline. If the customer reaches out, you can re-open it with a fresh payment window.
              </p>
              <button
                type="button"
                className="flower-btn-primary mt-3 w-full"
                disabled={busy}
                onClick={() =>
                  setPending({ action: 'reopen', title: 'Re-open order?', message: 'The customer gets a new payment deadline by email.' })
                }
              >
                Re-open for payment
              </button>
            </section>
          ) : null}

          {s === 'cancelled' ? (
            <section className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              Cancelled {formatStamp(order.cancelled_at)}
              {order.cancel_reason ? ` — ${order.cancel_reason}` : ''}
            </section>
          ) : null}

          {/* ---- Order details ---- */}
          <section className="flower-card p-4">
            <h4 className="font-semibold text-brand-dark">Bouquets</h4>
            <ul className="mt-2 divide-y divide-brand-muted/30">
              {order.lines.map((line, index) => (
                <li key={index} className="py-2.5">
                  <div className="flex justify-between gap-3 text-sm font-medium">
                    <span>
                      {line.quantity}× {line.product_name}
                    </span>
                    <span>{formatPeso(line.line_total)}</span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs text-brand-brown/75">
                    {line.details.map((detail) => (
                      <li key={detail.label}>
                        <span className="text-brand-brown/55">{detail.label}:</span> {detail.value}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <div className="mt-2 space-y-1 border-t border-brand-muted/40 pt-2 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatPeso(order.subtotal)}</span>
              </div>
              {order.fulfillment === 'delivery' ? (
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span>{s === 'pending' ? 'to be set' : formatPeso(order.delivery_fee)}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span>{formatPeso(order.total)}</span>
              </div>
              {s !== 'pending' ? (
                <div className="flex justify-between text-brand-brown/75">
                  <span>{isFullPay(order) ? 'Full payment' : 'Downpayment'}</span>
                  <span>{formatPeso(order.downpayment_amount)}</span>
                </div>
              ) : null}
            </div>
          </section>

          <section className="flower-card mt-4 p-4">
            <dl className="divide-y divide-brand-muted/30">
              {showBranch ? <DetailRow label="Branch">{order.branch_name}</DetailRow> : null}
              <DetailRow label={order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}>
                {formatDay(order.fulfillment_date)}
                {order.fulfillment === 'delivery' ? ' · 7 AM – 4 PM' : order.preferred_time ? ` · ${order.preferred_time}` : ''}
              </DetailRow>
              <DetailRow label="Customer">
                {order.customer_name}
                <a href={`tel:${order.customer_mobile}`} className="mt-0.5 flex items-center gap-1 text-brand-accent">
                  <Phone className="h-3.5 w-3.5" /> {order.customer_mobile}
                </a>
                <a href={`mailto:${order.customer_email}`} className="block truncate text-brand-accent">
                  {order.customer_email}
                </a>
              </DetailRow>
              {order.recipient_name ? (
                <DetailRow label={order.fulfillment === 'delivery' ? 'Recipient' : 'Picked up by'}>
                  {order.recipient_name}
                  {order.recipient_mobile ? (
                    <a href={`tel:${order.recipient_mobile}`} className="mt-0.5 flex items-center gap-1 text-brand-accent">
                      <Phone className="h-3.5 w-3.5" /> {order.recipient_mobile}
                    </a>
                  ) : null}
                </DetailRow>
              ) : null}
              {order.fulfillment === 'delivery' ? (
                <DetailRow label="Address">
                  {order.delivery_address}
                  {order.delivery_landmark ? <span className="block text-brand-brown/70">Landmark: {order.delivery_landmark}</span> : null}
                  {order.delivery_lat != null && order.delivery_lng != null ? (
                    <a
                      href={googleMapsUrl(order.delivery_lat, order.delivery_lng)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 font-semibold text-brand-accent"
                    >
                      <MapPin className="h-3.5 w-3.5" /> Open pin in Maps <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </DetailRow>
              ) : null}
              {order.card_message ? (
                <DetailRow label="Card message">
                  <span className="whitespace-pre-line font-serif italic">“{order.card_message}”</span>
                </DetailRow>
              ) : null}
              {order.notes ? (
                <DetailRow label="Notes">
                  <span className="whitespace-pre-line">{order.notes}</span>
                </DetailRow>
              ) : null}
              <DetailRow label="Placed">{formatStamp(order.created_at)}</DetailRow>
              {order.confirmed_at ? (
                <DetailRow label="Confirmed">
                  {formatStamp(order.confirmed_at)} · {order.confirmed_by_name}
                </DetailRow>
              ) : null}
            </dl>
          </section>

          {events.length ? (
            <section className="mt-4 px-1">
              <h4 className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-accent">History</h4>
              <ol className="mt-2 space-y-2 border-l-2 border-brand-muted/50 pl-4">
                {events.map((event) => (
                  <li key={event.id} className="text-sm">
                    <p className="font-medium text-brand-dark">
                      {event.from_status === event.to_status && event.note ? event.note : ONLINE_ORDER_STATUS_LABELS[event.to_status]}
                    </p>
                    <p className="text-xs text-brand-brown/65">
                      {formatStamp(event.created_at)} · {event.actor || 'customer'}
                      {event.note && event.from_status !== event.to_status ? ` · ${event.note}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {/* ---- Secondary actions ---- */}
          {s !== 'cancelled' ? (
            <section className="mt-5 border-t border-brand-muted/40 pt-4">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-brand-brown">Reason (needed to cancel; the customer sees it)</span>
                <input
                  className="flower-input"
                  placeholder="e.g. Fully booked for that date"
                  value={reason}
                  maxLength={300}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                {s === 'confirmed' ? (
                  <button
                    type="button"
                    className="flower-btn-secondary"
                    disabled={busy}
                    onClick={() =>
                      setPending({
                        action: 'expire',
                        title: 'Expire now?',
                        message: 'Use this when the customer said they will not push through. You can re-open it later.',
                      })
                    }
                  >
                    Expire now
                  </button>
                ) : null}
                <button
                  type="button"
                  className="flower-btn-secondary border-red-200 text-red-700"
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    setPending({
                      action: 'cancel',
                      title: 'Cancel this order?',
                      message:
                        s === 'paid'
                          ? 'This order is already paid. Arrange the refund with the customer separately. This cannot be undone.'
                          : 'This cannot be undone.',
                      destructive: true,
                    })
                  }
                >
                  Cancel order
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </div>

      <FlowerConfirmDialog
        open={Boolean(pending)}
        title={pending?.title ?? ''}
        message={pending?.message ?? ''}
        confirmLabel="Yes, continue"
        cancelLabel="Back"
        destructive={pending?.destructive}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && void run(pending.action, { reason: reason.trim() || undefined })}
      />
    </div>
  );
}

const ACTION_DONE: Record<OnlineOrderAction, string> = {
  confirm: 'confirmed',
  verify_payment: 'payment verified and added to Orders',
  reject_payment: 'asked for a new screenshot',
  out_for_delivery: 'marked out for delivery',
  cancel: 'cancelled',
  expire: 'expired',
  reopen: 're-opened',
};

/** The customer website: it lists what can be limited and how much active orders use. */
const ONLINE_SHOP_URL = String(import.meta.env.VITE_ONLINE_SHOP_URL || 'https://customerfacing.vercel.app').replace(/\/+$/, '');

type StockItem = { key: string; label: string; group: 'bouquet' | 'addon'; unit: 'orders' | 'stems' | 'pcs' };
type StockInfo = { items: StockItem[]; usage: Record<string, number>; booked: Record<string, number> };

function shortDate(date: string): string {
  return new Date(`${date}T00:00:00+08:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
}

function BranchCapsSection({
  branches,
  dates,
  values,
  booked,
  onChange,
  onSetAll,
}: {
  branches: FlowerBranchOption[];
  dates: string[];
  values: Record<string, string>;
  booked: Record<string, number> | null;
  onChange: (branchId: string, value: string) => void;
  onSetAll: (value: string) => void;
}) {
  const [allValue, setAllValue] = useState('');
  const step = (branchId: string, delta: number) => {
    const next = Math.max(0, (Number(values[branchId]) || 0) + delta);
    onChange(branchId, String(next));
  };

  if (branches.length === 0) {
    return <div className="mt-3 h-24 animate-pulse rounded-xl bg-brand-beige/40" />;
  }

  return (
    <div className="mt-3 space-y-2">
      {branches.map((branch) => {
        const cap = Number(values[branch.id]) || 0;
        return (
          <div key={branch.id} className="rounded-xl border border-brand-muted/50 bg-white px-3.5 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-brand-dark">{branch.name}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="h-9 w-9 rounded-lg border border-brand-muted/60 text-lg leading-none text-brand-brown hover:bg-brand-beige/60"
                  aria-label={`Fewer orders for ${branch.name}`}
                  onClick={() => step(branch.id, -5)}
                >
                  −
                </button>
                <input
                  className="flower-input h-9 w-16 px-2 text-center"
                  inputMode="numeric"
                  aria-label={`Orders per day for ${branch.name}`}
                  value={values[branch.id] ?? ''}
                  onChange={(event) => onChange(branch.id, event.target.value.replace(/\D/g, ''))}
                />
                <button
                  type="button"
                  className="h-9 w-9 rounded-lg border border-brand-muted/60 text-lg leading-none text-brand-brown hover:bg-brand-beige/60"
                  aria-label={`More orders for ${branch.name}`}
                  onClick={() => step(branch.id, 5)}
                >
                  +
                </button>
              </div>
            </div>
            {booked && dates.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {dates.map((date) => {
                  const taken = booked[`${branch.id}|${date}`] ?? 0;
                  const full = cap > 0 ? taken >= cap : true;
                  return (
                    <span
                      key={date}
                      className={`rounded-full px-2 py-0.5 text-[11px] ${full ? 'bg-red-50 text-red-700' : 'bg-brand-beige/50 text-brand-brown'}`}
                    >
                      {shortDate(date)}: {taken}/{cap}
                      {full ? ' · Full' : ''}
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
      <div className="flex items-center gap-2 pt-1">
        <span className="text-xs text-brand-brown/80">Same for all branches:</span>
        <input
          className="flower-input h-9 w-16 px-2 text-center"
          inputMode="numeric"
          aria-label="Orders per day for every branch"
          value={allValue}
          onChange={(event) => setAllValue(event.target.value.replace(/\D/g, ''))}
        />
        <button
          type="button"
          className="flower-btn-secondary h-9 px-3 py-0 text-xs"
          disabled={allValue === ''}
          onClick={() => onSetAll(allValue)}
        >
          Apply
        </button>
      </div>
    </div>
  );
}

function groupTitle(item: StockItem): string {
  if (item.group === 'addon') return item.unit === 'stems' ? 'Add-on flowers (stems)' : 'Add-ons';
  return item.label.split(' · ')[0].replace(' (any option)', '');
}

function StockLimitsSection({
  info,
  error,
  values,
  onChange,
}: {
  info: StockInfo | null;
  error: string;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  if (error) {
    return <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{error}</p>;
  }
  if (!info) {
    return <div className="mt-2 h-24 animate-pulse rounded-xl bg-brand-beige/40" />;
  }

  const groups = new Map<string, StockItem[]>();
  for (const item of info.items) {
    const title = groupTitle(item);
    groups.set(title, [...(groups.get(title) ?? []), item]);
  }

  return (
    <div className="mt-2 space-y-2">
      {[...groups.entries()].map(([title, items]) => {
        const limitedCount = items.filter((item) => (values[item.key] ?? '') !== '').length;
        return (
          <details key={title} className="group rounded-xl border border-brand-muted/50 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-semibold text-brand-dark [&::-webkit-details-marker]:hidden">
              <span>{title}</span>
              <span className="text-xs font-normal text-brand-brown/70">
                {limitedCount > 0 ? `${limitedCount} limited` : 'No limits'} · tap to{' '}
                <span className="group-open:hidden">open</span>
                <span className="hidden group-open:inline">close</span>
              </span>
            </summary>
            <ul className="space-y-2 border-t border-brand-muted/30 px-3.5 py-3">
              {items.map((item) => {
                const used = info.usage[item.key] ?? 0;
                const raw = values[item.key] ?? '';
                const limit = raw === '' ? null : Number(raw);
                const soldOut = limit !== null && used >= limit;
                const name = item.group === 'bouquet' ? item.label.split(' · ')[1] ?? 'All options together' : item.label.replace(' (add-on stems)', '');
                return (
                  <li key={item.key} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-brand-dark">{name}</p>
                      <p className="text-xs text-brand-brown/65">
                        {used} {item.unit === 'stems' ? 'stems' : item.unit === 'pcs' ? 'pcs' : 'orders'} taken
                        {limit !== null ? ` · ${Math.max(0, limit - used)} left` : ''}
                        {soldOut ? <span className="ml-1 font-semibold text-red-700">· Sold out</span> : null}
                      </p>
                    </div>
                    <input
                      className="flower-input w-24 shrink-0 text-center"
                      inputMode="numeric"
                      placeholder="No limit"
                      aria-label={`Limit for ${item.label}`}
                      value={raw}
                      onChange={(event) => onChange(item.key, event.target.value.replace(/\D/g, ''))}
                    />
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

function formatEventDate(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Pick dates from a calendar; each chosen date shows as a chip that can be removed. */
function EventDatesPicker({ dates, onChange }: { dates: string[]; onChange: (dates: string[]) => void }) {
  const [draft, setDraft] = useState('');

  function addDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || dates.includes(value)) {
      setDraft('');
      return;
    }
    onChange([...dates, value].sort());
    setDraft('');
  }

  return (
    <div className="sm:col-span-2">
      <span className="mb-1.5 block text-sm font-medium text-brand-brown">Pickup / delivery dates</span>
      <div className="flex flex-wrap gap-2">
        {dates.length === 0 ? (
          <p className="rounded-xl border border-dashed border-brand-muted/60 px-3 py-2 text-sm text-brand-brown/60">
            No dates yet. Add at least one.
          </p>
        ) : (
          dates.map((date) => (
            <span
              key={date}
              className="inline-flex items-center gap-1.5 rounded-full border border-brand-brown/25 bg-brand-beige/50 py-1.5 pl-3 pr-1.5 text-sm font-medium text-brand-dark"
            >
              {formatEventDate(date)}
              <button
                type="button"
                onClick={() => onChange(dates.filter((value) => value !== date))}
                className="rounded-full p-1 text-brand-brown hover:bg-white"
                aria-label={`Remove ${formatEventDate(date)}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))
        )}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          type="date"
          className="flower-input max-w-[200px]"
          value={draft}
          aria-label="Date to add"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="button" className="flower-btn-secondary shrink-0 text-sm" disabled={!draft} onClick={() => addDate(draft)}>
          Add date
        </button>
      </div>
    </div>
  );
}

function SettingsPanel({ onClose, actorName }: { onClose: () => void; actorName: string }) {
  const [settings, setSettings] = useState<Partial<OnlineShopSettings> | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [cutoffLocal, setCutoffLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [stockInfo, setStockInfo] = useState<StockInfo | null>(null);
  const [stockError, setStockError] = useState('');
  const [limitValues, setLimitValues] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<FlowerBranchOption[]>([]);
  const [capValues, setCapValues] = useState<Record<string, string>>({});

  async function loadStockInfo() {
    try {
      const response = await fetch(`${ONLINE_SHOP_URL}/api/stock`, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as StockInfo;
      setStockInfo({ items: data.items ?? [], usage: data.usage ?? {}, booked: data.booked ?? {} });
      setStockError('');
    } catch {
      setStockError('Could not load the bouquet list from the website. Limits are unchanged; try again in a moment.');
    }
  }

  useEffect(() => {
    void loadStockInfo();
    void Promise.all([getOnlineShopSettings(), listFlowerBranches()]).then(([value, branchRows]) => {
      const active = branchRows.filter((row) => row.is_active);
      setBranches(active);
      setCapValues(
        Object.fromEntries(active.map((branch) => [branch.id, String(value.branchCaps?.[branch.id] ?? value.dailyCap ?? 0)])),
      );
      setSettings(value);
      setLimitValues(
        Object.fromEntries(Object.entries(value.stockLimits ?? {}).map(([key, limit]) => [key, String(limit)])),
      );
      setDates([...(value.fulfillmentDates ?? [])].sort());
      if (value.cutoffAt) {
        const local = new Date(new Date(value.cutoffAt).getTime() + 8 * 3_600_000).toISOString().slice(0, 16);
        setCutoffLocal(local);
      }
    });
  }, []);

  if (!settings) {
    return <div className="flower-card mb-5 h-40 animate-pulse p-4" />;
  }

  const update = (patch: Partial<OnlineShopSettings>) => setSettings((current) => ({ ...current, ...patch }));

  async function save() {
    if (dates.length === 0) {
      setMessage('Add at least one pickup / delivery date.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const patch: Partial<OnlineShopSettings> = {
        eventName: settings?.eventName,
        orderingOpen: settings?.orderingOpen,
        fulfillmentDates: dates,
        dailyCap: Number(settings?.dailyCap) || 0,
        branchCaps: {
          ...(settings?.branchCaps ?? {}),
          ...Object.fromEntries(
            Object.entries(capValues)
              .filter(([, value]) => value !== '')
              .map(([branchId, value]) => [branchId, Math.max(0, Number(value))]),
          ),
        },
        downpaymentPercent: Math.min(100, Math.max(1, Number(settings?.downpaymentPercent) || 50)),
        paymentWindowHours: Math.max(1, Number(settings?.paymentWindowHours) || 24),
        confirmTargetHours: Math.max(1, Number(settings?.confirmTargetHours) || 12),
        capOverrides: settings?.capOverrides ?? {},
      };
      // Only touch the limits when the list loaded, so a failed load never wipes them.
      if (stockInfo) {
        patch.stockLimits = Object.fromEntries(
          Object.entries(limitValues)
            .filter(([, value]) => value !== '')
            .map(([key, value]) => [key, Math.max(0, Number(value))]),
        );
      }
      if (cutoffLocal) patch.cutoffAt = `${cutoffLocal}:00+08:00`;
      const saved = await saveOnlineShopSettings(patch, actorName);
      setSettings(saved);
      setMessage('Saved. The website picks this up within a minute.');
      void loadStockInfo();
    } catch (caught) {
      setMessage(extractSupabaseErrorMessage(caught, 'Could not save settings.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flower-card mb-5 p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-brand-dark">Website ordering settings</h3>
        <button type="button" onClick={onClose} className="rounded-full p-1.5 text-brand-brown hover:bg-brand-beige/60" aria-label="Close settings">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-brand-muted/50 bg-white px-3.5 py-3 sm:col-span-2">
          <span>
            <span className="block text-sm font-semibold text-brand-dark">Ordering open</span>
            <span className="text-xs text-brand-brown/70">Turn off to stop new orders right away.</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#5D4037]"
            checked={Boolean(settings.orderingOpen)}
            onChange={(event) => update({ orderingOpen: event.target.checked })}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-brand-brown">Occasion name</span>
          <input className="flower-input" value={settings.eventName ?? ''} onChange={(event) => update({ eventName: event.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-brand-brown">Order cutoff (PH time)</span>
          <input type="datetime-local" className="flower-input" value={cutoffLocal} onChange={(event) => setCutoffLocal(event.target.value)} />
        </label>
        <EventDatesPicker dates={dates} onChange={setDates} />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-brand-brown">Downpayment %</span>
          <input
            className="flower-input"
            inputMode="numeric"
            value={settings.downpaymentPercent ?? ''}
            onChange={(event) => update({ downpaymentPercent: Number(event.target.value.replace(/\D/g, '')) })}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-brand-brown">Hours to pay after confirming</span>
          <input
            className="flower-input"
            inputMode="numeric"
            value={settings.paymentWindowHours ?? ''}
            onChange={(event) => update({ paymentWindowHours: Number(event.target.value.replace(/\D/g, '')) })}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-brand-brown">Confirm-within target (hours)</span>
          <input
            className="flower-input"
            inputMode="numeric"
            value={settings.confirmTargetHours ?? ''}
            onChange={(event) => update({ confirmTargetHours: Number(event.target.value.replace(/\D/g, '')) })}
          />
        </label>
      </div>
      <div className="mt-5">
        <h4 className="text-sm font-semibold text-brand-dark">Orders per day, per branch</h4>
        <p className="mt-1 text-xs text-brand-brown/70">
          The most paid orders each branch can take on each pickup / delivery date. When a date is full, customers can't
          pick it for that branch. The chips show paid orders so far.
        </p>
        <BranchCapsSection
          branches={branches}
          dates={dates}
          values={capValues}
          booked={stockInfo?.booked ?? null}
          onChange={(branchId, value) => setCapValues((current) => ({ ...current, [branchId]: value }))}
          onSetAll={(value) => {
            setCapValues(Object.fromEntries(branches.map((branch) => [branch.id, value])));
            update({ dailyCap: Number(value) });
          }}
        />
      </div>
      <div className="mt-5">
        <h4 className="text-sm font-semibold text-brand-dark">Limited bouquets &amp; add-on stock</h4>
        <p className="mt-1 text-xs text-brand-brown/70">
          One total for all branches, for the whole event. An order takes a slot when it is placed and gives it back if it
          is cancelled or expires. Leave blank for no limit; 0 means sold out.
        </p>
        <StockLimitsSection
          info={stockInfo}
          error={stockError}
          values={limitValues}
          onChange={(key, value) => setLimitValues((current) => ({ ...current, [key]: value }))}
        />
      </div>
      {message ? <p className="mt-3 text-sm text-brand-brown">{message}</p> : null}
      <button type="button" className="flower-btn-primary mt-4 w-full sm:w-auto" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </section>
  );
}

export default function FlowerOnlineOrdersPage() {
  const { user, isAdmin } = useFlowerAuth();
  const lockedBranch = !isAdmin ? user?.branch_id ?? '' : '';
  const [branches, setBranches] = useState<FlowerBranchOption[]>([]);
  const [branchFilter, setBranchFilter] = useState('all');
  const [tab, setTab] = useState<OnlineOrderStatus>('pending');
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [targetHours, setTargetHours] = useState(12);

  const branchId = lockedBranch || (branchFilter === 'all' ? undefined : branchFilter);

  const load = useCallback(async () => {
    setError('');
    try {
      const [rows, nextCounts] = await Promise.all([listOnlineOrders({ branchId, statuses: [tab] }), countOnlineOrdersByStatus(branchId)]);
      // Oldest first for the queues staff work through; newest first for history.
      const sorted = ['pending', 'payment_submitted', 'confirmed'].includes(tab)
        ? rows
        : [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      setOrders(sorted);
      setCounts(nextCounts);
    } catch (caught) {
      setError(extractSupabaseErrorMessage(caught, 'Could not load online orders.'));
    } finally {
      setLoading(false);
    }
  }, [branchId, tab]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && void load();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  useEffect(() => {
    if (isAdmin) void listFlowerBranches().then((rows) => setBranches(rows.filter((row) => row.is_active)));
    void getOnlineShopSettings().then((settings) => settings.confirmTargetHours && setTargetHours(settings.confirmTargetHours));
  }, [isAdmin]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const openOrder = useMemo(() => orders.find((order) => order.id === openId) ?? null, [orders, openId]);
  const [heldOrder, setHeldOrder] = useState<OnlineOrder | null>(null);
  const detailOrder = openOrder ?? heldOrder;

  return (
    <div className="animate-fade-in pb-24 lg:pb-0">
      <FlowerPageHeader
        label="Website"
        title="Online Orders"
        description={
          isAdmin
            ? 'Pre-orders from the website. Confirm, check payments, and hand paid orders to the Orders calendar.'
            : `Website pre-orders for ${user?.branch_name ?? 'your branch'}. Confirm within ${targetHours} hours.`
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {isAdmin ? (
          <div className="flower-scroll -mx-1 flex flex-1 gap-2 overflow-x-auto px-1 pb-1">
            {[{ id: 'all', name: 'All branches' }, ...branches].map((branch) => (
              <button
                key={branch.id}
                type="button"
                onClick={() => setBranchFilter(branch.id)}
                className={`flower-pill ${branchFilter === branch.id ? 'flower-pill-active' : 'flower-pill-inactive'}`}
              >
                {branch.name}
              </button>
            ))}
          </div>
        ) : (
          <span className="flex-1" />
        )}
        <button type="button" onClick={() => void load()} className="flower-btn-secondary min-h-[40px] px-3 py-1.5 text-xs" aria-label="Refresh">
          <RefreshCw className="h-4 w-4" />
        </button>
        {isAdmin ? (
          <button
            type="button"
            onClick={() => setShowSettings((value) => !value)}
            className="flower-btn-secondary min-h-[40px] px-3 py-1.5 text-xs"
          >
            <Settings2 className="mr-1.5 h-4 w-4" /> Settings
          </button>
        ) : null}
      </div>

      {showSettings && isAdmin ? <SettingsPanel onClose={() => setShowSettings(false)} actorName={user?.display_name ?? 'Admin'} /> : null}

      <div className="flower-scroll -mx-3 mb-4 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
        {TABS.map((entry) => {
          const count = counts[entry.status];
          const urgent = (entry.status === 'pending' || entry.status === 'payment_submitted') && count > 0;
          return (
            <button
              key={entry.status}
              type="button"
              onClick={() => setTab(entry.status)}
              className={`flower-pill inline-flex items-center gap-1.5 ${tab === entry.status ? 'flower-pill-active' : 'flower-pill-inactive'}`}
            >
              {entry.label}
              <span
                className={`min-w-[20px] rounded-full px-1.5 py-px text-[10px] ${
                  tab === entry.status ? 'bg-white/25' : urgent ? 'bg-red-600 text-white' : 'bg-white/80'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {notice ? (
        <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          {notice}
        </p>
      ) : null}
      {error ? <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[0, 1, 2].map((key) => (
            <div key={key} className="flower-card h-36 animate-pulse bg-brand-beige/30" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="flower-card flex flex-col items-center px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-beige/80 text-brand-brown">
            <Globe className="h-6 w-6" />
          </span>
          <p className="mt-3 font-semibold text-brand-dark">Nothing here</p>
          <p className="mt-1 text-sm text-brand-brown/70">
            {tab === 'pending' ? 'No new website orders to confirm.' : `No ${TABS.find((entry) => entry.status === tab)?.label.toLowerCase()} orders.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {orders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              targetHours={targetHours}
              showBranch={isAdmin && branchFilter === 'all'}
              onOpen={() => {
                setHeldOrder(null);
                setOpenId(order.id);
              }}
            />
          ))}
        </div>
      )}

      {detailOrder ? (
        <OrderDetail
          key={detailOrder.id}
          order={detailOrder}
          showBranch={isAdmin}
          actorName={user?.display_name ?? 'Staff'}
          onClose={() => {
            setOpenId(null);
            setHeldOrder(null);
          }}
          onChanged={(updated, message) => {
            setNotice(message);
            // Keep the sheet open on the updated order even though it moved to another tab.
            setHeldOrder(updated);
            setOpenId(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
