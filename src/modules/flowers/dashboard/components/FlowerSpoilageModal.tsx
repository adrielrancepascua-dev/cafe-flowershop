import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { useFlowerAuth } from '../../../../lib/auth/FlowerAuthContext';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import { listFlowerInventoryStock } from '../../../../services/flowers/inventory';
import { createFlowerSpoilage, updateFlowerOrderStatus } from '../../../../services/flowers/orders';
import type { FlowerOrder } from '../../shared/types/flower-order';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import type { FlowerProduct } from '../../shared/types/flower-product';
import { PRICE_FORMATTER, scheduledForToDateKey, toManilaDateKeyFromDate } from '../../shared/utils/flower-format';
import FlowerConfirmDialog from './FlowerConfirmDialog';

type FlowerSpoilageModalProps = {
  open: boolean;
  branches: FlowerBranchOption[];
  products: FlowerProduct[];
  /** Spoilage entries already logged (any branch/date); filtered here. */
  spoilageOrders: FlowerOrder[];
  defaultBranchId?: string;
  onClose: () => void;
  onSaved: () => void;
};

/**
 * Admin/co-admin only. Logs wilted flowers as a ₱0 "Spoilage" entry: stock is deducted and
 * the flower cost counts in COGS, but nothing is added to sales.
 */
