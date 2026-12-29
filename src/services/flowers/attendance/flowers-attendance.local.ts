import type {
  ClockFlowerAttendanceInput,
  FlowerAttendancePerson,
  FlowerAttendanceRecord,
  ListFlowerAttendanceOptions,
  SaveFlowerAttendancePersonInput,
} from '../../../modules/flowers/shared/types/flower-attendance';
import { attendanceClockState, shiftDateKey, validateAttendanceName } from '../../../modules/flowers/shared/utils/flower-attendance';
import { toManilaDateKeyFromDate } from '../../../modules/flowers/shared/utils/flower-format';

/** Demo copy: made-up names and past days, kept in this browser only. */
const STORAGE_KEY = 'papers_petals_attendance_v1';

type Store = { people: FlowerAttendancePerson[]; records: FlowerAttendanceRecord[] };

function seed(): Store {
  const names: Array<[string, string[]]> = [
    ['branch-dagupan', ['Demo Ana', 'Demo Ben', 'Demo Carla']],
    ['branch-san-carlos', ['Demo Dina', 'Demo Ella']],
    ['branch-urdaneta', ['Demo Faye', 'Demo Gio']],
  ];
  const people = names.flatMap(([branch_id, list]) =>
    list.map((name) => ({ id: name.toLowerCase().replace(' ', '-'), name, branch_id, is_active: true })),
  );
  const today = toManilaDateKeyFromDate(new Date());
  const records: FlowerAttendanceRecord[] = [];
  people.forEach((person, index) => {
    for (let back = 45; back >= 1; back -= 1) {
      const work_date = shiftDateKey(today, -back);
      if ((back + index) % 7 === 0) continue; // day off
      const minute = String((back * 7 + index * 5) % 50).padStart(2, '0');
      records.push({
        id: `${person.id}-${work_date}`,
        person_id: person.id,
        branch_id: person.branch_id,
        work_date,
        time_in: `${work_date}T07:${minute}:00+08:00`,
        time_out: (back + index * 3) % 11 === 0 ? null : `${work_date}T17:${minute}:00+08:00`,
        selfie_in: '',
        selfie_out: '',
      });
    }
  });
  return { people, records };
}

function read(): Store {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as Store;
    } catch {
      // Unreadable demo data: start again.
    }
  }
  const fresh = seed();
  write(fresh);
  return fresh;
}

function write(store: Store) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

export async function listPeople(): Promise<FlowerAttendancePerson[]> {
  return read().people.sort((left, right) => left.name.localeCompare(right.name));
}

export async function savePerson(input: SaveFlowerAttendancePersonInput): Promise<void> {
  const store = read();
  const next = { name: validateAttendanceName(input.name), branch_id: input.branch_id, is_active: input.is_active ?? true };
  store.people = input.id
    ? store.people.map((person) => (person.id === input.id ? { ...person, ...next } : person))
    : [...store.people, { id: crypto.randomUUID(), ...next }];
  write(store);
}

export async function listRecords(options: ListFlowerAttendanceOptions): Promise<FlowerAttendanceRecord[]> {
  return read().records.filter(
    (record) =>
      record.work_date >= options.fromDate &&
      record.work_date <= options.toDate &&
      (!options.branchId || record.branch_id === options.branchId),
  );
}

export async function clock({ person, action, selfieDataUrl }: ClockFlowerAttendanceInput): Promise<FlowerAttendanceRecord> {
  const store = read();
  const now = new Date();
  const { today, open } = attendanceClockState(person.id, store.records, now);
  let saved: FlowerAttendanceRecord;
  if (action === 'in') {
    if (today) throw new Error(`${person.name} already clocked in today.`);
    saved = {
      id: crypto.randomUUID(),
      person_id: person.id,
      branch_id: person.branch_id,
      work_date: toManilaDateKeyFromDate(now),
      time_in: now.toISOString(),
      time_out: null,
      selfie_in: selfieDataUrl,
      selfie_out: '',
    };
    store.records.push(saved);
  } else {
    if (!open) throw new Error(today ? `${person.name} already clocked out.` : `${person.name} has not clocked in yet.`);
    saved = { ...open, time_out: now.toISOString(), selfie_out: selfieDataUrl };
    store.records = store.records.map((record) => (record.id === saved.id ? saved : record));
  }
  write(store);
  return saved;
}

export async function undoOut(recordId: string): Promise<void> {
  const store = read();
  store.records = store.records.map((record) => (record.id === recordId ? { ...record, time_out: null, selfie_out: '' } : record));
  write(store);
}

export async function deleteRecord(target: FlowerAttendanceRecord): Promise<void> {
  const store = read();
  store.records = store.records.filter((record) => record.id !== target.id);
  write(store);
}

export async function selfieUrl(path: string): Promise<string> {
  return path;
}
