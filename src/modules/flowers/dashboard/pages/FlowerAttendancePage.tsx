import { useCallback, useEffect, useState } from 'react';
import { useFlowerAuth } from '../../../../lib/auth/FlowerAuthContext';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import { listFlowerBranches } from '../../../../services/flowers/inventory';
import {
  clockFlowerAttendance,
  listFlowerAttendancePeople,
  listFlowerAttendanceRecords,
} from '../../../../services/flowers/attendance';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import type { FlowerAttendanceAction, FlowerAttendancePerson, FlowerAttendanceRecord } from '../../shared/types/flower-attendance';
import FlowerPageHeader from '../../shared/components/FlowerPageHeader';
import {
  attendanceClockState,
  formatAttendanceDay,
  formatAttendanceTime,
  isNoOut,
  shiftDateKey,
} from '../../shared/utils/flower-attendance';
import { toManilaDateKeyFromDate } from '../../shared/utils/flower-format';
import AttendanceSelfie from '../components/AttendanceSelfie';
import AttendanceSelfieModal from '../components/AttendanceSelfieModal';
import AttendanceStaffPanel from '../components/AttendanceStaffPanel';
import AttendanceSummaryPanel from '../components/AttendanceSummaryPanel';

type AttendanceTab = 'clock' | 'summary' | 'staff';

const TABS: Array<{ value: AttendanceTab; label: string }> = [
  { value: 'summary', label: 'Payday summary' },
  { value: 'clock', label: 'Time in / out' },
  { value: 'staff', label: 'Staff list' },
];

const ROUND_BUTTON =
  'flex h-[72px] w-[72px] items-center justify-center rounded-full text-sm font-bold transition enabled:active:scale-95 disabled:cursor-not-allowed';

