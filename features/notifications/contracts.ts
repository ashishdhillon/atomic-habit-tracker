/**
 * Zod contracts for notification server actions. Import from
 * `@/features/notifications/contracts`; never re-export from `index.ts`.
 */

import { z } from "zod";

import { MAX_NOTIFICATIONS } from "./model/kinds";

export const notificationIdSchema = z.string().min(1).max(64);
export const notificationIdsSchema = z.array(notificationIdSchema).min(1).max(MAX_NOTIFICATIONS);
/** The browser's local day and hour; the server decides whether to trust them. */
export const notificationClockSchema = z.object({
  day: z.string().max(10).optional(),
  hour: z.number().int().min(0).max(23).optional(),
});
export type NotificationClockInput = z.infer<typeof notificationClockSchema>;