export default function FlowerSpoilageModal({
  open,
  branches,
  products,
  spoilageOrders,
  defaultBranchId,
  onClose,
  onSaved,
}: FlowerSpoilageModalProps) {
  const { user, canViewOwnerReportMetrics } = useFlowerAuth();
  const todayKey = toManilaDateKeyFromDate();
  const activeBranches = useMemo(() => branches.filter((branch) => branch.is_active), [branches]);
  const [branchId, setBranchId] = useState('');
  const [dateKey, setDateKey] = useState(todayKey);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [stockByProductId, setStockByProductId] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [removeTarget, setRemoveTarget] = useState<FlowerOrder | null>(null);

  useEffect(() => {
    if (!open) return;
    setBranchId(defaultBranchId && defaultBranchId !== 'all' ? defaultBranchId : activeBranches[0]?.id ?? '');
    setDateKey(toManilaDateKeyFromDate());
    setQuantities({});
    setNotes('');
    setSearch('');
    setError('');
    setMessage('');
  }, [open, defaultBranchId, activeBranches]);

  useEffect(() => {
    if (!open || !branchId) return;
    let cancelled = false;
    void listFlowerInventoryStock({ branchId })
      .then((rows) => {
        if (cancelled) return;
        setStockByProductId(Object.fromEntries(rows.map((row) => [row.product_id, row.on_hand])));
      })
      .catch(() => !cancelled && setStockByProductId({}));
    return () => {
      cancelled = true;
    };
  }, [open, branchId, spoilageOrders]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const pickable = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products
      .filter((product) => product.is_active)
      .filter(
        (product) =>
          !term ||
          product.name.toLowerCase().includes(term) ||
          product.flower_type.toLowerCase().includes(term) ||
          product.color.toLowerCase().includes(term),
      )
      .sort(
        (left, right) =>
          Number(right.product_kind === 'flower') - Number(left.product_kind === 'flower') ||
          left.name.localeCompare(right.name),
      );
  }, [products, search]);

  const chosen = useMemo(
    () =>
      products
        .filter((product) => (quantities[product.id] ?? 0) > 0)
        .map((product) => ({ product, quantity: quantities[product.id] })),
    [products, quantities],
  );
  const totalStems = chosen.reduce((sum, line) => sum + line.quantity, 0);
  const totalCost = chosen.reduce((sum, line) => sum + line.quantity * (line.product.unit_cost || 0), 0);

  const loggedForDay = useMemo(
    () =>
      spoilageOrders
        .filter(
          (order) =>
            order.branch_id === branchId &&
            order.status !== 'cancelled' &&
            scheduledForToDateKey(order.scheduled_for) === dateKey,
        )
        .sort((left, right) => right.created_at.localeCompare(left.created_at)),
    [spoilageOrders, branchId, dateKey],
  );

  if (!open) return null;

  function setQuantity(productId: string, next: number) {
    setQuantities((current) => ({ ...current, [productId]: Math.max(0, Math.min(9999, Math.floor(next) || 0)) }));
  }

  async function save() {
    if (!user) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await createFlowerSpoilage({
        branch_id: branchId,
        date: dateKey,
        notes,
        created_by_id: user.id,
        created_by_name: user.display_name,
        items: chosen.map(({ product, quantity }) => ({ product_id: product.id, item_name: product.name, quantity })),
      });
      setQuantities({});
      setNotes('');
      setMessage(`Logged ${totalStems} stem${totalStems === 1 ? '' : 's'} as spoilage. Stock has been deducted.`);
      onSaved();
    } catch (caught) {
      setError(extractSupabaseErrorMessage(caught, 'Could not save spoilage.'));
    } finally {
      setSaving(false);
    }
  }

  async function remove(order: FlowerOrder) {
    setSaving(true);
    setError('');
    try {
      // Cancelling puts the deducted stems back into stock.
      await updateFlowerOrderStatus(order.id, 'cancelled');
      setMessage('Removed. The stems were added back to stock.');
      onSaved();
    } catch (caught) {
      setError(extractSupabaseErrorMessage(caught, 'Could not remove this entry.'));
    } finally {
      setSaving(false);
      setRemoveTarget(null);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-brand-dark/40 sm:items-center sm:p-4">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={saving ? undefined : onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="flower-spoilage-title"
        className="relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-brand-cream shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-brand-muted/40 bg-white px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">Admin only</p>
            <h3 id="flower-spoilage-title" className="font-serif text-xl font-semibold text-brand-dark">
              Log spoilage
            </h3>
            <p className="mt-1 text-xs text-brand-brown/70">
              Wilted flowers at ₱0 — stock is deducted and the cost counts in COGS, not in sales.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-brand-brown hover:bg-brand-beige/60" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flower-scroll flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-brand-brown">
              Branch
              <select className="flower-input mt-1.5" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                {activeBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-brand-brown">
              Date
              <input
                type="date"
                className="flower-input mt-1.5"
                value={dateKey}
                max={todayKey}
                onChange={(event) => setDateKey(event.target.value)}
              />
            </label>
          </div>

          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-brown/50" />
            <input
              className="flower-input pl-9"
              placeholder="Search flowers"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <ul className="mt-3 divide-y divide-brand-muted/30 rounded-2xl border border-brand-muted/40 bg-white">
            {pickable.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-brand-brown/60">No matching items.</li>
            ) : (
              pickable.map((product) => {
                const quantity = quantities[product.id] ?? 0;
                const onHand = stockByProductId[product.id];
                return (
                  <li key={product.id} className={`flex items-center gap-3 px-3 py-2.5 ${quantity > 0 ? 'bg-brand-beige/40' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-brand-dark">{product.name}</p>
                      <p className="text-xs text-brand-brown/60">
                        {[product.color, onHand === undefined ? '' : `${onHand} in stock`].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Less ${product.name}`}
                        disabled={quantity === 0}
                        onClick={() => setQuantity(product.id, quantity - 1)}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-brand-muted/60 text-brand-brown disabled:opacity-30"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        inputMode="numeric"
                        aria-label={`${product.name} stems`}
                        className="h-9 w-12 rounded-lg border border-brand-muted/60 bg-white text-center text-sm"
                        value={quantity || ''}
                        placeholder="0"
                        onChange={(event) => setQuantity(product.id, Number(event.target.value.replace(/\D/g, '')))}
                      />
                      <button
                        type="button"
                        aria-label={`More ${product.name}`}
                        onClick={() => setQuantity(product.id, quantity + 1)}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-brand-muted/60 text-brand-brown"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <label className="mt-4 block text-sm font-medium text-brand-brown">
            Note <span className="text-xs font-normal text-brand-brown/60">(optional)</span>
            <input
              className="flower-input mt-1.5"
              value={notes}
              maxLength={200}
              placeholder="e.g. Wilted after the weekend"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>

          {loggedForDay.length ? (
            <section className="mt-5">
              <h4 className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-accent">Already logged for this day</h4>
              <ul className="mt-2 space-y-2">
                {loggedForDay.map((order) => (
                  <li key={order.id} className="flex items-start gap-3 rounded-xl border border-brand-muted/40 bg-white px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="text-brand-dark">
                        {order.items.map((item) => `${item.quantity} ${item.item_name}`).join(', ')}
                      </p>
                      <p className="text-xs text-brand-brown/60">
                        {order.created_by_name}
                        {order.notes ? ` · ${order.notes}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(order)}
                      disabled={saving}
                      className="rounded-full p-1.5 text-red-700 hover:bg-red-50"
                      aria-label="Remove entry"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {message ? <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{message}</p> : null}
          {error ? <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
        </div>

        <div className="border-t border-brand-muted/40 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mb-2 flex justify-between text-sm">
            <span className="text-brand-brown/70">
              {totalStems} stem{totalStems === 1 ? '' : 's'} · Sales ₱0
            </span>
            {canViewOwnerReportMetrics ? (
              <span className="text-brand-brown/70">Cost {PRICE_FORMATTER.format(totalCost)}</span>
            ) : null}
          </div>
          <button type="button" className="flower-btn-primary w-full" disabled={saving || totalStems === 0 || !branchId} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save spoilage'}
          </button>
        </div>
      </div>

      <FlowerConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove this spoilage entry?"
        message="The stems go back into stock and the cost is removed from COGS."
        confirmLabel="Remove"
        destructive
        busy={saving}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && void remove(removeTarget)}
      />
    </div>
  );
}
