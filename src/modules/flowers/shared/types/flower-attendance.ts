export type FlowerAttendanceAction = 'in' | 'out';

/** A name on the clock-in list. These are not logins: everyone uses the shop's device. */
export interface FlowerAttendancePerson {
  id: string;
  name: string;
  branch_id: string;
  is_active: boolean;
}

/** One working day. The day still counts when `time_out` is missing ("no out"). */
export interface FlowerAttendanceRecord {
  id: string;
  person_id: string;
  branch_id: string;
  /** Manila date of the clock-in, YYYY-MM-DD. */
  work_date: string;
  time_in: string;
  time_out: string | null;
  /** Storage path (live) or data URL (demo). */
  selfie_in: string;
  selfie_out: string;
}

export interface SaveFlowerAttendancePersonInput {
  id?: string;
  name: string;
  branch_id: string;
  is_active?: boolean;
}

export interface ListFlowerAttendanceOptions {
  fromDate: string;
  toDate: string;
  branchId?: string;
}

export interface ClockFlowerAttendanceInput {
  person: FlowerAttendancePerson;
  action: FlowerAttendanceAction;
  selfieDataUrl: string;
}
