/**
 * The user's "today" for writes that are booked on a day (completing a todo,
 * feeding a pet). The browser sends its own local day because the user's day
 * can differ from the server's (time zones). It is used when it is believable
 * (a real date within one day of the server's UTC date); otherwise the
 * server's own day is used. Todos and pet food share this so the food a todo
 * earns is counted on the same day the pet is fed.
 */

import { trustedClientDay } from "@/features/todos";
import { todayKey } from "@/lib/helpers";

export function userDayKey(clientDateKey: unknown): string {
  const serverUtcToday = new Date().toISOString().slice(0, 10);
  return trustedClientDay(clientDateKey, serverUtcToday) ?? todayKey();
}