export default function FlowerAttendancePage() {
  const { user, isAdmin } = useFlowerAuth();
  const [tab, setTab] = useState<AttendanceTab>(isAdmin ? 'summary' : 'clock');
  const [branches, setBranches] = useState<FlowerBranchOption[]>([]);
  const [people, setPeople] = useState<FlowerAttendancePerson[] | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const loadPeople = useCallback(async () => {
    setPeople(await listFlowerAttendancePeople());
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listFlowerBranches(), listFlowerAttendancePeople()])
      .then(([branchRows, peopleRows]) => {
        if (cancelled) return;
        setBranches(branchRows.filter((branch) => branch.is_active));
        setPeople(peopleRows);
      })
      .catch((error: unknown) => {
        if (!cancelled) setErrorMessage(extractSupabaseErrorMessage(error, 'Could not load attendance.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <FlowerPageHeader
        label="Staff"
        title="Attendance"
        description={isAdmin ? 'Days worked for payday, with the selfie and time for each day.' : 'Find your name, tap IN or OUT, then take a selfie.'}
      />

      {isAdmin ? (
        <div className="mb-5 inline-flex max-w-full overflow-x-auto rounded-xl border border-brand-muted/50 bg-white p-1" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => setTab(item.value)}
              className={`min-h-[40px] whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition sm:px-4 ${
                tab === item.value ? 'bg-brand-brown text-white' : 'text-brand-brown/70 hover:bg-brand-beige/40'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {errorMessage ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : !people ? (
        <p className="text-sm text-brand-brown/60">Loading...</p>
      ) : tab === 'summary' && isAdmin ? (
        <AttendanceSummaryPanel people={people} branches={branches} />
      ) : tab === 'staff' && isAdmin ? (
        <AttendanceStaffPanel people={people} branches={branches} onChanged={loadPeople} />
      ) : (
        <ClockPanel people={people} branches={branches} fixedBranchId={isAdmin ? null : user?.branch_id ?? ''} />
      )}
    </div>
  );
}

interface ClockPanelProps {
  people: FlowerAttendancePerson[];
  branches: FlowerBranchOption[];
  /** The branch the shop's device is signed in to. Null = admin, who can pick. */
  fixedBranchId: string | null;
}

function ClockPanel({ people, branches, fixedBranchId }: ClockPanelProps) {
  const [now, setNow] = useState(() => new Date());
  const [pickedBranchId, setPickedBranchId] = useState('');
  const [pickedDay, setPickedDay] = useState('');
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState<{ key: string; records: FlowerAttendanceRecord[] } | null>(null);
  const [active, setActive] = useState<{ person: FlowerAttendancePerson; action: FlowerAttendanceAction } | null>(null);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const isAdminView = fixedBranchId === null;
  const branchId = fixedBranchId ?? (pickedBranchId || branches[0]?.id || '');
  const todayKey = toManilaDateKeyFromDate(now);
  const dayKey = isAdminView && pickedDay ? pickedDay : todayKey;
  const isToday = dayKey === todayKey;
  const loadKey = `${branchId}|${dayKey}`;

  const load = useCallback(async () => {
    if (!branchId) return null;
    // The day before too: a shift can end after midnight.
    const records = await listFlowerAttendanceRecords({ branchId, fromDate: shiftDateKey(dayKey, -1), toDate: dayKey });
    return { key: `${branchId}|${dayKey}`, records };
  }, [branchId, dayKey]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      load()
        .then((next) => {
          if (cancelled || !next) return;
          setLoaded(next);
          setErrorMessage('');
        })
        .catch((error: unknown) => {
          if (!cancelled) setErrorMessage(extractSupabaseErrorMessage(error, 'Could not load attendance.'));
        });
    void refresh();
    // The device stays on this page all day, so keep the date and the list current.
    const timer = window.setInterval(() => {
      setNow(new Date());
      void refresh();
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load]);

  const records = loaded?.key === loadKey ? loaded.records : null;
  const dayRecordOf = (personId: string) => records?.find((record) => record.person_id === personId && record.work_date === dayKey) ?? null;
  const list = people
    .filter((person) => (person.is_active && person.branch_id === branchId) || (!isToday && dayRecordOf(person.id)))
    .filter((person) => person.name.toLowerCase().includes(search.trim().toLowerCase()));

  async function handleSnap(selfieDataUrl: string) {
    if (!active) return;
    const { person, action } = active;
    let saved: FlowerAttendanceRecord;
    try {
      saved = await clockFlowerAttendance({ person, action, selfieDataUrl });
    } catch (error) {
      // The connection may have dropped after it was saved, so show what the server really has.
      void load().then((next) => next && setLoaded(next)).catch(() => undefined);
      throw error;
    }
    // Show it at once; the reload below only confirms it.
    setLoaded((current) =>
      current ? { ...current, records: [...current.records.filter((record) => record.id !== saved.id), saved] } : current,
    );
    setNow(new Date());
    setActive(null);
    setMessage(
      action === 'in'
        ? `${person.name} timed in at ${formatAttendanceTime(saved.time_in)}.`
        : `${person.name} timed out at ${formatAttendanceTime(saved.time_out ?? new Date().toISOString())}.`,
    );
  }

  if (fixedBranchId === '') {
    return <p className="text-sm text-brand-brown/70">This account has no branch yet, so there is no staff list to show.</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        {isAdminView ? (
          <>
            <label className="text-xs font-medium text-brand-brown">
              Branch
              <select className="flower-input mt-1" value={branchId} onChange={(event) => setPickedBranchId(event.target.value)}>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-brand-brown">
              Day
              <input type="date" className="flower-input mt-1" value={dayKey} max={todayKey} onChange={(event) => setPickedDay(event.target.value === todayKey ? '' : event.target.value)} />
            </label>
          </>
        ) : null}
        <input
          type="search"
          aria-label="Search name"
          placeholder="Search name"
          className="flower-input w-full sm:w-56"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <p className="ml-auto text-right text-sm font-semibold text-brand-dark">
          {formatAttendanceDay(dayKey)}
          {isToday ? <span className="block text-xs font-normal text-brand-brown/70">{formatAttendanceTime(now.toISOString())}</span> : null}
        </p>
      </div>

      <div aria-live="polite">
        {message ? (
          <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-950">{message}</p>
        ) : null}
      </div>
      {errorMessage ? (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : null}

      {!records ? (
        errorMessage ? null : <p className="mt-6 text-sm text-brand-brown/60">Loading...</p>
      ) : list.length === 0 ? (
        <p className="mt-6 text-sm text-brand-brown/60">
          {search.trim() ? 'No name matches.' : 'No staff names for this branch yet. The admin can add them in Attendance, Staff list.'}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-brand-muted/30 rounded-2xl border border-brand-muted/40 bg-white">
          {list.map((person) => {
            const state = isToday ? attendanceClockState(person.id, records, now) : null;
            const shown = state ? state.today ?? state.open : dayRecordOf(person.id);
            const overnight = state && !state.today && state.open ? state.open : null;
            const canIn = Boolean(state && !state.today);
            const canOut = Boolean(state?.open);
            return (
              <li key={person.id} className="flex items-center gap-3 px-4 py-4">
                <span className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
                  <span className="block min-w-0">
                    <span className="block break-words text-base font-semibold text-brand-dark">{person.name}</span>
                    {overnight ? <span className="block text-xs text-amber-800">Still in since {formatAttendanceDay(overnight.work_date)}</span> : null}
                  </span>
                  {isAdminView && shown ? (
                    <span className="mt-2 flex shrink-0 gap-2 text-center text-[11px] text-brand-brown/65 sm:mt-0">
                      <span>
                        <AttendanceSelfie path={shown.selfie_in} label={`${person.name}, time in`} />
                        In
                      </span>
                      {shown.time_out ? (
                        <span>
                          <AttendanceSelfie path={shown.selfie_out} label={`${person.name}, time out`} />
                          Out
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 gap-3 text-center">
                  <span>
                    <button
                      type="button"
                      disabled={!canIn}
                      aria-label={`Time in ${person.name}`}
                      onClick={() => setActive({ person, action: 'in' })}
                      className={`${ROUND_BUTTON} bg-emerald-600 text-white disabled:bg-emerald-600/25 disabled:text-emerald-900/60`}
                    >
                      IN
                    </button>
                    <span className="mt-1 block text-xs tabular-nums text-brand-brown">{shown ? formatAttendanceTime(shown.time_in) : '—'}</span>
                  </span>
                  <span>
                    <button
                      type="button"
                      disabled={!canOut}
                      aria-label={`Time out ${person.name}`}
                      onClick={() => setActive({ person, action: 'out' })}
                      className={`${ROUND_BUTTON} border-2 border-orange-700 bg-white text-orange-800 disabled:border-brand-muted/60 disabled:text-brand-brown/40`}
                    >
                      OUT
                    </button>
                    <span className="mt-1 block text-xs tabular-nums text-brand-brown">
                      {shown?.time_out ? formatAttendanceTime(shown.time_out) : shown && isNoOut(shown, now) ? <span className="font-semibold text-amber-800">no out</span> : '—'}
                    </span>
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {active ? (
        <AttendanceSelfieModal person={active.person} action={active.action} onCancel={() => setActive(null)} onSnap={handleSnap} />
      ) : null}
    </div>
  );
}
