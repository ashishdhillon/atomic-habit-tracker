import { z } from "zod";

import { ESTIMATE_MAX_MINUTES, NOTES_MAX, TITLE_MAX, todoRecurrenceSchema } from "@/features/todos/contracts";

/**
 * The todo record inside a backup file.
 *
 * It mirrors the `Todo` type in lib/types.ts. Like the other backup records it
 * is lenient about missing optional fields (they get safe defaults) so a file
 * from an older app version still restores, but a row with a wrong shape (no
 * title, an unknown status, a bad date) makes the whole file invalid — the
 * same rule every other backup block follows.
 */

// A YYYY-MM-DD calendar key, matching the rest of the backup contract.
const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date key.");

export const backupTodoSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(TITLE_MAX),
  notes: z.string().max(NOTES_MAX).default(""),
  status: z.enum(["todo", "doing", "done"]).default("todo"),
  favorite: z.boolean().default(false),
  dueDate: dateKeySchema.nullable().default(null),
  weekOf: dateKeySchema.nullable().default(null),
  estimateMinutes: z.number().int().min(1).max(ESTIMATE_MAX_MINUTES).nullable().default(null),
  recurrence: todoRecurrenceSchema.nullable().default(null),
  completedOn: dateKeySchema.nullable().default(null),
  generatedFromId: z.string().min(1).nullable().default(null),
  habitIds: z.array(z.string().min(1)).max(20).default([]),
  identities: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  position: z.number().int().min(0).default(0),
  createdAt: z.string().min(1),
});

export type BackupTodo = z.infer<typeof backupTodoSchema>;