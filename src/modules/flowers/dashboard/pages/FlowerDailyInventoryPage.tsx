import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import { listFlowerBranches } from '../../../../services/flowers/inventory';
import {
  confirmDailyInventoryCount,
  getDailyInventoryWorksheet,
  listDailyInventoryBranchSummaries,
  sendBackDailyInventoryCount,
  submitDailyInventoryCount,
} from '../../../../services/flowers/inventory/flowers-daily-inventory.service';
import { useFlowerAuth } from '../../../../lib/auth/FlowerAuthContext';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import type {
  FlowerDailyInventoryBranchSummary,
  FlowerDailyInventoryWorksheet,
  FlowerDailyInventoryWorksheetLine,
  FlowerDailyStockLevel,
} from '../../shared/types/flower-daily-inventory';
import FlowerPageHeader from '../../shared/components/FlowerPageHeader';
import FlowerConfirmDialog from '../components/FlowerConfirmDialog';
import {
  canEditSubmittedDailyCount,
  DAILY_STOCK_LEVELS,
  isDailyCountSentBack,
  dailyStockLevelLabel,
  formatDailyInventoryVariance,
  groupDailyInventoryWorksheetLines,
  matchesDailyInventorySearch,
  parseDailyInventoryCountInput,
} from '../../shared/utils/flower-daily-inventory';
import {
  flowerProductColorSwatchClass,
  normalizeFlowerProductColor,
} from '../../shared/utils/flower-product-colors';
import { normalizeFlowerProductKind } from '../../shared/utils/flower-product-kind';
import { toDateKey } from '../../shared/utils/flower-format';

function formatCountDateLabel(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function formatSubmittedAt(iso: string): string {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function sanitizeCountInput(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits === '') {
    return '';
  }

  return String(Number(digits));
}

function varianceClass(variance: number | null): string {
  if (variance == null || variance === 0) {
    return 'text-emerald-800';
  }

  return variance < 0 ? 'text-red-700' : 'text-amber-800';
}

function stockLevelClass(level: FlowerDailyStockLevel, selected: boolean): string {
  if (!selected) {
    return 'border-brand-muted/50 bg-white text-brand-brown hover:border-brand-accent';
  }

  if (level === 'out') return 'border-red-300 bg-red-50 text-red-800';
  if (level === 'low') return 'border-amber-300 bg-amber-50 text-amber-900';
  return 'border-emerald-300 bg-emerald-50 text-emerald-800';
}

function levelsFromLines(lines: FlowerDailyInventoryWorksheetLine[]): Record<string, FlowerDailyStockLevel> {
  const next: Record<string, FlowerDailyStockLevel> = {};
  for (const line of lines) {
    if (line.counted_by_level && line.stock_level) {
      next[line.product_id] = line.stock_level;
    }
  }
  return next;
}

function WorksheetLineLabel({ line }: { line: FlowerDailyInventoryWorksheetLine }) {
  const isFlower = normalizeFlowerProductKind(line.product_kind) === 'flower';
  const color = normalizeFlowerProductColor(line.product_color);

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-brand-dark">
      {isFlower ? (
        <span
          className={`h-3 w-3 shrink-0 rounded-full ${flowerProductColorSwatchClass(color)}`}
          aria-hidden
        />
      ) : null}
      <span className="truncate">{line.product_name}</span>
      {isFlower ? <span className="shrink-0 font-normal text-brand-brown/70">· {color}</span> : null}
    </span>
  );
}

