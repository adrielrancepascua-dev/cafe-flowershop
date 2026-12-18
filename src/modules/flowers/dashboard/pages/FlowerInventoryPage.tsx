import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  adjustFlowerInventory,
  cancelFlowerTransferRequest,
  confirmFlowerTransferRequest,
  createFlowerTransferRequest,
  listFlowerBranches,
  listFlowerInventoryMovements,
  listFlowerInventoryStock,
  listFlowerTransferRequests,
  rejectFlowerTransferRequest,
  updateFlowerTransferRequestBilling,
} from '../../../../services/flowers/inventory';
import { getFlowerOrder } from '../../../../services/flowers/orders';
import { useFlowerAuth } from '../../../../lib/auth/FlowerAuthContext';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import type {
  FlowerBranchOption,
  FlowerInventoryMovementRow,
  FlowerInventoryStockRow,
  FlowerTransferRequest,
  FlowerTransferRequestItem,
} from '../../shared/types/flower-inventory';
import FlowerPageHeader from '../../shared/components/FlowerPageHeader';
import FlowerInventoryStockPrint from '../components/FlowerPrintableInventoryStockPanel';
import FlowerPrintControls from '../../shared/components/FlowerPrintControls';
import { FlowerBranchTransferPrintDocument } from '../../shared/components/FlowerThermalPrint';
import { Minus, Plus, ArrowLeftRight, Package, ChevronDown, Check, X, Trash2, Search } from 'lucide-react';
import FlowerInventoryProductLogPanel from '../components/FlowerInventoryProductLogPanel';
import FlowerConfirmDialog from '../components/FlowerConfirmDialog';
import { listFlowerOrders, forceRunInventoryDeductions } from '../../../../services/flowers/orders';
import { soldPendingDeductionByProductId } from '../../shared/utils/flower-daily-inventory';
import {
  INVENTORY_AUTO_DEDUCT_PAUSED,
} from '../../shared/utils/flower-inventory-deduct';
import {
  dedupeInventoryMovementRows,
  formatInventoryMovementActor,
  formatInventoryMovementTimestamp,
  parseFlowerTimestamp,
  toManilaDateKeyFromDate,
  INVENTORY_MOVEMENT_TYPE_BADGES,
  INVENTORY_MOVEMENT_TYPE_LABELS,
  parseInventoryMovementOrderId,
  parseInventoryMovementReceiver,
  PRICE_FORMATTER,
  resolveInventoryMovementReceiver,
} from '../../shared/utils/flower-format';
import {
  compareInventoryStockRows,
  flowerProductColorSwatchClass,
  formatInventoryStockLabel,
  groupInventoryStockByFlowerType,
  groupInventoryStockMisc,
  normalizeFlowerProductColor,
} from '../../shared/utils/flower-product-colors';
import {
  FLOWER_PRODUCT_KIND_LABELS,
  normalizeFlowerProductKind,
  type FlowerProductKind,
} from '../../shared/utils/flower-product-kind';
import {
  MISC_PRODUCT_CATEGORIES,
  MISC_PRODUCT_CATEGORY_LABELS,
  miscCategoryFromFlowerType,
  type MiscProductCategory,
} from '../../shared/utils/flower-misc-category';
import { summarizeUnpaidTransferBalances } from '../../shared/utils/flower-transfer-billing';
import TransferRequestAdminBillingPanel from '../components/TransferRequestAdminBillingPanel';
import { useScheduledInventoryDeduction } from '../hooks/useScheduledInventoryDeduction';
import { isStaffInventoryLockTime } from '../../shared/utils/flower-inventory-lock';

function aggregateStockByProduct(rows: FlowerInventoryStockRow[]): FlowerInventoryStockRow[] {
  const totals = new Map<string, FlowerInventoryStockRow>();

  for (const row of rows) {
    const existing = totals.get(row.product_id);
    if (existing) {
      existing.on_hand += row.on_hand;
      continue;
    }

    totals.set(row.product_id, {
      ...row,
      branch_id: 'all',
      branch_name: 'All branches',
      on_hand: row.on_hand,
      last_updated: null,
    });
  }

  return [...totals.values()].sort(compareInventoryStockRows);
}

function InventoryColorVariantLabel({ color }: { color: string }) {
  const normalizedColor = normalizeFlowerProductColor(color);

  return (
    <div className="flex min-w-0 items-center gap-2 pl-2 sm:pl-4">
      <span
        className={`h-3.5 w-3.5 shrink-0 rounded-full ${flowerProductColorSwatchClass(normalizedColor)}`}
        aria-hidden="true"
      />
      <span className="inline-flex rounded-full border border-brand-muted/45 bg-white px-2.5 py-0.5 text-xs font-semibold text-brand-dark">
        {normalizedColor}
      </span>
    </div>
  );
}

