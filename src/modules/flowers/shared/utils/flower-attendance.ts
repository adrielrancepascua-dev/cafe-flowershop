import type { FlowerAttendancePerson, FlowerAttendanceRecord } from '../types/flower-attendance';
import { toManilaDateKeyFromDate } from './flower-format';

export type FlowerAttendancePeriod = 'first' | 'second' | 'month';

/** A shift can end after midnight, so yesterday's open day can still be closed for this long. */
export const ATTENDANCE_OVERNIGHT_HOURS = 16;

export function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function shiftMonthKey(monthKey: string, months: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7);
}

function lastDayOfMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function attendancePeriodRange(monthKey: string, period: FlowerAttendancePeriod): { fromDate: string; toDate: string } {
  const last = lastDayOfMonth(monthKey);
  return {
    fromDate: `${monthKey}-${period === 'second' ? '16' : '01'}`,
    toDate: `${monthKey}-${period === 'first' ? '15' : last}`,
  };
}

export function attendancePeriodLabels(monthKey: string): Record<FlowerAttendancePeriod, string> {
  return { first: '1–15', second: `16–${lastDayOfMonth(monthKey)}`, month: 'Whole month' };
}

export function currentAttendancePeriod(todayKey: string): FlowerAttendancePeriod {
  return Number(todayKey.slice(8)) <= 15 ? 'first' : 'second';
}

export function formatAttendanceMonth(monthKey: string): string {
  return new Date(`${monthKey}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatAttendanceDay(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatAttendanceTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
}

/** Still inside the time a missing clock-out can be filled in. */
export function isAttendanceOpen(record: FlowerAttendanceRecord, now: Date): boolean {
  if (record.time_out) return false;
  const hours = (now.getTime() - new Date(record.time_in).getTime()) / 3_600_000;
  return record.work_date === toManilaDateKeyFromDate(now) || hours <= ATTENDANCE_OVERNIGHT_HOURS;
}

export function isNoOut(record: FlowerAttendanceRecord, now: Date): boolean {
  return !record.time_out && !isAttendanceOpen(record, now);
}

export interface FlowerAttendanceClockState {
  /** Today's record, if they clocked in today. */
  today: FlowerAttendanceRecord | null;
  /** The record an OUT tap would close. */
  open: FlowerAttendanceRecord | null;
}

export function attendanceClockState(personId: string, records: FlowerAttendanceRecord[], now: Date): FlowerAttendanceClockState {
  const mine = records.filter((record) => record.person_id === personId);
  const today = mine.find((record) => record.work_date === toManilaDateKeyFromDate(now)) ?? null;
  if (today) return { today, open: today.time_out ? null : today };
  return { today: null, open: mine.find((record) => isAttendanceOpen(record, now)) ?? null };
}

export interface FlowerAttendanceSummaryRow {
  person: FlowerAttendancePerson;
  days: number;
  noOuts: number;
  records: FlowerAttendanceRecord[];
}

/** Days worked per person. Everyone still on the list shows, even with 0 days. */
export function summarizeAttendance(
  people: FlowerAttendancePerson[],
  records: FlowerAttendanceRecord[],
  branchId: string,
  now: Date,
): FlowerAttendanceSummaryRow[] {
  const inBranch = (id: string) => branchId === 'all' || id === branchId;
  return people
    .map((person) => {
      const mine = records
        .filter((record) => record.person_id === person.id && inBranch(record.branch_id))
        .sort((left, right) => left.work_date.localeCompare(right.work_date));
      return {
        person,
        days: new Set(mine.map((record) => record.work_date)).size,
        noOuts: mine.filter((record) => isNoOut(record, now)).length,
        records: mine,
      };
    })
    .filter((row) => row.records.length > 0 || (row.person.is_active && inBranch(row.person.branch_id)))
    .sort((left, right) => left.person.name.localeCompare(right.person.name));
}

export function validateAttendanceName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) throw new Error('Enter the staff name.');
  if (trimmed.length > 60) throw new Error('The name is too long.');
  return trimmed;
}
