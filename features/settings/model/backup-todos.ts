import { z } from "zod";

import {
  ESTIMATE_MAX_MINUTES,
  NOTES_MAX,
  TITLE_MAX,
  refineRecurrenceNeedsDueDate,
  todoDayKeySchema,
  todoRecurrenceSchema,
  todoWeekOfSchema,
} from "@/features/todos/contracts";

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
// It reuses the todos contract, so impossible dates (Feb 30) are refused too,
// and a week allocation must be a Monday, exactly as in the app.
const dateKeySchema = todoDayKeySchema;

export const backupTodoSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(TITLE_MAX),
  notes: z.string().max(NOTES_MAX).default(""),
  status: z.enum(["todo", "doing", "done"]).default("todo"),
  favorite: z.boolean().default(false),
  dueDate: dateKeySchema.nullable().default(null),
  weekOf: todoWeekOfSchema.nullable().default(null),
  estimateMinutes: z.number().int().min(1).max(ESTIMATE_MAX_MINUTES).nullable().default(null),
  recurrence: todoRecurrenceSchema.nullable().default(null),
  completedOn: dateKeySchema.nullable().default(null),
  generatedFromId: z.string().min(1).nullable().default(null),
  habitIds: z.array(z.string().min(1)).max(20).default([]),
  identities: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  position: z.number().int().min(0).default(0),
  createdAt: z.string().min(1),
})
  // A recurring todo without a due date could never schedule its next occurrence.
  .superRefine(refineRecurrenceNeedsDueDate)
  // A done todo without a completion day would restore as "done on no day":
  // it would vanish from the Done list, history and identity counts. Like any
  // other malformed row it makes the file invalid. (An open row's completion
  // day is simply cleared on import, as reopening does in the app.)
  .superRefine((todo, ctx) => {
    if (todo.status === "done" && !todo.completedOn) {
      ctx.addIssue({ code: "custom", path: ["completedOn"], message: "A done todo needs the day it was completed." });
    }
  });

export type BackupTodo = z.infer<typeof backupTodoSchema>;