function InventoryFlowerCategoryHeader({
  flowerType,
  rows,
  expanded,
  onToggle,
  onOpenLog,
}: {
  flowerType: string;
  rows: FlowerInventoryStockRow[];
  expanded: boolean;
  onToggle: () => void;
  onOpenLog?: (row: FlowerInventoryStockRow) => void;
}) {
  const unitTotal = rows.reduce((sum, row) => sum + row.on_hand, 0);
  const panelId = `inventory-category-${flowerType.replace(/\s+/g, '-').toLowerCase()}`;

  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
      className="flex w-full items-start gap-2 text-left transition hover:opacity-90"
    >
      <ChevronDown
        className={`mt-0.5 h-4 w-4 shrink-0 text-brand-brown/70 transition-transform ${
          expanded ? 'rotate-0' : '-rotate-90'
        }`}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-brand-dark">{flowerType}</p>
          <span className="rounded-full border border-brand-muted/40 bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-brown/70">
            Category
          </span>
        </div>
        <p className="mt-0.5 text-xs text-brand-brown/65">
          {rows.length} colors · {unitTotal} units · {expanded ? 'tap to collapse' : 'tap a color for its log'}
        </p>
        {!expanded ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {rows.map((row) => {
              const normalizedColor = normalizeFlowerProductColor(row.product_color);
              return (
                <button
                  key={row.product_id}
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-full border border-brand-muted/45 bg-white px-2 py-0.5 text-xs font-semibold text-brand-dark hover:border-brand-accent"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenLog?.(row);
                  }}
                >
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${flowerProductColorSwatchClass(normalizedColor)}`}
                    aria-hidden
                  />
                  {normalizedColor}
                  <span className="font-normal text-brand-brown/60">({row.on_hand})</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </button>
  );
}

function InventoryFlowerCategoryMobileGroup({
  section,
  isAllBranchesView,
  isAdmin,
  onAdjust,
  onOpenLog,
}: {
  section: { flowerType: string; rows: FlowerInventoryStockRow[] };
  isAllBranchesView: boolean;
  isAdmin: boolean;
  onAdjust: (
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) => Promise<void>;
  onOpenLog: (row: FlowerInventoryStockRow) => void;
}) {
  const isCategory = section.rows.length > 1;
  const [expanded, setExpanded] = useState(false);
  const panelId = `inventory-category-mobile-${section.flowerType.replace(/\s+/g, '-').toLowerCase()}`;

  if (!isCategory) {
    const row = section.rows[0];
    if (!row) {
      return null;
    }

    return (
      <InventoryFlowerMobileStockCard
        row={row}
        isAllBranchesView={isAllBranchesView}
        isAdmin={isAdmin}
        onAdjust={onAdjust}
        onOpenLog={onOpenLog}
        showColorVariant={false}
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-brand-muted/40 bg-white shadow-sm">
      <div
        className={`bg-gradient-to-r from-brand-beige/70 to-brand-cream/40 px-3 py-3 sm:px-4 ${
          expanded ? 'border-b border-brand-muted/25' : ''
        }`}
      >
        <InventoryFlowerCategoryHeader
          flowerType={section.flowerType}
          rows={section.rows}
          expanded={expanded}
          onToggle={() => setExpanded((current) => !current)}
          onOpenLog={onOpenLog}
        />
      </div>

      {expanded ? (
        <div id={panelId} className="divide-y divide-brand-muted/15 bg-brand-cream/10">
          {section.rows.map((row) => (
            <InventoryFlowerMobileStockCard
              key={isAllBranchesView ? row.product_id : `${row.branch_id}-${row.product_id}-card`}
              row={row}
              isAllBranchesView={isAllBranchesView}
              isAdmin={isAdmin}
              onAdjust={onAdjust}
              onOpenLog={onOpenLog}
              showColorVariant
              nested
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function InventoryFlowerMobileStockCard({
  row,
  isAllBranchesView,
  isAdmin,
  onAdjust,
  onOpenLog,
  showColorVariant,
  nested = false,
}: {
  row: FlowerInventoryStockRow;
  isAllBranchesView: boolean;
  isAdmin: boolean;
  onAdjust: (
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) => Promise<void>;
  onOpenLog: (row: FlowerInventoryStockRow) => void;
  showColorVariant: boolean;
  nested?: boolean;
}) {
  return (
    <div className={nested ? 'px-4 py-3' : 'flower-card p-4'}>
      <button
        type="button"
        onClick={() => onOpenLog(row)}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <div className="min-w-0 flex-1">
          {showColorVariant ? (
            <InventoryColorVariantLabel color={row.product_color} />
          ) : (
            <InventoryStockRowLabel name={row.product_name} color={row.product_color} />
          )}
          <p className="mt-1 text-xs text-brand-brown/70">
            {isAllBranchesView ? 'All branches total' : row.branch_name}
            <span className="text-brand-accent"> · tap for log</span>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs font-medium uppercase tracking-wide text-brand-brown/60">
            {isAllBranchesView ? 'Total on hand' : 'On hand'}
          </p>
          <p
            className={`text-2xl font-bold leading-tight ${
              row.on_hand < 0 ? 'text-red-700' : 'text-brand-dark'
            }`}
          >
            {row.on_hand}
          </p>
        </div>
      </button>
      {isAdmin && !isAllBranchesView ? (
        <div className="mt-4 border-t border-brand-muted/30 pt-4">
          <StockAdjustControls branchId={row.branch_id} productId={row.product_id} onAdjust={onAdjust} />
        </div>
      ) : null}
    </div>
  );
}

function InventoryFlowerCategoryDesktopGroup({
  section,
  isAllBranchesView,
  isAdmin,
  stockTableColSpan,
  onAdjust,
  onOpenLog,
}: {
  section: { flowerType: string; rows: FlowerInventoryStockRow[] };
  isAllBranchesView: boolean;
  isAdmin: boolean;
  stockTableColSpan: number;
  onAdjust: (
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) => Promise<void>;
  onOpenLog: (row: FlowerInventoryStockRow) => void;
}) {
  const isCategory = section.rows.length > 1;
  const [expanded, setExpanded] = useState(false);

  if (!isCategory) {
    const row = section.rows[0];
    if (!row) {
      return null;
    }

    return (
      <InventoryFlowerDesktopStockRow
        row={row}
        isAllBranchesView={isAllBranchesView}
        isAdmin={isAdmin}
        onAdjust={onAdjust}
        onOpenLog={onOpenLog}
        showColorVariant={false}
      />
    );
  }

  return (
    <Fragment>
      <tr className="border-t border-brand-muted/30 bg-brand-beige/25">
        <td colSpan={stockTableColSpan} className="px-3 py-2.5">
          <InventoryFlowerCategoryHeader
            flowerType={section.flowerType}
            rows={section.rows}
            expanded={expanded}
            onToggle={() => setExpanded((current) => !current)}
            onOpenLog={onOpenLog}
          />
        </td>
      </tr>
      {expanded
        ? section.rows.map((row) => (
            <InventoryFlowerDesktopStockRow
              key={isAllBranchesView ? row.product_id : `${row.branch_id}-${row.product_id}`}
              row={row}
              isAllBranchesView={isAllBranchesView}
              isAdmin={isAdmin}
              onAdjust={onAdjust}
              onOpenLog={onOpenLog}
              showColorVariant
              nested
            />
          ))
        : null}
    </Fragment>
  );
}

function InventoryFlowerDesktopStockRow({
  row,
  isAllBranchesView,
  isAdmin,
  onAdjust,
  onOpenLog,
  showColorVariant,
  nested = false,
}: {
  row: FlowerInventoryStockRow;
  isAllBranchesView: boolean;
  isAdmin: boolean;
  onAdjust: (
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) => Promise<void>;
  onOpenLog: (row: FlowerInventoryStockRow) => void;
  showColorVariant: boolean;
  nested?: boolean;
}) {
  return (
    <tr className={`border-t border-brand-muted/30 ${nested ? 'bg-brand-cream/10' : ''}`}>
      {isAllBranchesView ? null : (
        <td className="px-3 py-2 whitespace-nowrap">{row.branch_name}</td>
      )}
      <td className="min-w-[10rem] px-3 py-2">
        <button type="button" className="text-left hover:opacity-80" onClick={() => onOpenLog(row)}>
          {showColorVariant ? (
            <InventoryColorVariantLabel color={row.product_color} />
          ) : (
            <InventoryStockRowLabel name={row.product_name} color={row.product_color} />
          )}
          <span className="mt-0.5 block text-[11px] font-medium text-brand-accent">View log</span>
        </button>
      </td>
      <td className={`px-3 py-2 font-semibold ${row.on_hand < 0 ? 'text-red-700' : ''}`}>{row.on_hand}</td>
      {isAdmin && !isAllBranchesView ? (
        <td className="min-w-[16rem] px-3 py-2">
          <StockAdjustControls
            branchId={row.branch_id}
            productId={row.product_id}
            onAdjust={onAdjust}
            layout="inline"
          />
        </td>
      ) : null}
    </tr>
  );
}

function InventoryStockRowLabel({ name, color }: { name: string; color: string }) {
  const normalizedColor = normalizeFlowerProductColor(color);

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        className={`h-3.5 w-3.5 shrink-0 rounded-full ${flowerProductColorSwatchClass(normalizedColor)}`}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="font-medium text-brand-dark">{name}</p>
        <p className="text-xs text-brand-brown/65">{normalizedColor}</p>
      </div>
    </div>
  );
}

function InventoryMiscRowLabel({ name }: { name: string }) {
  return <p className="font-medium text-brand-dark">{name}</p>;
}

function StockAdjustControls({
  branchId,
  productId,
  onAdjust,
  layout = 'stacked',
}: {
  branchId: string;
  productId: string;
  onAdjust: (
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) => Promise<void>;
  layout?: 'stacked' | 'inline';
}) {
  const [quantity, setQuantity] = useState('1');

  function bump(delta: number) {
    const current = Number(quantity);
    const next = Number.isFinite(current) ? current + delta : 1;
    setQuantity(String(Math.max(1, next)));
  }

  async function apply(movementType: 'stock_in' | 'stock_out') {
    const parsed = Number(quantity);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }

    await onAdjust(branchId, productId, movementType, parsed);
  }

  return layout === 'inline' ? (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="inline-flex items-center rounded-xl border border-brand-muted/70 bg-white">
        <button
          type="button"
          aria-label="Decrease quantity"
          className="flex h-9 w-9 items-center justify-center text-brand-brown hover:bg-brand-beige/60"
          onClick={() => bump(-1)}
        >
          <Minus className="h-4 w-4" />
        </button>
        <input
          type="text"
          inputMode="numeric"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value.replace(/[^\d]/g, ''))}
          className="h-9 w-12 border-x border-brand-muted/70 bg-transparent text-center text-sm font-semibold text-brand-dark outline-none"
        />
        <button
          type="button"
          aria-label="Increase quantity"
          className="flex h-9 w-9 items-center justify-center text-brand-brown hover:bg-brand-beige/60"
          onClick={() => bump(1)}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <button
        type="button"
        className="flower-btn-secondary px-2 py-1.5 text-xs"
        onClick={() => void apply('stock_in')}
      >
        Stock in
      </button>
      <button
        type="button"
        className="flower-btn-secondary px-2 py-1.5 text-xs"
        onClick={() => void apply('stock_out')}
      >
        Stock out
      </button>
      <p className="basis-full text-[11px] text-brand-brown/60">
        Sales deduct when the order is finished (walk-in on save). 7:00 PM catches finished leftovers only — not Not started drafts. Stock out is for waste or corrections only.
      </p>
    </div>
  ) : (
    <div className="flex w-full flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-brand-brown/70">Quantity</span>
        <div className="inline-flex items-center rounded-xl border border-brand-muted/70 bg-white">
          <button
            type="button"
            aria-label="Decrease quantity"
            className="flex h-9 w-9 items-center justify-center text-brand-brown hover:bg-brand-beige/60"
            onClick={() => bump(-1)}
          >
            <Minus className="h-4 w-4" />
          </button>
          <input
            type="text"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value.replace(/[^\d]/g, ''))}
            className="h-9 w-12 border-x border-brand-muted/70 bg-transparent text-center text-sm font-semibold text-brand-dark outline-none"
          />
          <button
            type="button"
            aria-label="Increase quantity"
            className="flex h-9 w-9 items-center justify-center text-brand-brown hover:bg-brand-beige/60"
            onClick={() => bump(1)}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="flower-btn-secondary w-full px-2 py-2 text-xs"
          onClick={() => void apply('stock_in')}
        >
          Stock in
        </button>
        <button
          type="button"
          className="flower-btn-secondary w-full px-2 py-2 text-xs"
          onClick={() => void apply('stock_out')}
        >
          Stock out
        </button>
      </div>
      <p className="text-[11px] text-brand-brown/60">
        Sales deduct when the order is finished (walk-in on save). 7:00 PM catches finished leftovers only — not Not started drafts. Stock out is for waste or corrections only.
      </p>
    </div>
  );
}

type TransferHistoryTab = 'confirmed' | 'cancelled';

const TRANSFER_HISTORY_TABS: Array<{ id: TransferHistoryTab; label: string }> = [
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'cancelled', label: 'Cancelled' },
];

function formatTransferDate(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }

  return parseFlowerTimestamp(iso).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const TRANSFER_STATUS_BADGES: Record<
  FlowerTransferRequest['status'],
  { label: string; className: string }
> = {
  pending: { label: 'Pending', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  confirmed: { label: 'Confirmed', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  rejected: { label: 'Rejected', className: 'border-red-200 bg-red-50 text-red-700' },
  cancelled: { label: 'Cancelled', className: 'border-brand-muted/50 bg-brand-beige/40 text-brand-brown/70' },
};

type TransferCartLine = {
  productId: string;
  quantity: number;
  productName: string;
  productKind: string;
  productColor: string;
  productFlowerType: string;
  onHand: number;
};

function transferRequestTotalUnits(request: FlowerTransferRequest): number {
  return request.items.reduce((sum, item) => sum + item.quantity, 0);
}

function transferRequestSummary(request: FlowerTransferRequest): string {
  if (request.items.length === 0) {
    return 'No items';
  }

  if (request.items.length === 1) {
    const item = request.items[0];
    return `${item.quantity} × ${item.product_name}`;
  }

  return `${request.items.length} products · ${transferRequestTotalUnits(request)} units`;
}

function groupTransferRequestItems(items: FlowerTransferRequestItem[]) {
  const groups = new Map<string, FlowerTransferRequestItem[]>();

  for (const item of items) {
    const kind = normalizeFlowerProductKind(item.product_kind);
    const fallbackType = item.product_name.split('·')[0]?.trim() || item.product_name;
    const groupName =
      kind === 'flower'
        ? item.product_flower_type?.trim() || fallbackType
        : item.product_flower_type?.trim() || 'Misc items';
    const key = `${kind}:${groupName}`;
    const existing = groups.get(key) ?? [];
    existing.push(item);
    groups.set(key, existing);
  }

  return [...groups.entries()]
    .map(([key, groupedItems]) => {
      const first = groupedItems[0];
      const groupName =
        normalizeFlowerProductKind(first?.product_kind) === 'flower'
          ? first?.product_flower_type?.trim() || first?.product_name || 'Flowers'
          : first?.product_flower_type?.trim() || 'Misc items';
      const totalUnits = groupedItems.reduce((sum, item) => sum + item.quantity, 0);
      return { key, groupName, items: groupedItems, totalUnits };
    })
    .sort((a, b) => a.groupName.localeCompare(b.groupName));
}

function TransferStatusBadge({ status }: { status: FlowerTransferRequest['status'] }) {
  const badge = TRANSFER_STATUS_BADGES[status];

  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badge.className}`}
    >
      {badge.label}
    </span>
  );
}

function TransferRequestItemLabel({ item }: { item: FlowerTransferRequestItem }) {
  const isFlower = normalizeFlowerProductKind(item.product_kind) === 'flower';
  const color = normalizeFlowerProductColor(item.product_color);

  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-brand-dark">
      {isFlower ? (
        <span
          className={`h-3 w-3 shrink-0 rounded-full ${flowerProductColorSwatchClass(color)}`}
          aria-hidden
        />
      ) : null}
      {item.product_name}
      {isFlower ? <span className="font-normal text-brand-brown/70">· {color}</span> : null}
    </span>
  );
}

