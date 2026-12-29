import type {
  ClockFlowerAttendanceInput,
  FlowerAttendancePerson,
  FlowerAttendanceRecord,
  ListFlowerAttendanceOptions,
  SaveFlowerAttendancePersonInput,
} from '../../../modules/flowers/shared/types/flower-attendance';
import { getFlowerStorageMode, shouldUseFlowerSupabase } from '../storage-mode';

/** Attendance is used for payday, so it never quietly falls back to this device's storage. */
function backend() {
  return shouldUseFlowerSupabase(getFlowerStorageMode())
    ? import('./flowers-attendance.supabase')
    : import('./flowers-attendance.local');
}

export async function listFlowerAttendancePeople(): Promise<FlowerAttendancePerson[]> {
  return (await backend()).listPeople();
}

export async function saveFlowerAttendancePerson(input: SaveFlowerAttendancePersonInput): Promise<void> {
  return (await backend()).savePerson(input);
}

export async function listFlowerAttendanceRecords(options: ListFlowerAttendanceOptions): Promise<FlowerAttendanceRecord[]> {
  return (await backend()).listRecords(options);
}

export async function clockFlowerAttendance(input: ClockFlowerAttendanceInput): Promise<FlowerAttendanceRecord> {
  return (await backend()).clock(input);
}

export async function undoFlowerAttendanceOut(recordId: string): Promise<void> {
  return (await backend()).undoOut(recordId);
}

export async function deleteFlowerAttendanceRecord(record: FlowerAttendanceRecord): Promise<void> {
  return (await backend()).deleteRecord(record);
}

export async function getFlowerAttendanceSelfieUrl(path: string): Promise<string> {
  return (await backend()).selfieUrl(path);
}
