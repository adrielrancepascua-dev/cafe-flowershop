import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  deleteFlowerAttendanceRecord,
  getFlowerAttendanceSelfieUrl,
  listFlowerAttendanceRecords,
  undoFlowerAttendanceOut,
} from '../../../../services/flowers/attendance';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import type { FlowerAttendancePerson, FlowerAttendanceRecord } from '../../shared/types/flower-attendance';
import {
  attendancePeriodLabels,
  attendancePeriodRange,
  currentAttendancePeriod,
  formatAttendanceDay,
  formatAttendanceMonth,
  formatAttendanceTime,
  isNoOut,
  shiftMonthKey,
  summarizeAttendance,
  type FlowerAttendancePeriod,
} from '../../shared/utils/flower-attendance';
import { toManilaDateKeyFromDate } from '../../shared/utils/flower-format';
import FlowerConfirmDialog from './FlowerConfirmDialog';

function Selfie({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    getFlowerAttendanceSelfieUrl(path)
      .then((next) => !cancelled && setUrl(next))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!path || failed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-brand-beige/50 text-center text-[10px] leading-tight text-brand-brown/50">
        No photo
      </span>
    );
  }
  if (!url) return <span className="h-14 w-14 shrink-0 animate-pulse rounded-lg bg-brand-beige/60" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="shrink-0">
      <img src={url} alt={label} className="h-14 w-14 rounded-lg object-cover" loading="lazy" onError={() => setFailed(true)} />
    </a>
  );
}

type PendingFix = { kind: 'day' | 'out'; record: FlowerAttendanceRecord; name: string };

interface AttendanceSummaryPanelProps {
  people: FlowerAttendancePerson[];
  branches: FlowerBranchOption[];
}

