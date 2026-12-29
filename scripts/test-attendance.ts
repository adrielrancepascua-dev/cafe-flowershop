import assert from 'node:assert/strict';
import {
  attendanceClockState,
  attendancePeriodLabels,
  attendancePeriodRange,
  currentAttendancePeriod,
  isNoOut,
  shiftDateKey,
  shiftMonthKey,
  summarizeAttendance,
} from '../src/modules/flowers/shared/utils/flower-attendance';
import type { FlowerAttendancePerson, FlowerAttendanceRecord } from '../src/modules/flowers/shared/types/flower-attendance';

const at = (value: string) => new Date(`${value}:00+08:00`);
const record = (person_id: string, work_date: string, out = true, branch_id = 'dag'): FlowerAttendanceRecord => ({
  id: `${person_id}-${work_date}`, person_id, branch_id, work_date, selfie_in: '', selfie_out: '',
  time_in: at(`${work_date}T08:00`).toISOString(), time_out: out ? at(`${work_date}T17:00`).toISOString() : null,
});
const person = (id: string, is_active = true, branch_id = 'dag'): FlowerAttendancePerson => ({ id, name: id, branch_id, is_active });

// Payday periods
assert.deepEqual(attendancePeriodRange('2027-02', 'first'), { fromDate: '2027-02-01', toDate: '2027-02-15' });
assert.deepEqual(attendancePeriodRange('2027-02', 'second'), { fromDate: '2027-02-16', toDate: '2027-02-28' });
assert.deepEqual(attendancePeriodRange('2028-02', 'month'), { fromDate: '2028-02-01', toDate: '2028-02-29' });
assert.equal(attendancePeriodLabels('2026-12').second, '16–31');
assert.equal(currentAttendancePeriod('2026-12-15'), 'first');
assert.equal(currentAttendancePeriod('2026-12-16'), 'second');
assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
assert.equal(shiftMonthKey('2027-01', -1), '2026-12');
assert.equal(shiftDateKey('2027-01-01', -1), '2026-12-31');

// "no out": not while today or an overnight shift can still be closed
const open = record('ana', '2027-02-13', false);
assert.equal(isNoOut(open, at('2027-02-13T23:59')), false);
assert.equal(isNoOut(open, at('2027-02-14T00:00')), false);
assert.equal(isNoOut(open, at('2027-02-14T00:01')), true);
const late = { ...open, time_in: at('2027-02-13T15:00').toISOString() };
assert.equal(attendanceClockState('ana', [late], at('2027-02-14T01:00')).open?.id, late.id);
assert.equal(attendanceClockState('ana', [late], at('2027-02-14T08:00')).open, null);
// 7 AM Manila is still the previous day in UTC: it must count as the Manila day
assert.equal(attendanceClockState('ana', [record('ana', '2027-02-14')], at('2027-02-14T07:00')).today?.work_date, '2027-02-14');

// Summary: no-out days still count, removed staff keep past days, 0-day staff show
const rows = summarizeAttendance(
  [person('ana'), person('ben'), person('old', false), person('gone', false), person('uma', true, 'urd')],
  [record('ana', '2027-02-10'), record('ana', '2027-02-11', false), record('ana', '2027-02-12', true, 'urd'), record('old', '2027-02-10')],
  'all', at('2027-02-14T12:00'),
);
assert.deepEqual(rows.map((row) => [row.person.id, row.days, row.noOuts]), [['ana', 3, 1], ['ben', 0, 0], ['old', 1, 0], ['uma', 0, 0]]);
const dagupan = summarizeAttendance([person('ana'), person('uma', true, 'urd')], [record('ana', '2027-02-10'), record('ana', '2027-02-12', true, 'urd')], 'dag', at('2027-02-14T12:00'));
assert.deepEqual(dagupan.map((row) => [row.person.id, row.days]), [['ana', 1]]);

console.log('attendance: all checks passed');
