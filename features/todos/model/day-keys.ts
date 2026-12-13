/**
 * Calendar helpers for `YYYY-MM-DD` day keys used by todos.
 *
 * Day keys are treated as plain calendar dates with no time zone: we do the
 * arithmetic in UTC so daylight-saving changes can never shift a date by a day.
 * Everything here is pure — no "now", no I/O — so callers pass "today" in.
 */

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** True when `value` looks like YYYY-MM-DD AND is a real calendar date (no Feb 30). */
export function isValidDayKey(value: string): boolean {
  const match = DAY_KEY_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** Turn a day key into a UTC midnight timestamp. Throws on anything that is not a real date. */
function toUtc(dayKey: string): number {
  if (!isValidDayKey(dayKey)) {
    throw new RangeError(`Invalid day key "${dayKey}". Use a real YYYY-MM-DD date.`);
  }
  const [year, month, day] = dayKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function fromUtc(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Number of days in a month; `month` is 1-12. Handles leap years. */
export function daysInMonth(year: number, month: number): number {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Build a day key from a year, a 1-12 month and a day. */
export function dayKeyOf(year: number, month: number, day: number): string {
  return fromUtc(Date.UTC(year, month - 1, day));
}

/** Shift a day key by a whole number of days (negative goes back). */
export function addDays(dayKey: string, days: number): string {
  return fromUtc(toUtc(dayKey) + days * MS_PER_DAY);
}

/** Day of the week: 0 = Sunday ... 6 = Saturday (the same numbering as JavaScript's Date). */
export function weekdayOf(dayKey: string): number {
  return new Date(toUtc(dayKey)).getUTCDay();
}

/** The Monday that starts the Monday-Sunday week containing `dayKey`. */
export function mondayOf(dayKey: string): string {
  // Sunday (0) belongs to the week that started six days earlier.
  const offset = (weekdayOf(dayKey) + 6) % 7;
  return addDays(dayKey, -offset);
}

/** True when the day key is a Monday (the only valid value for a week allocation). */
export function isMonday(dayKey: string): boolean {
  return isValidDayKey(dayKey) && weekdayOf(dayKey) === 1;
}

/**
 * The browser sends its own "today" when a todo is completed, because the
 * user's day can differ from the server's (time zones). Trust it only when it
 * is a real date within one day of the server's UTC today — every time zone
 * on Earth falls in that range. Anything else returns null so the caller falls
 * back to the server's own day.
 */
export function trustedClientDay(clientKey: unknown, serverUtcToday: string): string | null {
  if (typeof clientKey !== "string" || !isValidDayKey(clientKey)) return null;
  const gapDays = Math.abs(toUtc(clientKey) - toUtc(serverUtcToday)) / MS_PER_DAY;
  return gapDays <= 1 ? clientKey : null;
}

/** Every day `trustedClientDay` can accept: the server's UTC yesterday, today and tomorrow. */
export function trustedClientDays(serverUtcToday: string): string[] {
  return [addDays(serverUtcToday, -1), serverUtcToday, addDays(serverUtcToday, 1)];
}