import { FLOWER_BUSINESS_TIMEZONE } from './flower-format';

/**
 * Staff cannot open the Inventory page from 5:00 PM until midnight (Manila), so the
 * daily count is done by actually counting instead of copying the system numbers.
 * Owners and admins are never locked.
 */
export const STAFF_INVENTORY_LOCK_START_HOUR = 17;

export function manilaHour(now: Date): number {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: FLOWER_BUSINESS_TIMEZONE,
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(now);
  return Number(hour) % 24;
}

export function isStaffInventoryLockTime(now: Date = new Date()): boolean {
  return manilaHour(now) >= STAFF_INVENTORY_LOCK_START_HOUR;
}
