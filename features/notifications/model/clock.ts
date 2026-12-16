/**
 * The user's local day and hour. The browser reports its own; the server only
 * trusts it when the day is within one day of its UTC date and the hour is
 * 0–23, otherwise it uses its own clock (same rule as todo completion days).
 */

import { addDays, trustedClientDay } from "@/features/todos";

export interface LocalClock {
  today: string;
  yesterday: string;
  hour: number;
}

export function localClock(now: number, clientDay: unknown, clientHour: unknown): LocalClock {
  const server = new Date(now);
  const serverDay = server.toISOString().slice(0, 10);
  const day = trustedClientDay(clientDay, serverDay);
  const hourOk = typeof clientHour === "number" && Number.isInteger(clientHour) && clientHour >= 0 && clientHour <= 23;
  const today = day ?? serverDay;
  const hour = day && hourOk ? clientHour : server.getUTCHours();
  return { today, yesterday: addDays(today, -1), hour };
}
