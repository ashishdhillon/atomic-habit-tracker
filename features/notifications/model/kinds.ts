/**
 * Notification inbox — limits, kinds and the allow-listed targets a card may
 * link to. Pure data: no React, Prisma or I/O.
 */

/** Most rows kept per user (dismissed tombstones included, so storage is bounded). */
export const MAX_NOTIFICATIONS = 50;
/** Days a card lives before it is pruned. */
export const EXPIRY_DAYS = 14;
/** Achievements are rare and celebratory, so they stay a little longer. */
export const ACHIEVEMENT_EXPIRY_DAYS = 30;
/** A user's reminders are recomputed at most this often. */
export const SYNC_INTERVAL_MS = 15 * 60 * 1000;
/** Most new cards created per user in a rolling 24 hours. */
export const MAX_NEW_PER_DAY = 10;
/** How long the inline "Undo" stays after a delete. */
export const UNDO_MS = 5000;

export const NOTIFICATION_KINDS = [
  "pet_care",
  "pet_play",
  "habit_due",
  "habit_missed",
  "todo_count",
  "achievement",
  "journal",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Every action a card may ask the destination page to focus. */
export const NOTIFICATION_ACTIONS = ["feed", "visit", "check-in", "view", "view-due", "write-entry"] as const;
export type NotificationAction = (typeof NOTIFICATION_ACTIONS)[number];

/** A card ready to be stored (before the database gives it an id). */
export interface NotificationCandidate {
  kind: NotificationKind;
  dedupKey: string;
  title: string;
  body: string;
  route: string;
  action: NotificationAction;
  entityId: string | null;
}

/** A stored card as the inbox shows it. Dates are ISO strings. */
export interface NotificationView extends NotificationCandidate {
  id: string;
  createdAt: string;
  read: boolean;
}

const ROUTE_PATTERNS = [/^\/pet$/, /^\/todos$/, /^\/journal$/, /^\/hall-of-fame$/, /^\/habits\/[A-Za-z0-9_-]{1,64}$/];

/** Only in-app routes we generate ourselves; never an arbitrary URL (no open redirect). */
export function isAllowedRoute(route: string): boolean {
  return ROUTE_PATTERNS.some((pattern) => pattern.test(route));
}

export function isAllowedAction(action: string): action is NotificationAction {
  return (NOTIFICATION_ACTIONS as readonly string[]).includes(action);
}

export function expiryFor(kind: NotificationKind, now: number): Date {
  const days = kind === "achievement" ? ACHIEVEMENT_EXPIRY_DAYS : EXPIRY_DAYS;
  return new Date(now + days * 24 * 60 * 60 * 1000);
}

/** Trim user text (habit names) so a card always fits its column limits. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
