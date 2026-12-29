import { requireSupabaseAuthSession } from '../../../lib/auth/flower-auth.service';
import { getSupabaseClient } from '../../../lib/supabase/client';
import { toServiceError } from '../../../lib/supabase/errors';
import type {
  ClockFlowerAttendanceInput,
  FlowerAttendancePerson,
  FlowerAttendanceRecord,
  ListFlowerAttendanceOptions,
  SaveFlowerAttendancePersonInput,
} from '../../../modules/flowers/shared/types/flower-attendance';
import { validateAttendanceName } from '../../../modules/flowers/shared/utils/flower-attendance';

const BUCKET = 'attendance-selfies';
const RECORD_COLUMNS = 'id, person_id, branch_id, work_date, time_in, time_out, selfie_in, selfie_out';
const PAGE_SIZE = 1000;

async function client() {
  await requireSupabaseAuthSession();
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function listPeople(): Promise<FlowerAttendancePerson[]> {
  const supabase = await client();
  const { data, error } = await supabase
    .from('flower_attendance_people')
    .select('id, name, branch_id, is_active')
    .order('name');
  if (error) throw toServiceError(error, 'Could not load the staff list.');
  return (data ?? []) as FlowerAttendancePerson[];
}

export async function savePerson(input: SaveFlowerAttendancePersonInput): Promise<void> {
  const supabase = await client();
  const row = { name: validateAttendanceName(input.name), branch_id: input.branch_id, is_active: input.is_active ?? true };
  const { error } = input.id
    ? await supabase.from('flower_attendance_people').update(row).eq('id', input.id)
    : await supabase.from('flower_attendance_people').insert(row);
  if (error) throw toServiceError(error, 'Could not save the staff list.');
}

export async function listRecords(options: ListFlowerAttendanceOptions): Promise<FlowerAttendanceRecord[]> {
  const supabase = await client();
  const rows: FlowerAttendanceRecord[] = [];
  // The API returns at most 1000 rows at a time; a missed page would mean missing workdays.
  for (;;) {
    let query = supabase
      .from('flower_attendance_records')
      .select(RECORD_COLUMNS)
      .gte('work_date', options.fromDate)
      .lte('work_date', options.toDate);
    if (options.branchId) query = query.eq('branch_id', options.branchId);
    const { data, error } = await query
      .order('work_date')
      .order('id')
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw toServiceError(error, 'Could not load attendance.');
    rows.push(...((data ?? []) as FlowerAttendanceRecord[]));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

export async function clock({ person, action, selfieDataUrl }: ClockFlowerAttendanceInput): Promise<FlowerAttendanceRecord> {
  const supabase = await client();
  const blob = await (await fetch(selfieDataUrl)).blob();
  const path = `${person.branch_id}/${person.id}/${crypto.randomUUID()}-${action}.jpg`;
  const upload = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
  if (upload.error) throw toServiceError(upload.error, 'The selfie could not be saved. Please try again.');

  // The time is set by the server, not by this device's clock.
  const { data, error } = await supabase.rpc('flower_attendance_clock', {
    p_person_id: person.id,
    p_action: action,
    p_selfie_path: path,
  });
  if (error) throw toServiceError(error, 'Could not save. Please try again.');
  return data as FlowerAttendanceRecord;
}

export async function undoOut(recordId: string): Promise<void> {
  const supabase = await client();
  const { error } = await supabase.rpc('flower_attendance_undo_out', { p_record_id: recordId });
  if (error) throw toServiceError(error, 'Could not undo the clock-out.');
}

export async function deleteRecord(record: FlowerAttendanceRecord): Promise<void> {
  const supabase = await client();
  const { error } = await supabase.from('flower_attendance_records').delete().eq('id', record.id);
  if (error) throw toServiceError(error, 'Could not remove the day.');
  const paths = [record.selfie_in, record.selfie_out].filter(Boolean);
  if (paths.length > 0) await supabase.storage.from(BUCKET).remove(paths);
}

export async function selfieUrl(path: string): Promise<string> {
  const supabase = await client();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) throw toServiceError(error, 'Could not open the selfie.');
  return data.signedUrl;
}