function TransferCartLineLabel({ line }: { line: TransferCartLine }) {
  const isFlower = normalizeFlowerProductKind(line.productKind) === 'flower';
  const color = normalizeFlowerProductColor(line.productColor);

  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-brand-dark">
      {isFlower ? (
        <span
          className={`h-3 w-3 shrink-0 rounded-full ${flowerProductColorSwatchClass(color)}`}
          aria-hidden
        />
      ) : null}
      {line.productName}
      {isFlower ? <span className="font-normal text-brand-brown/70">· {color}</span> : null}
    </span>
  );
}

function TransferRequestCard({
  request,
  actions,
  pendingActionId,
  onResolve,
  onPrint,
  isAdmin = false,
  billingSavingId = null,
  onBillingSave,
}: {
  request: FlowerTransferRequest;
  actions: Array<'confirm' | 'reject' | 'cancel'>;
  pendingActionId: string | null;
  onResolve: (request: FlowerTransferRequest, action: 'confirm' | 'reject' | 'cancel') => void;
  onPrint?: (request: FlowerTransferRequest) => void;
  isAdmin?: boolean;
  billingSavingId?: string | null;
  onBillingSave?: (input: {
    requestId: string;
    total_cost: number | null;
    cost_paid: boolean;
    note: string;
  }) => Promise<void>;
}) {
  const busy = pendingActionId === request.id;

  return (
    <li className="rounded-xl border border-brand-muted/40 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-brand-dark">{request.from_branch_name}</span>
            <ArrowLeftRight className="h-3.5 w-3.5 text-brand-brown/60" aria-hidden />
            <span className="font-semibold text-brand-dark">{request.to_branch_name}</span>
            <TransferStatusBadge status={request.status} />
          </div>
          <p className="mt-1.5 space-y-1.5 text-sm">
            {request.items.map((item) => (
              <span
                key={item.id}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-brand-muted/30 bg-brand-cream/20 px-2.5 py-1.5"
              >
                <TransferRequestItemLabel item={item} />
                <span className="rounded-full border border-brand-muted/40 bg-white px-2 py-0.5 text-xs font-semibold text-brand-dark">
                  {item.quantity} units
                </span>
              </span>
            ))}
          </p>
          <p className="mt-1.5 text-xs text-brand-brown/60">
            {request.items.length} products · {transferRequestTotalUnits(request)} units total
          </p>
          <p className="mt-1 text-xs text-brand-brown/60">
            Filed by {request.requested_by_name}
            {request.note ? ` · ${request.note}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {actions.includes('confirm') ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(request, 'confirm')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              Confirm received
            </button>
          ) : null}
          {actions.includes('reject') ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(request, 'reject')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </button>
          ) : null}
          {actions.includes('cancel') ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onResolve(request, 'cancel')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-muted/60 bg-white px-3 py-1.5 text-xs font-semibold text-brand-brown transition hover:bg-brand-beige/50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-3.5 w-3.5" />
              Cancel request
            </button>
          ) : null}
          {onPrint ? (
            <FlowerPrintControls
              compact
              label="Print slip"
              showSizeHint={false}
              onPrint={() => onPrint(request)}
            />
          ) : null}
        </div>
      </div>
      {isAdmin && onBillingSave ? (
        <TransferRequestAdminBillingPanel
          request={request}
          saving={billingSavingId === request.id}
          onSave={async (input) => onBillingSave({ requestId: request.id, ...input })}
        />
      ) : null}
    </li>
  );
}

function TransferRequestInbox({
  incoming,
  outgoing,
  isAdmin,
  loading,
  pendingActionId,
  billingSavingId,
  onResolve,
  onPrint,
  onBillingSave,
}: {
  incoming: FlowerTransferRequest[];
  outgoing: FlowerTransferRequest[];
  isAdmin: boolean;
  loading: boolean;
  pendingActionId: string | null;
  billingSavingId: string | null;
  onResolve: (request: FlowerTransferRequest, action: 'confirm' | 'reject' | 'cancel') => void;
  onPrint?: (request: FlowerTransferRequest) => void;
  onBillingSave?: (input: {
    requestId: string;
    total_cost: number | null;
    cost_paid: boolean;
    note: string;
  }) => Promise<void>;
}) {
  return (
    <div className="mt-5 space-y-5">
      <section className="rounded-2xl border border-brand-muted/40 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-brand-dark">
            {isAdmin ? 'Pending approvals' : 'Incoming requests to confirm'}
          </h3>
          {incoming.length > 0 ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
              {incoming.length}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-brand-brown/70">
          {isAdmin
            ? 'Confirm once the receiving branch has the stock in hand. Stock is added on confirmation.'
            : 'Another branch is sending you stock. Confirm once it arrives to add it to your inventory.'}
        </p>
        {loading && incoming.length === 0 ? (
          <p className="mt-3 text-sm text-brand-brown/60">Loading requests…</p>
        ) : incoming.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {incoming.map((request) => (
              <TransferRequestCard
                key={request.id}
                request={request}
                actions={['confirm', 'reject']}
                pendingActionId={pendingActionId}
                onResolve={onResolve}
                onPrint={onPrint}
                isAdmin={isAdmin}
                billingSavingId={billingSavingId}
                onBillingSave={onBillingSave}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-brand-muted/40 px-3 py-4 text-center text-sm text-brand-brown/60">
            No incoming requests waiting for confirmation.
          </p>
        )}
      </section>

      {!isAdmin ? (
        <section className="rounded-2xl border border-brand-muted/40 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-brand-dark">Your outgoing requests</h3>
            {outgoing.length > 0 ? (
              <span className="rounded-full bg-brand-beige/60 px-2 py-0.5 text-xs font-semibold text-brand-brown">
                {outgoing.length}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-brand-brown/70">
            Waiting for the receiving branch to confirm. You can cancel to return the stock to your branch.
          </p>
          {outgoing.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {outgoing.map((request) => (
                <TransferRequestCard
                  key={request.id}
                  request={request}
                  actions={['cancel']}
                  pendingActionId={pendingActionId}
                  onResolve={onResolve}
                  onPrint={onPrint}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-lg border border-dashed border-brand-muted/40 px-3 py-4 text-center text-sm text-brand-brown/60">
              You have no pending outgoing requests.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}

type InventoryTab = 'stock' | 'transfer';

async function loadOrderReceiverLookup(
  movements: FlowerInventoryMovementRow[],
): Promise<Map<string, string>> {
  const orderIds = new Set<string>();

  for (const movement of movements) {
    if (movement.movement_type !== 'order_deduct') {
      continue;
    }

    if (parseInventoryMovementReceiver(movement.note)) {
      continue;
    }

    const orderId = parseInventoryMovementOrderId(movement.note);
    if (orderId) {
      orderIds.add(orderId);
    }
  }

  const lookup = new Map<string, string>();

  await Promise.all(
    [...orderIds].map(async (orderId) => {
      const order = await getFlowerOrder(orderId);
      if (order?.receiver.trim()) {
        lookup.set(orderId, order.receiver.trim());
      }
    }),
  );

  return lookup;
}

function InventoryMovementCard({
  movement,
  showBranch,
  orderReceiverById,
}: {
  movement: FlowerInventoryMovementRow;
  showBranch: boolean;
  orderReceiverById: ReadonlyMap<string, string>;
}) {
  const typeLabel = INVENTORY_MOVEMENT_TYPE_LABELS[movement.movement_type] ?? movement.movement_type;
  const typeBadgeClass =
    INVENTORY_MOVEMENT_TYPE_BADGES[movement.movement_type] ??
    'border-brand-muted/40 bg-white text-brand-brown';
  const orderId = parseInventoryMovementOrderId(movement.note);
  const receiver =
    movement.movement_type === 'order_deduct'
      ? resolveInventoryMovementReceiver(movement.note, orderReceiverById)
      : null;
  const detailNote =
    movement.movement_type === 'order_deduct' || !movement.note.trim() ? '' : movement.note;

  return (
    <li className="rounded-xl border border-brand-muted/35 bg-white px-3 py-3 shadow-sm sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-brand-dark">{movement.product_name}</p>
          {receiver ? (
            <p className="mt-0.5 text-sm font-medium text-brand-brown/85">For {receiver}</p>
          ) : null}
          {showBranch ? (
            <p className="mt-0.5 text-xs text-brand-brown/65">{movement.branch_name}</p>
          ) : null}
        </div>
        <span
          className={`inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${typeBadgeClass}`}
        >
          {typeLabel}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-lg border border-brand-muted/40 bg-brand-cream/30 px-2.5 py-1 text-sm font-bold text-brand-dark">
          {movement.movement_type === 'stock_out' || movement.movement_type === 'transfer_out'
            ? '−'
            : movement.movement_type === 'order_deduct'
              ? '−'
              : '+'}
          {movement.quantity}
        </span>
        <span className="text-xs text-brand-brown/70">
          {movement.previous_on_hand} → {movement.new_on_hand} on hand
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-brand-brown/65">
        <span>{formatInventoryMovementTimestamp(movement.created_at)}</span>
        <span aria-hidden>·</span>
        <span className="font-medium text-brand-brown/80">{formatInventoryMovementActor(movement)}</span>
        {orderId ? (
          <>
            <span aria-hidden>·</span>
            <span className="font-medium text-brand-brown/80">Order {orderId}</span>
          </>
        ) : null}
        {detailNote ? (
          <>
            <span aria-hidden>·</span>
            <span>{detailNote}</span>
          </>
        ) : null}
      </div>
    </li>
  );
}

function InventoryRecentMovementsPanel({
  movements,
  branchLabel,
  showBranch,
  orderReceiverById,
}: {
  movements: FlowerInventoryMovementRow[];
  branchLabel: string;
  showBranch: boolean;
  orderReceiverById: ReadonlyMap<string, string>;
}) {
  const [search, setSearch] = useState('');
  const dedupedMovements = useMemo(() => dedupeInventoryMovementRows(movements), [movements]);

  const filteredMovements = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return dedupedMovements;
    }

    return dedupedMovements.filter((movement) => {
      const orderId = parseInventoryMovementOrderId(movement.note);
      const receiver = resolveInventoryMovementReceiver(movement.note, orderReceiverById);
      const haystack = [
        movement.product_name,
        movement.branch_name,
        INVENTORY_MOVEMENT_TYPE_LABELS[movement.movement_type] ?? movement.movement_type,
        movement.note,
        movement.created_by_name,
        orderId,
        receiver,
        String(movement.quantity),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [dedupedMovements, orderReceiverById, search]);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-brand-dark">Recent movements</h3>
          <p className="mt-1 text-xs text-brand-brown/60">{branchLabel}</p>
        </div>
        <p className="text-xs text-brand-brown/60">
          {filteredMovements.length} of {dedupedMovements.length} shown
        </p>
      </div>

      <label className="relative mt-3 block">
        <span className="sr-only">Search movements</span>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-brand-brown/45"
          aria-hidden
        />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search product, recipient, order ID, or movement type..."
          className="flower-input w-full pl-9"
        />
      </label>

      <ul className="mt-3 space-y-2">
        {filteredMovements.length > 0 ? (
          filteredMovements.map((movement) => (
            <InventoryMovementCard
              key={movement.id}
              movement={movement}
              showBranch={showBranch}
              orderReceiverById={orderReceiverById}
            />
          ))
        ) : (
          <li className="rounded-xl border border-dashed border-brand-muted/40 px-3 py-6 text-center text-sm text-brand-brown/60">
            {dedupedMovements.length === 0
              ? 'No movements recorded yet.'
              : 'No movements match your search.'}
          </li>
        )}
      </ul>
    </div>
  );
}

function useStaffInventoryLockTime(): boolean {
  const [locked, setLocked] = useState(() => isStaffInventoryLockTime());

  useEffect(() => {
    const timer = window.setInterval(() => setLocked(isStaffInventoryLockTime()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return locked;
}

function FlowerInventoryLockedNotice() {
  return (
    <div className="animate-fade-in">
      <FlowerPageHeader label="Inventory" title="Inventory is locked" />
      <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <p className="font-semibold text-amber-900">Inventory is closed from 5:00 PM until midnight.</p>
        <p className="mt-2 text-sm text-amber-900/80">
          This is count time. Please count the flowers and gift items by hand and submit them in Daily count. File
          transfers before 5 PM. Inventory opens again at midnight.
        </p>
        <Link to="/dashboard/flowers/daily-count" className="flower-btn-primary mt-4 inline-flex">
          Go to Daily count
        </Link>
      </div>
    </div>
  );
}

export default function FlowerInventoryPage() {
  const { isAdmin, isLoading: authLoading } = useFlowerAuth();
  const lockTime = useStaffInventoryLockTime();

  if (!authLoading && !isAdmin && lockTime) {
    return <FlowerInventoryLockedNotice />;
  }

  return <FlowerInventoryPageContent />;
}

function FlowerInventoryPageContent() {
  const { user, isAdmin, isLoading: authLoading } = useFlowerAuth();
  const staffBranchId = !isAdmin ? user?.branch_id ?? null : null;
  const [branches, setBranches] = useState<FlowerBranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('all');
  const branchFilterInitializedRef = useRef(false);
  const [stockRows, setStockRows] = useState<FlowerInventoryStockRow[]>([]);
  const [movementRows, setMovementRows] = useState<FlowerInventoryMovementRow[]>([]);
  const [orderReceiverById, setOrderReceiverById] = useState<Map<string, string>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [transferMessage, setTransferMessage] = useState('');
  const [transferErrorMessage, setTransferErrorMessage] = useState('');

  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [transferKind, setTransferKind] = useState<FlowerProductKind>('flower');
  const [transferFlowerType, setTransferFlowerType] = useState('');
  const [transferProductId, setTransferProductId] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferCart, setTransferCart] = useState<TransferCartLine[]>([]);
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  // Ref guard: a fast double tap fires submit twice before React re-renders the disabled button.
  const transferSubmitLockRef = useRef(false);
  const [activeTab, setActiveTab] = useState<InventoryTab>('stock');
  const [stockKindTab, setStockKindTab] = useState<FlowerProductKind>('flower');
  const [colorFilter, setColorFilter] = useState('all');
  const [miscCategoryFilter, setMiscCategoryFilter] = useState<MiscProductCategory>('wrappers');
  const [fromBranchStock, setFromBranchStock] = useState<FlowerInventoryStockRow[]>([]);
  const [fromBranchStockLoading, setFromBranchStockLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isFirstLoadRef = useRef(true);
  const [transferRequests, setTransferRequests] = useState<FlowerTransferRequest[]>([]);
  const [transferRequestsLoading, setTransferRequestsLoading] = useState(false);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [billingSavingId, setBillingSavingId] = useState<string | null>(null);
  const [transferHistoryTab, setTransferHistoryTab] = useState<TransferHistoryTab>('confirmed');
  const [printTransferRequest, setPrintTransferRequest] = useState<FlowerTransferRequest | null>(null);
  const [logRow, setLogRow] = useState<FlowerInventoryStockRow | null>(null);
  const [stockOutConfirm, setStockOutConfirm] = useState<{
    branchId: string;
    productId: string;
    productName: string;
    quantity: number;
    pendingSold: number;
  } | null>(null);
  const [stockOutConfirmBusy, setStockOutConfirmBusy] = useState(false);
  const [forceDeductBusy, setForceDeductBusy] = useState(false);
  const forceDeductLockRef = useRef(false);

  async function loadData() {
    const isFirstLoad = isFirstLoadRef.current;

    if (isFirstLoad) {
      setLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const stockBranchId = selectedBranchId === 'all' ? undefined : selectedBranchId;
      const movementBranchId =
        activeTab === 'transfer' ? undefined : stockBranchId;
      const [branchList, stocks, movements] = await Promise.all([
        listFlowerBranches(),
        listFlowerInventoryStock({ branchId: stockBranchId }),
        listFlowerInventoryMovements({ branchId: movementBranchId, limit: 60 }),
      ]);
      setBranches(branchList);
      setStockRows(stocks);
      setMovementRows(movements);
      const receiverLookup = await loadOrderReceiverLookup(movements);
      setOrderReceiverById(receiverLookup);
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Failed to load inventory.'));
    } finally {
      setLoading(false);
      setIsRefreshing(false);
      isFirstLoadRef.current = false;
    }
  }

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!branchFilterInitializedRef.current) {
      branchFilterInitializedRef.current = true;
      if (staffBranchId) {
        setSelectedBranchId(staffBranchId);
        return;
      }
    }

    void loadData();
  }, [selectedBranchId, activeTab, authLoading, staffBranchId]);

  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;
  useScheduledInventoryDeduction(() => {
    void loadDataRef.current();
  });

  useEffect(() => {
    setColorFilter('all');
  }, [selectedBranchId, stockKindTab]);

  useEffect(() => {
    if (!fromBranchId) {
      setFromBranchStock([]);
      setFromBranchStockLoading(false);
      return;
    }

    setFromBranchStockLoading(true);
    void listFlowerInventoryStock({ branchId: fromBranchId })
      .then(setFromBranchStock)
      .finally(() => {
        setFromBranchStockLoading(false);
      });
  }, [fromBranchId]);

  useEffect(() => {
    if (staffBranchId && fromBranchId !== staffBranchId) {
      setFromBranchId(staffBranchId);
    }
  }, [staffBranchId, fromBranchId]);

  async function loadTransferRequests() {
    setTransferRequestsLoading(true);
    try {
      const requests = await listFlowerTransferRequests({
        ...(staffBranchId ? { branchId: staffBranchId } : {}),
        includeBilling: isAdmin,
      });
      setTransferRequests(requests);
    } catch (error) {
      setTransferErrorMessage(
        extractSupabaseErrorMessage(error, 'Failed to load transfer requests.'),
      );
    } finally {
      setTransferRequestsLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading || activeTab !== 'transfer') {
      return;
    }

    void loadTransferRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, authLoading, staffBranchId, isAdmin]);

  const isAllBranchesView = selectedBranchId === 'all';

  const displayStock = useMemo(() => {
    if (!isAllBranchesView) {
      return stockRows;
    }

    return aggregateStockByProduct(stockRows);
  }, [isAllBranchesView, stockRows]);

  const kindFilteredDisplayStock = useMemo(() => {
    return displayStock.filter((row) => row.product_kind === stockKindTab);
  }, [displayStock, stockKindTab]);

  const filteredDisplayStock = useMemo(() => {
    if (stockKindTab === 'misc') {
      return kindFilteredDisplayStock.filter(
        (row) => miscCategoryFromFlowerType(row.product_flower_type) === miscCategoryFilter,
      );
    }

    if (colorFilter === 'all') {
      return kindFilteredDisplayStock;
    }

    return kindFilteredDisplayStock.filter(
      (row) => normalizeFlowerProductColor(row.product_color) === colorFilter,
    );
  }, [colorFilter, kindFilteredDisplayStock, miscCategoryFilter, stockKindTab]);

  const stockByFlowerType = useMemo(
    () => groupInventoryStockByFlowerType(filteredDisplayStock),
    [filteredDisplayStock],
  );
  const miscStockRows = useMemo(
    () => groupInventoryStockMisc(filteredDisplayStock),
    [filteredDisplayStock],
  );

  const availableColorFilters = useMemo(
    () =>
      [...new Set(kindFilteredDisplayStock.map((row) => normalizeFlowerProductColor(row.product_color)))].sort(
        (left, right) => left.localeCompare(right),
      ),
    [kindFilteredDisplayStock],
  );

  const totalUnitsOnHand = useMemo(
    () => filteredDisplayStock.reduce((sum, row) => sum + row.on_hand, 0),
    [filteredDisplayStock],
  );

  const stockTableColSpan = isAllBranchesView ? 2 : isAdmin ? 4 : 3;

  const selectedBranchName =
    branches.find((branch) => branch.id === selectedBranchId)?.name ?? 'All branches';

  const fromBranchName = branches.find((branch) => branch.id === fromBranchId)?.name ?? '';

  const pendingTransferRequests = useMemo(
    () => transferRequests.filter((request) => request.status === 'pending'),
    [transferRequests],
  );

  const incomingTransferRequests = useMemo(
    () =>
      pendingTransferRequests.filter((request) =>
        staffBranchId ? request.to_branch_id === staffBranchId : true,
      ),
    [pendingTransferRequests, staffBranchId],
  );

  const outgoingTransferRequests = useMemo(
    () =>
      pendingTransferRequests.filter((request) =>
        staffBranchId ? request.from_branch_id === staffBranchId : false,
      ),
    [pendingTransferRequests, staffBranchId],
  );

  const resolvedTransferRequests = useMemo(
    () => transferRequests.filter((request) => request.status !== 'pending'),
    [transferRequests],
  );

  const transferHistoryCounts = useMemo(() => {
    const counts = { confirmed: 0, cancelled: 0 };

    for (const request of resolvedTransferRequests) {
      if (request.status === 'confirmed') {
        counts.confirmed += 1;
      } else if (request.status === 'cancelled') {
        counts.cancelled += 1;
      }
    }

    return counts;
  }, [resolvedTransferRequests]);

  const filteredResolvedTransferRequests = useMemo(
    () => resolvedTransferRequests.filter((request) => request.status === transferHistoryTab),
    [resolvedTransferRequests, transferHistoryTab],
  );

  const unpaidTransferBalances = useMemo(
    () => (isAdmin ? summarizeUnpaidTransferBalances(transferRequests) : []),
    [isAdmin, transferRequests],
  );

  const inboxIncomingRequests = isAdmin ? pendingTransferRequests : incomingTransferRequests;

  const transferFlowerSections = useMemo(
    () =>
      groupInventoryStockByFlowerType(
        fromBranchStock.filter(
          (row) =>
            row.product_is_active && normalizeFlowerProductKind(row.product_kind) === 'flower',
        ),
      ),
    [fromBranchStock],
  );

  const transferMiscProducts = useMemo(
    () =>
      groupInventoryStockMisc(
        fromBranchStock.filter(
          (row) =>
            row.product_is_active && normalizeFlowerProductKind(row.product_kind) === 'misc',
        ),
      ),
    [fromBranchStock],
  );

  const transferColorOptions = useMemo(() => {
    if (!transferFlowerType) {
      return [];
    }

    return (
      transferFlowerSections.find((section) => section.flowerType === transferFlowerType)?.rows ??
      []
    );
  }, [transferFlowerSections, transferFlowerType]);

  const selectedTransferRow = useMemo(() => {
    if (!transferProductId) {
      return null;
    }

    return fromBranchStock.find((row) => row.product_id === transferProductId) ?? null;
  }, [fromBranchStock, transferProductId]);

  const selectedTransferOnHand = selectedTransferRow?.on_hand ?? null;

  const transferQtyNumber = Number(transferQty) || 0;
  const transferWillGoNegative =
    selectedTransferOnHand !== null && transferQtyNumber > selectedTransferOnHand;

  function sanitizeTransferQty(rawValue: string): string {
    const digits = rawValue.replace(/[^\d]/g, '');
    if (!digits) {
      return '';
    }

    return String(Math.max(1, Number(digits)));
  }

  async function applyStockAdjustment(
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) {
    await adjustFlowerInventory({ branchId, productId, movementType, quantity });
    setMessage(`${movementType === 'stock_in' ? 'Stock in' : 'Stock out'} recorded.`);
    setErrorMessage('');
    await loadData();
  }

  async function handleAdjust(
    branchId: string,
    productId: string,
    movementType: 'stock_in' | 'stock_out',
    quantity: number,
  ) {
    try {
      if (movementType === 'stock_out') {
        const todayKey = toManilaDateKeyFromDate();
        const orders = await listFlowerOrders({
          branchId,
          scheduledFrom: todayKey,
          scheduledTo: todayKey,
        });
        const pendingSold =
          soldPendingDeductionByProductId(orders, todayKey, branchId).get(productId) ?? 0;

        if (pendingSold > 0) {
          const productName =
            stockRows.find((row) => row.branch_id === branchId && row.product_id === productId)
              ?.product_name ?? 'this item';
          setStockOutConfirm({
            branchId,
            productId,
            productName,
            quantity,
            pendingSold,
          });
          return;
        }
      }

      await applyStockAdjustment(branchId, productId, movementType, quantity);
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Adjustment failed.'));
    }
  }

  async function confirmStockOutAnyway() {
    if (!stockOutConfirm) {
      return;
    }

    setStockOutConfirmBusy(true);
    try {
      await applyStockAdjustment(
        stockOutConfirm.branchId,
        stockOutConfirm.productId,
        'stock_out',
        stockOutConfirm.quantity,
      );
      setStockOutConfirm(null);
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Adjustment failed.'));
    } finally {
      setStockOutConfirmBusy(false);
    }
  }

  async function refreshTransferData() {
    await Promise.all([loadData(), loadTransferRequests()]);
    if (fromBranchId) {
      const refreshedStock = await listFlowerInventoryStock({ branchId: fromBranchId });
      setFromBranchStock(refreshedStock);
    }
  }

  async function handleCreateTransferRequest(event: React.FormEvent) {
    event.preventDefault();

    if (!fromBranchId || !toBranchId) {
      setTransferErrorMessage('Select source and destination branches.');
      setTransferMessage('');
      return;
    }

    if (transferCart.length === 0) {
      setTransferErrorMessage('Add at least one product to the transfer.');
      setTransferMessage('');
      return;
    }

    if (!user) {
      setTransferErrorMessage('Your session has expired. Please sign in again.');
      return;
    }

    if (transferSubmitLockRef.current) {
      return;
    }
    transferSubmitLockRef.current = true;
    setTransferSubmitting(true);

    try {
      await createFlowerTransferRequest({
        fromBranchId,
        toBranchId,
        items: transferCart.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
        })),
        requestedById: user.id,
        requestedByName: user.display_name,
      });
      setTransferMessage(
        `Transfer request filed with ${transferCart.length} product(s). The receiving branch will confirm once received.`,
      );
      setTransferErrorMessage('');
      setMessage('');
      resetTransferSelection();
      setTransferCart([]);
      await refreshTransferData();
    } catch (error) {
      setTransferErrorMessage(extractSupabaseErrorMessage(error, 'Transfer request failed.'));
      setTransferMessage('');
    } finally {
      transferSubmitLockRef.current = false;
      setTransferSubmitting(false);
    }
  }

  function handleAddToTransferCart() {
    const quantity = Number(transferQty);

    if (!fromBranchId || !transferProductId || quantity <= 0) {
      setTransferErrorMessage('Choose a product and quantity before adding.');
      setTransferMessage('');
      return;
    }

    if (!selectedTransferRow) {
      setTransferErrorMessage('Selected product is no longer available.');
      return;
    }

    setTransferCart((current) => {
      const existing = current.find((line) => line.productId === transferProductId);
      if (existing) {
        return current.map((line) =>
          line.productId === transferProductId
            ? { ...line, quantity: line.quantity + quantity }
            : line,
        );
      }

      return [
        ...current,
        {
          productId: transferProductId,
          quantity,
          productName: selectedTransferRow.product_name,
          productKind: selectedTransferRow.product_kind,
          productColor: selectedTransferRow.product_color,
          productFlowerType: selectedTransferRow.product_flower_type,
          onHand: selectedTransferRow.on_hand,
        },
      ];
    });

    setTransferErrorMessage('');
    setTransferMessage('');
    resetTransferSelection();
  }

  function handleRemoveFromTransferCart(productId: string) {
    setTransferCart((current) => current.filter((line) => line.productId !== productId));
  }

  async function handleSaveTransferBilling(input: {
    requestId: string;
    total_cost: number | null;
    cost_paid: boolean;
    note: string;
  }) {
    setBillingSavingId(input.requestId);
    setTransferErrorMessage('');
    setTransferMessage('');

    try {
      await updateFlowerTransferRequestBilling(input);
      setTransferMessage('Transfer billing saved.');
      await loadTransferRequests();
    } catch (error) {
      setTransferErrorMessage(extractSupabaseErrorMessage(error, 'Failed to save transfer billing.'));
    } finally {
      setBillingSavingId(null);
    }
  }

  async function handleResolveTransferRequest(
    request: FlowerTransferRequest,
    action: 'confirm' | 'reject' | 'cancel',
  ) {
    if (!user) {
      setTransferErrorMessage('Your session has expired. Please sign in again.');
      return;
    }

    setPendingActionId(request.id);
    setTransferErrorMessage('');
    setTransferMessage('');

    try {
      const payload = {
        requestId: request.id,
        resolvedById: user.id,
        resolvedByName: user.display_name,
      };

      if (action === 'confirm') {
        await confirmFlowerTransferRequest(payload);
        setTransferMessage(
          `Confirmed ${transferRequestSummary(request)} into ${request.to_branch_name}.`,
        );
      } else if (action === 'reject') {
        await rejectFlowerTransferRequest(payload);
        setTransferMessage(`Rejected transfer request. Stock returned to ${request.from_branch_name}.`);
      } else {
        await cancelFlowerTransferRequest(payload);
        setTransferMessage(`Cancelled transfer request. Stock returned to ${request.from_branch_name}.`);
      }

      await refreshTransferData();
    } catch (error) {
      setTransferErrorMessage(extractSupabaseErrorMessage(error, 'Could not update the request.'));
    } finally {
      setPendingActionId(null);
    }
  }

  function resetTransferSelection() {
    setTransferFlowerType('');
    setTransferProductId('');
    setTransferQty('1');
  }

  function clearTransferCart() {
    setTransferCart([]);
    clearTransferFeedback();
  }

  function clearTransferFeedback() {
    setTransferErrorMessage('');
    setTransferMessage('');
  }

  const isStockView = activeTab === 'stock';
  const canPrintBranchStock = isStockView && !isAllBranchesView;

  return (
    <div className="animate-fade-in">
      <div className="print:hidden">
      <FlowerPageHeader
        label="Inventory"
        title="Branch Stock"
        description={
          isAdmin
            ? isAllBranchesView
              ? stockKindTab === 'flower'
                ? 'Flower totals across Dagupan, San Carlos, and Urdaneta. Select a branch to adjust stock.'
                : 'Miscellaneous totals by category. Select a branch to stock in wrappers or gift items.'
              : stockKindTab === 'flower'
                ? 'Flower stock grouped by type with colors in order. Finished sales deduct on walk-in save or when marked done; 7:00 PM / Run order deduct now only catch finished leftovers. Use Stock out only for waste, damage, or corrections.'
                : 'Stock in or out wrappers and gift items for this branch. Finished sales deduct when completed; Stock out is for waste or corrections only.'
            : isAllBranchesView
              ? stockKindTab === 'flower'
                ? 'Combined flower totals across all branches.'
                : 'Combined wrappers and gift item totals across all branches.'
              : stockKindTab === 'flower'
                ? 'View-only flower stock for this branch.'
                : 'View-only wrappers and gift item stock for this branch.'
        }
      />

      {isAdmin ? (
        <div className="mt-3">
          <button
            type="button"
            disabled={forceDeductBusy || INVENTORY_AUTO_DEDUCT_PAUSED}
            onClick={async () => {
              if (forceDeductBusy || forceDeductLockRef.current || INVENTORY_AUTO_DEDUCT_PAUSED) {
                return;
              }
              forceDeductLockRef.current = true;
              setForceDeductBusy(true);
              setMessage('');
              setErrorMessage('');
              try {
                const count = await forceRunInventoryDeductions();
                await loadData();
                if (count > 0) {
                  setMessage(`Order deduct done — ${count} finished order(s) deducted.`);
                } else {
                  setMessage(
                    'Checked — restored any wrongly deducted Not started/Ready drafts; no finished orders pending.',
                  );
                }
              } catch (err) {
                setErrorMessage(extractSupabaseErrorMessage(err, 'Order deduct failed.'));
              } finally {
                forceDeductLockRef.current = false;
                setForceDeductBusy(false);
              }
            }}
            className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark disabled:opacity-50"
          >
            {forceDeductBusy ? 'Deducting…' : 'Run order deduct now'}
          </button>
        </div>
      ) : null}

      <div className="mt-4 inline-flex rounded-xl border border-brand-muted/50 bg-white p-1">
        <button
          type="button"
          onClick={() => setActiveTab('stock')}
          className={`flower-pill flex items-center gap-1.5 ${activeTab === 'stock' ? 'flower-pill-active' : 'flower-pill-inactive'}`}
        >
          <Package className="h-3.5 w-3.5" />
          Stock levels
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('transfer')}
          className={`flower-pill flex items-center gap-1.5 ${activeTab === 'transfer' ? 'flower-pill-active' : 'flower-pill-inactive'}`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Inter-branch transfer
        </button>
      </div>

      {message && activeTab === 'stock' ? (
        <p className="mt-3 text-sm text-emerald-700">{message}</p>
      ) : null}
      {errorMessage && activeTab === 'stock' ? (
        <p className="mt-3 text-sm text-red-700">{errorMessage}</p>
      ) : null}

      {loading && stockRows.length === 0 ? (
        <p className="mt-6 text-sm text-brand-brown/60">Loading inventory...</p>
      ) : activeTab === 'transfer' ? (
        <>
          {transferErrorMessage ? (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {transferErrorMessage}
            </p>
          ) : null}
          {transferMessage ? (
            <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {transferMessage}
            </p>
          ) : null}

          {isAdmin && unpaidTransferBalances.length > 0 ? (
            <section className="mt-4 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-brand-dark">Unpaid branch balances</h3>
              <p className="mt-1 text-sm text-brand-brown/70">
                Confirmed transfers with a cost on file that are not marked paid yet.
              </p>
              <ul className="mt-3 space-y-2">
                {unpaidTransferBalances.map((row) => (
                  <li
                    key={`${row.from_branch_id}:${row.to_branch_id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-white/80 px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-brand-dark">
                      {row.to_branch_name} owes {row.from_branch_name}
                    </span>
                    <span className="text-brand-brown/75">
                      {PRICE_FORMATTER.format(row.unpaid_total)} · {row.unpaid_count} transfer
                      {row.unpaid_count === 1 ? '' : 's'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <TransferRequestInbox
            incoming={inboxIncomingRequests}
            outgoing={outgoingTransferRequests}
            isAdmin={isAdmin}
            loading={transferRequestsLoading}
            pendingActionId={pendingActionId}
            billingSavingId={billingSavingId}
            onResolve={handleResolveTransferRequest}
            onPrint={setPrintTransferRequest}
            onBillingSave={isAdmin ? handleSaveTransferBilling : undefined}
          />

          <form
            onSubmit={handleCreateTransferRequest}
            className="mt-6 rounded-2xl border border-brand-muted/40 bg-brand-cream/20 p-4 sm:p-5"
          >
            <h3 className="text-sm font-semibold text-brand-dark">File a transfer request</h3>
            <p className="mt-1 text-sm text-brand-brown/70">
              Add one or more products, then file the request. Stock leaves the source branch right away
              and is only added to the receiving branch once they confirm it arrived.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-sm font-medium text-brand-brown">
                  From branch
                  <select
                    value={fromBranchId}
                    onChange={(e) => {
                      setFromBranchId(e.target.value);
                      resetTransferSelection();
                      setTransferCart([]);
                      clearTransferFeedback();
                    }}
                    className="flower-input mt-1.5"
                    required
                    disabled={Boolean(staffBranchId)}
                  >
                    <option value="">Select branch</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                  {staffBranchId ? (
                    <span className="mt-1 block text-xs text-brand-brown/60">
                      You can only send from your branch.
                    </span>
                  ) : null}
                </label>
                <label className="block text-sm font-medium text-brand-brown">
                  To branch
                  <select
                    value={toBranchId}
                    onChange={(e) => {
                      setToBranchId(e.target.value);
                      clearTransferFeedback();
                    }}
                    className="flower-input mt-1.5"
                    required
                  >
                    <option value="">Select branch</option>
                    {branches
                      .filter((b) => b.id !== fromBranchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                  </select>
                </label>
              </div>
              <div className="mt-4 rounded-2xl border border-brand-muted/35 bg-white/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-brand-dark">Add products</h4>
                  <div className="inline-flex rounded-xl border border-brand-muted/50 bg-white p-1">
                    {(['flower', 'misc'] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          setTransferKind(kind);
                          resetTransferSelection();
                          clearTransferFeedback();
                        }}
                        className={`flower-pill ${transferKind === kind ? 'flower-pill-active' : 'flower-pill-inactive'}`}
                      >
                        {FLOWER_PRODUCT_KIND_LABELS[kind]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {transferKind === 'flower' ? (
                  <>
                    <label className="block text-sm font-medium text-brand-brown">
                      Flower type
                      <select
                        value={transferFlowerType}
                        onChange={(e) => {
                          setTransferFlowerType(e.target.value);
                          setTransferProductId('');
                          setTransferQty('1');
                          clearTransferFeedback();
                        }}
                        className="flower-input mt-1.5"
                        disabled={!fromBranchId || fromBranchStockLoading}
                      >
                        <option value="">
                          {!fromBranchId
                            ? 'Select source branch first'
                            : fromBranchStockLoading
                              ? 'Loading stock...'
                              : transferFlowerSections.length === 0
                                ? 'No flowers at this branch'
                                : 'Select flower type'}
                        </option>
                        {transferFlowerSections.map((section) => {
                          const totalOnHand = section.rows.reduce((sum, row) => sum + row.on_hand, 0);

                          return (
                            <option key={section.flowerType} value={section.flowerType}>
                              {section.flowerType} ({section.rows.length} colors · {totalOnHand} on hand)
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-brand-brown">
                      Color
                      <select
                        value={transferProductId}
                        onChange={(e) => {
                          setTransferProductId(e.target.value);
                          setTransferQty((current) => sanitizeTransferQty(current || '1'));
                          clearTransferFeedback();
                        }}
                        className="flower-input mt-1.5"
                        disabled={!transferFlowerType || transferColorOptions.length === 0}
                      >
                        <option value="">
                          {!transferFlowerType
                            ? 'Select flower type first'
                            : transferColorOptions.length === 0
                              ? 'No colors available'
                              : 'Select color'}
                        </option>
                        {transferColorOptions.map((row) => (
                          <option key={row.product_id} value={row.product_id}>
                            {normalizeFlowerProductColor(row.product_color)} ({row.on_hand} on hand)
                          </option>
                        ))}
                      </select>
                      {transferProductId && selectedTransferRow ? (
                        <p className="mt-1.5 flex items-center gap-2 text-xs text-brand-brown/70">
                          <span
                            className={`h-3 w-3 rounded-full ${flowerProductColorSwatchClass(
                              normalizeFlowerProductColor(selectedTransferRow.product_color),
                            )}`}
                            aria-hidden
                          />
                          Transferring {formatInventoryStockLabel(selectedTransferRow)}
                        </p>
                      ) : null}
                    </label>
                  </>
                ) : (
                  <label className="block text-sm font-medium text-brand-brown sm:col-span-2">
                    Wrapper / gift item
                    <select
                      value={transferProductId}
                      onChange={(e) => {
                        setTransferProductId(e.target.value);
                        setTransferQty((current) => sanitizeTransferQty(current || '1'));
                        clearTransferFeedback();
                      }}
                      className="flower-input mt-1.5"
                      disabled={!fromBranchId || fromBranchStockLoading}
                    >
                      <option value="">
                        {!fromBranchId
                          ? 'Select source branch first'
                          : fromBranchStockLoading
                            ? 'Loading stock...'
                            : transferMiscProducts.length === 0
                              ? 'No misc items at this branch'
                              : 'Select item'}
                      </option>
                      {transferMiscProducts.map((row) => (
                        <option key={row.product_id} value={row.product_id}>
                          {row.product_name} ({row.on_hand} on hand)
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm font-medium text-brand-brown">
                  Quantity
                  <input
                    type="text"
                    inputMode="numeric"
                    value={transferQty}
                    onChange={(e) => {
                      setTransferQty(sanitizeTransferQty(e.target.value));
                      clearTransferFeedback();
                    }}
                    className="flower-input mt-1.5"
                    disabled={!transferProductId}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleAddToTransferCart}
                    disabled={!transferProductId}
                    className="flower-btn-secondary w-full"
                  >
                    Add to transfer
                  </button>
                </div>
              </div>
              {transferProductId && selectedTransferOnHand !== null ? (
                <p
                  className={`mt-3 text-xs ${
                    transferWillGoNegative ? 'text-amber-800' : 'text-brand-brown/70'
                  }`}
                >
                  {selectedTransferOnHand} on hand at {fromBranchName}
                  {selectedTransferRow ? ` for ${formatInventoryStockLabel(selectedTransferRow)}` : ''}
                  {transferWillGoNegative ? ' — source branch will go negative' : ''}
                </p>
              ) : fromBranchId && !fromBranchStockLoading ? (
                <p className="mt-3 text-xs text-brand-brown/60">
                  {transferKind === 'flower'
                    ? transferFlowerSections.length === 0
                      ? `No active flowers at ${fromBranchName}.`
                      : 'Choose a flower type and color, then add it to the transfer.'
                    : transferMiscProducts.length === 0
                      ? `No wrappers or gift items at ${fromBranchName}.`
                      : 'Choose an item, then add it to the transfer.'}
                </p>
              ) : null}
              </div>

              <div className="mt-4 rounded-2xl border border-brand-muted/35 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-brand-dark">
                    Products in this transfer
                    {transferCart.length > 0 ? (
                      <span className="ml-2 text-xs font-normal text-brand-brown/60">
                        {transferCart.length} item{transferCart.length === 1 ? '' : 's'} ·{' '}
                        {transferCart.reduce((sum, line) => sum + line.quantity, 0)} units
                      </span>
                    ) : null}
                  </h4>
                  {transferCart.length > 0 ? (
                    <button
                      type="button"
                      onClick={clearTransferCart}
                      className="text-xs font-semibold text-brand-brown/70 transition hover:text-brand-dark"
                    >
                      Clear all
                    </button>
                  ) : null}
                </div>
                {transferCart.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {transferCart.map((line) => (
                      <li
                        key={line.productId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-muted/30 bg-brand-cream/15 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <TransferCartLineLabel line={line} />
                          <p className="mt-0.5 text-xs text-brand-brown/60">
                            {line.onHand} on hand at {fromBranchName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full border border-brand-muted/40 bg-white px-2.5 py-0.5 text-xs font-semibold text-brand-dark">
                            {line.quantity} units
                          </span>
                          <button
                            type="button"
                            aria-label="Remove from transfer"
                            onClick={() => handleRemoveFromTransferCart(line.productId)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-muted/50 text-brand-brown/70 transition hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 rounded-lg border border-dashed border-brand-muted/40 px-3 py-4 text-center text-sm text-brand-brown/60">
                    No products added yet. Pick a flower or misc item above, then tap Add to transfer.
                  </p>
                )}
                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    disabled={transferCart.length === 0 || !toBranchId || transferSubmitting}
                    className="flower-btn-primary w-full sm:w-auto disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {transferSubmitting ? 'Filing…' : 'File transfer request'}
                  </button>
                </div>
              </div>
          </form>

          <div className="mt-6">
            <h3 className="text-sm font-semibold text-brand-dark">Transfer request history</h3>
            <div className="mt-3 inline-flex max-w-full flex-wrap rounded-xl border border-brand-muted/50 bg-white p-1">
              {TRANSFER_HISTORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTransferHistoryTab(tab.id)}
                  className={`flower-pill flex items-center gap-1.5 ${
                    transferHistoryTab === tab.id ? 'flower-pill-active' : 'flower-pill-inactive'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      transferHistoryTab === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-brand-beige/70 text-brand-brown/75'
                    }`}
                  >
                    {transferHistoryCounts[tab.id]}
                  </span>
                </button>
              ))}
            </div>
            <ul className="mt-3 space-y-3 text-sm text-brand-brown/80">
              {filteredResolvedTransferRequests.length > 0 ? (
                filteredResolvedTransferRequests.map((request) => (
                  <li
                    key={request.id}
                    className="rounded-xl border border-brand-muted/30 bg-white px-3 py-3 sm:px-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <TransferStatusBadge status={request.status} />
                          <span className="font-medium text-brand-dark">
                            {request.from_branch_name} → {request.to_branch_name}
                          </span>
                          <span>· {transferRequestSummary(request)}</span>
                          {request.resolved_by_name ? (
                            <span className="text-xs text-brand-brown/60">by {request.resolved_by_name}</span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-brand-brown/65">
                          Transfer date: {formatTransferDate(request.resolved_at ?? request.created_at)}
                        </p>
                      </div>
                      <FlowerPrintControls
                        compact
                        label="Print slip"
                        showSizeHint={false}
                        onPrint={() => setPrintTransferRequest(request)}
                      />
                    </div>
                    <details className="mt-2 rounded-lg border border-brand-muted/30 bg-brand-cream/15 px-3 py-2">
                      <summary className="cursor-pointer text-xs font-semibold text-brand-brown/75">
                        View transferred items ({request.items.length})
                      </summary>
                      <div className="mt-2 space-y-2">
                        {groupTransferRequestItems(request.items).map((group) => (
                          <details
                            key={group.key}
                            className="rounded-lg border border-brand-muted/25 bg-white px-2.5 py-2"
                          >
                            <summary className="cursor-pointer text-xs font-semibold text-brand-dark">
                              {group.groupName} ({group.items.length}) · {group.totalUnits} units
                            </summary>
                            <ul className="mt-2 space-y-1.5">
                              {group.items.map((item) => (
                                <li
                                  key={item.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-muted/20 bg-brand-cream/15 px-2.5 py-1.5"
                                >
                                  <TransferRequestItemLabel item={item} />
                                  <span className="rounded-full border border-brand-muted/40 bg-white px-2 py-0.5 text-xs font-semibold text-brand-dark">
                                    {item.quantity} units
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ))}
                      </div>
                    </details>
                    {isAdmin ? (
                      <TransferRequestAdminBillingPanel
                        request={request}
                        saving={billingSavingId === request.id}
                        onSave={async (input) =>
                          handleSaveTransferBilling({ requestId: request.id, ...input })
                        }
                      />
                    ) : null}
                  </li>
                ))
              ) : (
                <li className="rounded-lg border border-dashed border-brand-muted/40 px-3 py-6 text-center text-brand-brown/60">
                  {transferHistoryTab === 'confirmed'
                    ? 'No confirmed transfer requests yet.'
                    : 'No cancelled transfer requests yet.'}
                </li>
              )}
            </ul>
          </div>
        </>
      ) : (
        <>
          <div className="mt-4 inline-flex rounded-xl border border-brand-muted/50 bg-white p-1">
            {(['flower', 'misc'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setStockKindTab(kind)}
                className={`flower-pill ${stockKindTab === kind ? 'flower-pill-active' : 'flower-pill-inactive'}`}
              >
                {FLOWER_PRODUCT_KIND_LABELS[kind]}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              className="flower-input max-w-xs"
            >
              <option value="all">All branches</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
            {stockKindTab === 'flower' && availableColorFilters.length > 1 ? (
              <select
                value={colorFilter}
                onChange={(event) => setColorFilter(event.target.value)}
                className="flower-input max-w-[180px]"
              >
                <option value="all">All colors</option>
                {availableColorFilters.map((color) => (
                  <option key={color} value={color}>
                    {color}
                  </option>
                ))}
              </select>
            ) : null}
            {stockKindTab === 'misc' ? (
              <select
                value={miscCategoryFilter}
                onChange={(event) => setMiscCategoryFilter(event.target.value as MiscProductCategory)}
                className="flower-input max-w-[180px]"
              >
                {MISC_PRODUCT_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {MISC_PRODUCT_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <p className="mt-2 text-sm text-brand-brown/70">
            {isAllBranchesView
              ? `Showing combined ${stockKindTab === 'flower' ? 'flower' : MISC_PRODUCT_CATEGORY_LABELS[miscCategoryFilter].toLowerCase()} totals (${totalUnitsOnHand} units on hand).`
              : `Showing ${stockKindTab === 'flower' ? 'flower' : MISC_PRODUCT_CATEGORY_LABELS[miscCategoryFilter].toLowerCase()} stock for ${selectedBranchName} (${totalUnitsOnHand} units on hand)${
                  stockKindTab === 'flower' ? ', grouped by flower type' : ''
                }.`}
            {stockKindTab === 'flower' ? ' Tap a color to see that day’s stock in, stock out, and who did it.' : ' Tap an item to see its daily log.'}
            {isRefreshing ? ' · Updating…' : ''}
          </p>

          <div className="mt-5 space-y-3 md:hidden">
            {stockKindTab === 'flower' ? (
              <>
                {stockByFlowerType.map((section) => (
                  <InventoryFlowerCategoryMobileGroup
                    key={section.flowerType}
                    section={section}
                    isAllBranchesView={isAllBranchesView}
                    isAdmin={isAdmin}
                    onAdjust={handleAdjust}
                    onOpenLog={setLogRow}
                  />
                ))}
                {stockByFlowerType.length === 0 ? (
                  <p className="rounded-xl border border-brand-muted/30 px-3 py-6 text-center text-sm text-brand-brown/60">
                    No flower stock to show for this filter.
                  </p>
                ) : null}
              </>
            ) : (
              <>
                {miscStockRows.map((row) => (
                  <div
                    key={isAllBranchesView ? row.product_id : `${row.branch_id}-${row.product_id}-card`}
                    className="flower-card p-4"
                  >
                    <button
                      type="button"
                      onClick={() => setLogRow(row)}
                      className="flex w-full items-start justify-between gap-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <InventoryMiscRowLabel name={row.product_name} />
                        <p className="mt-1 text-xs text-brand-brown/70">
                          {isAllBranchesView ? 'All branches total' : row.branch_name}
                          <span className="text-brand-accent"> · tap for log</span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs font-medium uppercase tracking-wide text-brand-brown/60">
                          {isAllBranchesView ? 'Total on hand' : 'On hand'}
                        </p>
                        <p className={`text-2xl font-bold leading-tight ${row.on_hand < 0 ? 'text-red-700' : 'text-brand-dark'}`}>
                          {row.on_hand}
                        </p>
                      </div>
                    </button>
                    {isAdmin && !isAllBranchesView ? (
                      <div className="mt-4 border-t border-brand-muted/30 pt-4">
                        <StockAdjustControls
                          branchId={row.branch_id}
                          productId={row.product_id}
                          onAdjust={handleAdjust}
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
                {miscStockRows.length === 0 ? (
                  <p className="rounded-xl border border-brand-muted/30 px-3 py-6 text-center text-sm text-brand-brown/60">
                    No {MISC_PRODUCT_CATEGORY_LABELS[miscCategoryFilter].toLowerCase()} in the catalog yet.
                  </p>
                ) : null}
              </>
            )}
            {isAdmin && !isAllBranchesView && filteredDisplayStock.length > 0 ? (
              <div className="flex justify-end">
                <FlowerPrintControls label="Print stock" showSizeHint={false} />
              </div>
            ) : null}
          </div>

          <div className="mt-5 hidden overflow-x-auto rounded-2xl border border-brand-muted/40 md:block">
            {isAdmin && !isAllBranchesView ? (
              <div className="flex items-center justify-end border-b border-brand-muted/30 bg-brand-beige/20 px-3 py-2">
                <FlowerPrintControls label="Print stock" showSizeHint={false} />
              </div>
            ) : null}
            <table className="min-w-full text-left text-sm">
              <thead className="bg-brand-beige/40 text-brand-brown">
                <tr>
                  {isAllBranchesView ? null : <th className="px-3 py-2">Branch</th>}
                  <th className="min-w-[10rem] px-3 py-2">
                    {stockKindTab === 'flower' ? 'Flower' : 'Item'}
                  </th>
                  <th className="px-3 py-2">{isAllBranchesView ? 'Total on hand' : 'On hand'}</th>
                  {isAdmin && !isAllBranchesView ? (
                    <th className="min-w-[16rem] px-3 py-2">Adjust stock</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {stockKindTab === 'flower' ? (
                  <>
                    {stockByFlowerType.map((section) => (
                      <InventoryFlowerCategoryDesktopGroup
                        key={section.flowerType}
                        section={section}
                        isAllBranchesView={isAllBranchesView}
                        isAdmin={isAdmin}
                        stockTableColSpan={stockTableColSpan}
                        onAdjust={handleAdjust}
                        onOpenLog={setLogRow}
                      />
                    ))}
                    {stockByFlowerType.length === 0 ? (
                      <tr>
                        <td colSpan={stockTableColSpan} className="px-3 py-8 text-center text-brand-brown/60">
                          No flower stock to show for this filter.
                        </td>
                      </tr>
                    ) : null}
                  </>
                ) : (
                  <>
                    {miscStockRows.map((row) => (
                      <tr
                        key={isAllBranchesView ? row.product_id : `${row.branch_id}-${row.product_id}`}
                        className="border-t border-brand-muted/30"
                      >
                        {isAllBranchesView ? null : (
                          <td className="px-3 py-2 whitespace-nowrap">{row.branch_name}</td>
                        )}
                        <td className="min-w-[10rem] px-3 py-2">
                          <button type="button" className="text-left hover:opacity-80" onClick={() => setLogRow(row)}>
                            <InventoryMiscRowLabel name={row.product_name} />
                            <span className="mt-0.5 block text-[11px] font-medium text-brand-accent">View log</span>
                          </button>
                        </td>
                        <td className={`px-3 py-2 font-semibold ${row.on_hand < 0 ? 'text-red-700' : ''}`}>{row.on_hand}</td>
                        {isAdmin && !isAllBranchesView ? (
                          <td className="min-w-[16rem] px-3 py-2">
                            <StockAdjustControls
                              branchId={row.branch_id}
                              productId={row.product_id}
                              onAdjust={handleAdjust}
                              layout="inline"
                            />
                          </td>
                        ) : null}
                      </tr>
                    ))}
                    {miscStockRows.length === 0 ? (
                      <tr>
                        <td colSpan={stockTableColSpan} className="px-3 py-8 text-center text-brand-brown/60">
                          No {MISC_PRODUCT_CATEGORY_LABELS[miscCategoryFilter].toLowerCase()} in the catalog yet.
                        </td>
                      </tr>
                    ) : null}
                  </>
                )}
              </tbody>
            </table>
          </div>

          {isAdmin && isAllBranchesView ? (
            <p className="mt-3 text-sm text-brand-brown/60">
              Select a specific branch above to stock in or stock out. Use the Inter-branch transfer tab to move stock between branches.
            </p>
          ) : null}

          <InventoryRecentMovementsPanel
            movements={movementRows}
            branchLabel={isAllBranchesView ? 'All branches' : selectedBranchName}
            showBranch={isAllBranchesView}
            orderReceiverById={orderReceiverById}
          />
        </>
      )}
      </div>

      {canPrintBranchStock ? (
        <FlowerInventoryStockPrint
          branchId={selectedBranchId}
          branchLabel={selectedBranchName}
          disabled={loading && stockRows.length === 0}
        />
      ) : null}

      {printTransferRequest ? <FlowerBranchTransferPrintDocument request={printTransferRequest} /> : null}

      {logRow ? (
        <FlowerInventoryProductLogPanel
          row={logRow}
          branchId={isAllBranchesView ? undefined : logRow.branch_id}
          showBranch={isAllBranchesView}
          onClose={() => setLogRow(null)}
        />
      ) : null}

      <FlowerConfirmDialog
        open={Boolean(stockOutConfirm)}
        title="Stock out while sales are pending?"
        message={
          stockOutConfirm
            ? `${stockOutConfirm.productName} still has ${stockOutConfirm.pendingSold} sold stem(s) waiting to deduct. Stock out is only for waste, damage, or corrections — not for sales. If you continue, the sale deduct can still run and stock can go down twice.`
            : ''
        }
        confirmLabel="Stock out anyway"
        cancelLabel="Cancel"
        destructive
        busy={stockOutConfirmBusy}
        onConfirm={() => {
          void confirmStockOutAnyway();
        }}
        onCancel={() => {
          if (!stockOutConfirmBusy) {
            setStockOutConfirm(null);
          }
        }}
      />
    </div>
  );
}
