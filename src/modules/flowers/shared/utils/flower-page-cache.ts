/**
 * Tiny in-memory cache for page data (read-only snapshots).
 *
 * Pages show the last snapshot instantly when you come back to them, then refresh from the
 * server in the background and replace it. Nothing here is ever written back to the database,
 * and the cache disappears on reload or sign-out.
 */
const snapshots = new Map<string, unknown>();

export function readPageSnapshot<T>(key: string): T | undefined {
  return snapshots.get(key) as T | undefined;
}

export function writePageSnapshot<T>(key: string, value: T): void {
  snapshots.set(key, value);
}

export function clearPageSnapshots(): void {
  snapshots.clear();
}