export default function FlowerDailyInventoryPage() {
  const { user, isAdmin, isLoading: authLoading } = useFlowerAuth();
  const todayKey = toDateKey(new Date());
  const staffBranchId = !isAdmin ? user?.branch_id ?? null : null;

  const [branches, setBranches] = useState<FlowerBranchOption[]>([]);
  const [countDate, setCountDate] = useState(todayKey);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [summaries, setSummaries] = useState<FlowerDailyInventoryBranchSummary[]>([]);
  const [worksheet, setWorksheet] = useState<FlowerDailyInventoryWorksheet | null>(null);
  const [actualCounts, setActualCounts] = useState<Record<string, string>>({});
  const [stockLevels, setStockLevels] = useState<Record<string, FlowerDailyStockLevel>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Set after a submit attempt with unpicked stock levels: those rows are highlighted.
  const [showMissing, setShowMissing] = useState(false);
  const [scrollToProductId, setScrollToProductId] = useState<string | null>(null);
  const [reviewAction, setReviewAction] = useState<'confirm' | 'send_back' | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);

  const effectiveDate = isAdmin ? countDate : todayKey;
  const effectiveBranchId = isAdmin ? selectedBranchId : staffBranchId ?? '';
  const showAllBranches = isAdmin && selectedBranchId === 'all';
  const showInputs = Boolean(worksheet && (!worksheet.submitted || isEditing));

  useEffect(() => {
    if (authLoading) {
      return;
    }

    void listFlowerBranches().then((branchList) => {
      setBranches(branchList);
      setSelectedBranchId((current) => {
        if (current) {
          return current;
        }

        if (staffBranchId) {
          return staffBranchId;
        }

        return 'all';
      });
    });
  }, [authLoading, staffBranchId]);

  async function loadData() {
    if (!effectiveBranchId && !showAllBranches) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      if (showAllBranches) {
        setSummaries(await listDailyInventoryBranchSummaries({ countDate: effectiveDate }));
        setWorksheet(null);
        setIsEditing(false);
        return;
      }

      const nextWorksheet = await getDailyInventoryWorksheet({
        branchId: effectiveBranchId,
        countDate: effectiveDate,
      });
      setWorksheet(nextWorksheet);
      setIsEditing(false);
      setSearchQuery('');
      setExpandedGroups(new Set());
      setStockLevels(levelsFromLines(nextWorksheet.lines));
      setShowMissing(false);
      setActualCounts(() => {
        const next: Record<string, string> = {};
        for (const line of nextWorksheet.lines) {
          if (line.actual_count != null) {
            next[line.product_id] = String(line.actual_count);
          }
        }
        return next;
      });
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Failed to load daily inventory.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (authLoading) {
      return;
    }

    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, effectiveBranchId, effectiveDate, showAllBranches]);

  const groupedLines = useMemo(() => {
    if (!worksheet) {
      return [];
    }

    const visibleLines = worksheet.lines.filter((line) => matchesDailyInventorySearch(line, searchQuery));
    return groupDailyInventoryWorksheetLines(visibleLines);
  }, [worksheet, searchQuery]);

  function isLineEntered(line: FlowerDailyInventoryWorksheetLine): boolean {
    return line.counted_by_level
      ? Boolean(stockLevels[line.product_id])
      : (actualCounts[line.product_id] ?? '') !== '';
  }

  const enteredCount = worksheet ? worksheet.lines.filter(isLineEntered).length : 0;
  const missingLevelLines = worksheet
    ? worksheet.lines.filter((line) => line.counted_by_level && !stockLevels[line.product_id])
    : [];
  const canSave = Boolean(worksheet && worksheet.lines.length > 0 && user && showInputs);
  const submittedCount = worksheet?.submitted ?? null;
  const canEditSubmitted = canEditSubmittedDailyCount(submittedCount, isAdmin);
  const sentBack = isDailyCountSentBack(submittedCount);
  const confirmed = Boolean(submittedCount?.confirmed_at);

  function toggleGroup(key: string) {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function isGroupExpanded(key: string): boolean {
    return searchQuery.trim().length > 0 || expandedGroups.has(key);
  }

  function startEditing() {
    if (!worksheet) {
      return;
    }

    setActualCounts(() => {
      const next: Record<string, string> = {};
      for (const line of worksheet.lines) {
        next[line.product_id] = line.actual_count == null ? '' : String(line.actual_count);
      }
      return next;
    });
    setStockLevels(levelsFromLines(worksheet.lines));
    setIsEditing(true);
    setMessage('');
  }

  function cancelEditing() {
    if (!worksheet) {
      return;
    }

    setActualCounts(() => {
      const next: Record<string, string> = {};
      for (const line of worksheet.lines) {
        if (line.actual_count != null) {
          next[line.product_id] = String(line.actual_count);
        }
      }
      return next;
    });
    setStockLevels(levelsFromLines(worksheet.lines));
    setIsEditing(false);
  }

  function openConfirm() {
    if (missingLevelLines.length > 0) {
      // Open every group that still has an unpicked item, highlight them, and jump to the first one.
      const missingIds = new Set(missingLevelLines.map((line) => line.product_id));
      const groupsToOpen = groupDailyInventoryWorksheetLines(worksheet?.lines ?? [])
        .filter((group) => group.lines.some((line) => missingIds.has(line.product_id)))
        .map((group) => group.key);
      setSearchQuery('');
      setExpandedGroups((current) => new Set([...current, ...groupsToOpen]));
      setShowMissing(true);
      setErrorMessage('');
      setScrollToProductId(missingLevelLines[0].product_id);
      return;
    }

    setShowMissing(false);
    setErrorMessage('');
    setConfirmOpen(true);
  }

  useEffect(() => {
    if (!scrollToProductId) {
      return;
    }
    document
      .getElementById(`daily-line-${scrollToProductId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setScrollToProductId(null);
  }, [scrollToProductId, expandedGroups]);

  async function handleSubmit() {
    if (!user || !worksheet || !canSave) {
      return;
    }

    setSubmitting(true);
    setErrorMessage('');
    setMessage('');

    try {
      const counts: Record<string, number> = {};
      for (const line of worksheet.lines) {
        if (!line.counted_by_level) {
          counts[line.product_id] = parseDailyInventoryCountInput(actualCounts[line.product_id]);
        }
      }

      await submitDailyInventoryCount({
        branchId: worksheet.branch_id,
        countDate: worksheet.count_date,
        submittedById: user.id,
        submittedByName: user.display_name,
        actualCounts: counts,
        stockLevels,
        actorIsAdmin: isAdmin,
      });
      setConfirmOpen(false);
      setIsEditing(false);
      setMessage(
        isAdmin && worksheet.submitted
          ? 'Daily inventory updated. Stock was not changed.'
          : isAdmin
            ? 'Daily inventory submitted. Blank items were saved as 0.'
            : 'Daily count submitted. Blank items were saved as 0. Reports open once an admin confirms it.',
      );
      await loadData();
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Failed to save daily inventory.'));
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReview() {
    if (!user || !worksheet || !reviewAction) {
      return;
    }

    setReviewBusy(true);
    setErrorMessage('');
    setMessage('');

    try {
      if (reviewAction === 'confirm') {
        await confirmDailyInventoryCount({
          branchId: worksheet.branch_id,
          countDate: worksheet.count_date,
          confirmedById: user.id,
          confirmedByName: user.display_name,
        });
        setMessage(`${worksheet.branch_name} daily count confirmed. Their reports are now open.`);
      } else {
        await sendBackDailyInventoryCount({
          branchId: worksheet.branch_id,
          countDate: worksheet.count_date,
          sentBackByName: user.display_name,
        });
        setMessage(`Sent back to ${worksheet.branch_name}. They can recount and submit again.`);
      }
      setReviewAction(null);
      await loadData();
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Failed to update the daily count.'));
      setReviewAction(null);
    } finally {
      setReviewBusy(false);
    }
  }

  return (
    <div className="animate-fade-in">
      <FlowerPageHeader
        label="Inventory audit"
        title="Daily count"
        description={
          isAdmin
            ? 'Staff count flowers and gift items each day. Fillers and some flowers are marked out / low / well-stocked instead of counted. This does not change stock — review variances here, then adjust Inventory manually if needed.'
            : 'Count each flower color and gift item. For fillers and some flowers, just pick out of stock, low, or well-stocked. Wrappers are skipped. Blank counts save as 0.'
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {isAdmin ? (
          <>
            <input
              type="date"
              value={countDate}
              onChange={(event) => setCountDate(event.target.value)}
              className="flower-input max-w-[180px]"
            />
            <select
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              className="flower-input max-w-[200px]"
            >
              <option value="all">All branches</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <p className="rounded-xl border border-brand-muted/40 bg-brand-cream/30 px-3 py-2 text-sm font-medium text-brand-dark">
              {formatCountDateLabel(todayKey)}
            </p>
            {user?.branch_name ? (
              <p className="rounded-xl border border-brand-brown/20 bg-brand-beige/50 px-3 py-2 text-sm font-semibold text-brand-dark">
                {user.branch_name}
              </p>
            ) : null}
          </>
        )}
      </div>

      {errorMessage ? (
        <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{errorMessage}</p>
      ) : null}
      {message ? (
        <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}

      {!isAdmin && !staffBranchId ? (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Finish first-time setup and choose your branch before submitting a daily count.
        </p>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-brand-brown/60">Loading daily inventory…</p>
      ) : showAllBranches ? (
        <ul className="mt-5 space-y-3">
          {summaries.map((summary) => (
            <li key={summary.branch_id}>
              <button
                type="button"
                onClick={() => setSelectedBranchId(summary.branch_id)}
                className="flower-card w-full p-4 text-left transition hover:border-brand-accent"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-brand-dark">{summary.branch_name}</p>
                    {summary.submitted ? (
                      <>
                        <p className="mt-1 text-xs text-brand-brown/65">
                          Submitted {summary.submitted_at ? formatSubmittedAt(summary.submitted_at) : ''}
                          {summary.submitted_by_name ? ` · ${summary.submitted_by_name}` : ''}
                        </p>
                        {summary.confirmed_at ? (
                          <p className="mt-1 text-xs font-semibold text-emerald-800">
                            Confirmed {formatSubmittedAt(summary.confirmed_at)}
                            {summary.confirmed_by_name ? ` · ${summary.confirmed_by_name}` : ''}
                          </p>
                        ) : summary.sent_back ? (
                          <p className="mt-1 text-xs font-semibold text-red-700">Sent back for recount</p>
                        ) : (
                          <p className="mt-1 text-xs font-semibold text-amber-800">Waiting for your confirmation</p>
                        )}
                      </>
                    ) : (
                      <p className="mt-1 text-xs font-semibold text-amber-800">Not submitted</p>
                    )}
                  </div>
                  {summary.submitted ? (
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
                        {summary.match_count} match
                      </span>
                      <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700">
                        {summary.short_count} short · {summary.short_units} pcs
                      </span>
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
                        {summary.extra_count} extra · {summary.extra_units} pcs
                      </span>
                      {summary.out_count > 0 || summary.low_count > 0 ? (
                        <span className="rounded-full border border-brand-muted/50 bg-white px-2.5 py-1 text-brand-brown">
                          {summary.out_count} out · {summary.low_count} low
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : worksheet ? (
        <>
          {worksheet.submitted ? (
            <div
              className={`mt-5 rounded-2xl border p-4 ${
                sentBack ? 'border-red-200 bg-red-50/70' : 'border-emerald-200 bg-emerald-50/70'
              }`}
            >
              <p className={`text-sm font-semibold ${sentBack ? 'text-red-900' : 'text-emerald-900'}`}>
                {sentBack ? 'Sent back for recount' : 'Submitted'}
              </p>
              <p className={`mt-1 text-sm ${sentBack ? 'text-red-900/80' : 'text-emerald-900/80'}`}>
                {worksheet.submitted.submitted_by_name} · {formatSubmittedAt(worksheet.submitted.submitted_at)}
              </p>
              {confirmed ? (
                <p className="mt-2 inline-flex rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800">
                  Confirmed by {worksheet.submitted.confirmed_by_name} ·{' '}
                  {formatSubmittedAt(worksheet.submitted.confirmed_at as string)}
                </p>
              ) : sentBack ? (
                <p className="mt-2 text-sm text-red-900/85">
                  {worksheet.submitted.sent_back_by_name ?? 'An admin'} sent this back.{' '}
                  {isAdmin
                    ? 'The branch can recount and submit again.'
                    : 'Please recount, tap Recount below, fix the numbers and submit again.'}
                </p>
              ) : (
                <p className="mt-2 inline-flex rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                  {isAdmin ? 'Waiting for your confirmation' : 'Waiting for admin to confirm · Reports open after'}
                </p>
              )}
              {isAdmin ? (
                <p className="mt-2 text-sm text-brand-brown/75">
                  Expected already subtracts today’s completed sales even if deduct has not landed yet. Stock is not
                  changed automatically — use Inventory only for waste, damage, or confirmed corrections (never for
                  sales; sales deduct when the order is finished).
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {isAdmin && !confirmed && !isEditing ? (
                  <button type="button" className="flower-btn-primary text-sm" onClick={() => setReviewAction('confirm')}>
                    Confirm count
                  </button>
                ) : null}
                {isAdmin && !confirmed && !sentBack && !isEditing ? (
                  <button
                    type="button"
                    className="flower-btn-secondary text-sm"
                    onClick={() => setReviewAction('send_back')}
                  >
                    Send back for recount
                  </button>
                ) : null}
                {canEditSubmitted ? (
                  isEditing ? (
                    <button type="button" className="flower-btn-secondary text-sm" onClick={cancelEditing}>
                      Cancel edit
                    </button>
                  ) : (
                    <button type="button" className="flower-btn-secondary text-sm" onClick={startEditing}>
                      {isAdmin ? 'Edit counts' : 'Recount'}
                    </button>
                  )
                ) : null}
                {isAdmin ? (
                  <Link to="/dashboard/flowers/inventory" className="inline-flex items-center text-sm font-semibold text-brand-brown">
                    Open Inventory to adjust →
                  </Link>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="mt-5 text-sm text-brand-brown/70">
              Tap a flower to expand its colors. Leave a count blank if it is 0 — it still submits. For fillers and some
              flowers, tap out of stock, low, or well-stocked instead. Check everything before you submit — you can’t
              edit it after. An admin will check and confirm it.
            </p>
          )}

          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-brown/50" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search flower, color, or gift item"
              className="flower-input pl-9"
            />
          </label>

          <div className="mt-4 space-y-3">
            {groupedLines.length === 0 ? (
              <p className="rounded-xl border border-dashed border-brand-muted/40 px-3 py-6 text-center text-sm text-brand-brown/60">
                No flowers or gift items match that search.
              </p>
            ) : (
              groupedLines.map((group) => {
                const expanded = isGroupExpanded(group.key);
                const panelId = `daily-count-${group.key.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
                const enteredInGroup = group.lines.filter(isLineEntered).length;
                const missingInGroup = showInputs
                  ? group.lines.filter((line) => line.counted_by_level && !stockLevels[line.product_id]).length
                  : 0;

                return (
                  <section
                    key={group.key}
                    className={`rounded-2xl border bg-white ${
                      showMissing && missingInGroup > 0 ? 'border-red-300' : 'border-brand-muted/40'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={panelId}
                      onClick={() => toggleGroup(group.key)}
                      className="flex w-full items-start gap-2 px-4 py-3 text-left"
                    >
                      <ChevronDown
                        className={`mt-0.5 h-4 w-4 shrink-0 text-brand-brown/70 transition-transform ${
                          expanded ? 'rotate-0' : '-rotate-90'
                        }`}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-brand-dark">
                          {group.title}
                          {showMissing && missingInGroup > 0 ? (
                            <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                              {missingInGroup} to pick
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-xs text-brand-brown/65">
                          {group.lines.length} variant{group.lines.length === 1 ? '' : 's'}
                          {showInputs ? ` · ${enteredInGroup} entered` : ''}
                          {expanded ? ' · tap to collapse' : ' · tap to expand'}
                        </p>
                      </div>
                    </button>
                    {expanded ? (
                      <ul id={panelId} className="space-y-2 border-t border-brand-muted/30 px-4 py-3">
                        {group.lines.map((line) => {
                          const isMissing =
                            showMissing && showInputs && line.counted_by_level && !stockLevels[line.product_id];
                          return (
                          <li
                            key={line.product_id}
                            id={`daily-line-${line.product_id}`}
                            className={`flex scroll-mt-24 flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                              isMissing ? 'border-red-300 bg-red-50' : 'border-brand-muted/30 bg-brand-cream/15'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <WorksheetLineLabel line={line} />
                              {isMissing ? (
                                <p className="mt-1 text-xs font-semibold text-red-700">Pick one below</p>
                              ) : null}
                              {isAdmin && worksheet.submitted && !isEditing && line.stock_level == null ? (
                                <p className="mt-1 text-xs text-brand-brown/65">
                                  Expected {line.expected_on_hand}
                                  {line.sold_pending_deduction > 0
                                    ? ` · ${line.sold_pending_deduction} sold pending deduct`
                                    : ''}
                                </p>
                              ) : null}
                            </div>
                            {showInputs && line.counted_by_level ? (
                              <div
                                role="radiogroup"
                                aria-label={`Stock level for ${line.product_name} ${line.product_color}`}
                                className="flex w-full flex-wrap gap-1.5 sm:w-auto"
                              >
                                {DAILY_STOCK_LEVELS.map((option) => {
                                  const selected = stockLevels[line.product_id] === option.value;
                                  return (
                                    <button
                                      key={option.value}
                                      type="button"
                                      role="radio"
                                      aria-checked={selected}
                                      onClick={() =>
                                        setStockLevels((current) => ({ ...current, [line.product_id]: option.value }))
                                      }
                                      className={`min-h-[40px] flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition sm:flex-none ${stockLevelClass(
                                        option.value,
                                        selected,
                                      )}`}
                                    >
                                      {option.label}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : !showInputs && line.stock_level ? (
                              <span
                                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${stockLevelClass(
                                  line.stock_level,
                                  true,
                                )}`}
                              >
                                {dailyStockLevelLabel(line.stock_level)}
                              </span>
                            ) : showInputs ? (
                              <label className="w-24 shrink-0 text-xs font-medium text-brand-brown">
                                Count
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={actualCounts[line.product_id] ?? ''}
                                  onChange={(event) =>
                                    setActualCounts((current) => ({
                                      ...current,
                                      [line.product_id]: sanitizeCountInput(event.target.value),
                                    }))
                                  }
                                  className="flower-input mt-1 text-center text-base font-semibold"
                                  placeholder="0"
                                />
                              </label>
                            ) : (
                              <div className="text-right">
                                <p className="text-lg font-bold text-brand-dark">{line.actual_count}</p>
                                {isAdmin ? (
                                  <p className={`text-xs font-semibold ${varianceClass(line.variance)}`}>
                                    {line.variance == null ? '' : formatDailyInventoryVariance(line.variance)}
                                  </p>
                                ) : null}
                              </div>
                            )}
                          </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </section>
                );
              })
            )}
          </div>

          {showInputs ? (
            <>
            {showMissing && missingLevelLines.length > 0 ? (
              <p className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {missingLevelLines.length} item{missingLevelLines.length === 1 ? '' : 's'} still need out of stock, low,
                or well-stocked. They are marked in red above.
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-brand-brown/70">
                {enteredCount} of {worksheet.lines.length} entered. Blank counts save as 0
                {missingLevelLines.length > 0
                  ? ` · ${missingLevelLines.length} still need out / low / well-stocked`
                  : ''}
                .
              </p>
              <button
                type="button"
                disabled={!canSave || submitting}
                onClick={openConfirm}
                className="flower-btn-primary"
              >
                {worksheet.submitted ? 'Save edited count' : 'Submit daily count'}
              </button>
            </div>
            </>
          ) : null}
        </>
      ) : (
        <p className="mt-6 text-sm text-brand-brown/60">Select a branch to view or submit a daily count.</p>
      )}

      <FlowerConfirmDialog
        open={confirmOpen}
        title={worksheet?.submitted ? 'Save edited count?' : 'Submit daily count?'}
        message={
          isAdmin && worksheet?.submitted
            ? 'This updates the submitted count. Blank items will be saved as 0. Stock will not change automatically.'
            : isAdmin
              ? 'Blank items will be saved as 0. Stock will not change automatically.'
              : 'Blank items will be saved as 0. You can’t edit this after submitting, so check your counts first. An admin will confirm it before Reports open.'
        }
        confirmLabel={submitting ? 'Saving…' : worksheet?.submitted ? 'Save count' : 'Submit count'}
        cancelLabel="Go back"
        busy={submitting}
        onConfirm={() => void handleSubmit()}
        onCancel={() => setConfirmOpen(false)}
      />

      <FlowerConfirmDialog
        open={reviewAction !== null}
        title={reviewAction === 'confirm' ? 'Confirm this daily count?' : 'Send back for recount?'}
        message={
          reviewAction === 'confirm'
            ? `You checked ${worksheet?.branch_name ?? 'this branch'}’s count. Confirming opens their Reports for today.`
            : `${worksheet?.branch_name ?? 'The branch'} will be able to edit and submit the count again. Their Reports stay locked until you confirm.`
        }
        confirmLabel={
          reviewBusy ? 'Saving…' : reviewAction === 'confirm' ? 'Confirm count' : 'Send back'
        }
        cancelLabel="Go back"
        busy={reviewBusy}
        onConfirm={() => void handleReview()}
        onCancel={() => setReviewAction(null)}
      />
    </div>
  );
}
