import "server-only";

import { SYNC_INTERVAL_MS } from "../model/kinds";

/**
 * In-memory "last synced" per user, so reloads and repeated renders do not
 * recompute reminders more than once per SYNC_INTERVAL_MS. Per instance only;
 * duplicates are still impossible thanks to the unique dedup index. Bounded so
 * it cannot grow without limit on a long-lived server.
 */

const MAX_TRACKED_USERS = 10_000;
const lastSync = new Map<string, number>();

export function shouldSync(userId: string, now: number): boolean {
  const last = lastSync.get(userId);
  return last === undefined || now - last >= SYNC_INTERVAL_MS;
}

/** Call only after a successful sync, so a failure is retried on the next load. */
export function recordSync(userId: string, now: number): void {
  lastSync.delete(userId);
  lastSync.set(userId, now);
  if (lastSync.size > MAX_TRACKED_USERS) {
    const oldest = lastSync.keys().next().value;
    if (oldest !== undefined) lastSync.delete(oldest);
  }
}

/** Test helper. */
export function resetSyncThrottle(): void {
  lastSync.clear();
}