/** Admin and co-admin: days worked per person for a payday period. */
export default function AttendanceSummaryPanel({ people, branches }: AttendanceSummaryPanelProps) {
  const now = new Date();
  const todayKey = toManilaDateKeyFromDate(now);
  const [monthKey, setMonthKey] = useState(todayKey.slice(0, 7));
  const [period, setPeriod] = useState<FlowerAttendancePeriod>(currentAttendancePeriod(todayKey));
  const [branchId, setBranchId] = useState('all');
  const [loaded, setLoaded] = useState<{ key: string; records: FlowerAttendanceRecord[] } | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [fix, setFix] = useState<PendingFix | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const { fromDate, toDate } = attendancePeriodRange(monthKey, period);
  const rangeKey = `${fromDate}_${toDate}`;
  const labels = attendancePeriodLabels(monthKey);

  const load = useCallback(async () => {
    try {
      const records = await listFlowerAttendanceRecords({ fromDate, toDate });
      setErrorMessage('');
      return { key: `${fromDate}_${toDate}`, records };
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Could not load attendance.'));
      return null;
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    let cancelled = false;
    void load().then((next) => {
      if (!cancelled && next) setLoaded(next);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  // Never show one period's days under another period's dates.
  const records = loaded?.key === rangeKey ? loaded.records : null;
  const rows = useMemo(
    () => (records ? summarizeAttendance(people, records, branchId, new Date()) : []),
    [people, records, branchId],
  );
  const branchName = (id: string) => branches.find((branch) => branch.id === id)?.name ?? id;

  async function applyFix() {
    if (!fix) return;
    setBusy(true);
    try {
      if (fix.kind === 'day') await deleteFlowerAttendanceRecord(fix.record);
      else await undoFlowerAttendanceOut(fix.record.id);
      const next = await load();
      if (next) setLoaded(next);
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Could not save the change.'));
    } finally {
      setBusy(false);
      setFix(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-xl border border-brand-muted/50 bg-white">
          <button type="button" aria-label="Previous month" className="flex h-11 w-11 items-center justify-center" onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[130px] text-center text-sm font-semibold text-brand-dark">{formatAttendanceMonth(monthKey)}</span>
          <button
            type="button"
            aria-label="Next month"
            className="flex h-11 w-11 items-center justify-center disabled:opacity-30"
            disabled={monthKey >= todayKey.slice(0, 7)}
            onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="inline-flex rounded-xl border border-brand-muted/50 bg-white p-1" role="group" aria-label="Period">
          {(['first', 'second', 'month'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => setPeriod(value)}
              className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
                period === value ? 'bg-brand-brown text-white' : 'text-brand-brown/70 hover:bg-brand-beige/40'
              }`}
            >
              {labels[value]}
            </button>
          ))}
        </div>
        <select aria-label="Branch" className="flower-input w-auto" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
          <option value="all">All branches</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
      </div>

      {errorMessage ? (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : null}

      {!records ? (
        errorMessage ? null : <p className="mt-6 text-sm text-brand-brown/60">Loading attendance...</p>
      ) : rows.length === 0 ? (
        <p className="mt-6 text-sm text-brand-brown/60">No staff names yet. Add them in the Staff list tab.</p>
      ) : (
        <ul className="mt-4 divide-y divide-brand-muted/30 overflow-hidden rounded-2xl border border-brand-muted/40 bg-white">
          {rows.map((row) => {
            const isOpen = openPersonId === row.person.id;
            return (
              <li key={row.person.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenPersonId(isOpen ? null : row.person.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-cream/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-brand-dark">{row.person.name}</span>
                    <span className="block text-xs text-brand-brown/65">
                      {branchName(row.person.branch_id)}
                      {row.person.is_active ? '' : ' · removed from list'}
                    </span>
                  </span>
                  {row.noOuts > 0 ? (
                    <span className="shrink-0 rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
                      {row.noOuts} no out
                    </span>
                  ) : null}
                  <span className="shrink-0 text-right">
                    <span className="font-serif text-2xl font-semibold tabular-nums text-brand-dark">{row.days}</span>{' '}
                    <span className="text-xs text-brand-brown/70">{row.days === 1 ? 'day' : 'days'}</span>
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-brand-brown/50 transition ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen ? (
                  <div className="border-t border-brand-muted/30 bg-brand-cream/25 px-4 py-2">
                    {row.records.length === 0 ? <p className="py-3 text-sm text-brand-brown/60">No days in this period.</p> : null}
                    {row.records.map((record) => (
                      <div key={record.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-brand-muted/20 py-3 last:border-0">
                        <span className="w-full text-sm font-semibold text-brand-dark sm:w-28">
                          {formatAttendanceDay(record.work_date)}
                          {record.branch_id !== row.person.branch_id ? (
                            <span className="block text-xs font-normal text-brand-brown/65">{branchName(record.branch_id)}</span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-2 text-sm text-brand-brown">
                          <Selfie path={record.selfie_in} label={`${row.person.name}, time in`} />
                          <span>
                            <span className="block text-[11px] text-brand-brown/60">In</span>
                            {formatAttendanceTime(record.time_in)}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 text-sm text-brand-brown">
                          {record.time_out ? <Selfie path={record.selfie_out} label={`${row.person.name}, time out`} /> : null}
                          <span>
                            <span className="block text-[11px] text-brand-brown/60">Out</span>
                            {record.time_out ? (
                              formatAttendanceTime(record.time_out)
                            ) : isNoOut(record, now) ? (
                              <span className="font-semibold text-amber-800">no out</span>
                            ) : (
                              'not yet'
                            )}
                          </span>
                        </span>
                        <span className="ml-auto flex gap-1 text-xs font-semibold">
                          {record.time_out ? (
                            <button type="button" className="min-h-[40px] px-2 text-brand-brown hover:underline" onClick={() => setFix({ kind: 'out', record, name: row.person.name })}>
                              Undo out
                            </button>
                          ) : null}
                          <button type="button" className="min-h-[40px] px-2 text-red-700 hover:underline" onClick={() => setFix({ kind: 'day', record, name: row.person.name })}>
                            Remove day
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <FlowerConfirmDialog
        open={fix !== null}
        title={fix?.kind === 'out' ? 'Undo the time out?' : 'Remove this day?'}
        message={
          fix
            ? fix.kind === 'out'
              ? `${fix.name}'s time out on ${formatAttendanceDay(fix.record.work_date)} will be cleared. The day still counts.`
              : `${formatAttendanceDay(fix.record.work_date)} will no longer count for ${fix.name}, and its selfies will be deleted. This can't be undone.`
            : ''
        }
        confirmLabel={fix?.kind === 'out' ? 'Undo out' : 'Remove day'}
        destructive={fix?.kind === 'day'}
        busy={busy}
        onConfirm={() => void applyFix()}
        onCancel={() => setFix(null)}
      />
    </div>
  );
}
