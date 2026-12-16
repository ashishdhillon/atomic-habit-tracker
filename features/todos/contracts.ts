/**
 * Todos feature — input validation (Zod schemas).
 *
 * Server actions parse every input with these before touching the database,
 * and the repository parses again so it is safe on its own. Never re-export
 * this file from `index.ts`: it would pull Zod into every client bundle.
 */

import { z } from "zod";

import { isMonday, isValidDayKey } from "./model/day-keys";
import { ESTIMATE_MAX_MINUTES, NOTES_MAX, SCHEDULE_DATES_MAX, TITLE_MAX } from "./model/todo-limits";

// The limits live in the (Zod-free) model so client forms can show them too.
export { ESTIMATE_MAX_MINUTES, NOTES_MAX, TITLE_MAX };

/** Remove repeated entries while keeping the first-seen order. */
const dedupe = <T,>(items: T[]) => Array.from(new Set(items));

export const todoStatusSchema = z.enum(["todo", "doing", "done"]);
/** The statuses a todo can be created in or reopened to. */
export const todoOpenStatusSchema = z.enum(["todo", "doing"]);

export const todoIdSchema = z.string().trim().min(1).max(64);

const titleSchema = z
  .string()
  .trim()
  .min(1, "Give the todo a title.")
  .max(TITLE_MAX, `Keep the title to ${TITLE_MAX} characters or fewer.`);

const notesSchema = z.string().trim().max(NOTES_MAX, `Keep notes to ${NOTES_MAX} characters or fewer.`);

/** A real calendar date as YYYY-MM-DD (no Feb 30). Shared with the backup contract. */
export const todoDayKeySchema = z.string().refine(isValidDayKey, "Use a real YYYY-MM-DD date.");
const dayKeySchema = todoDayKeySchema;

/** A week allocation is stored as the Monday that starts the week. */
export const todoWeekOfSchema = dayKeySchema.refine(isMonday, "A week allocation must start on a Monday.");
const weekOfSchema = todoWeekOfSchema;

const estimateSchema = z
  .number()
  .int("Use whole minutes.")
  .min(1, "An estimate is at least 1 minute.")
  .max(ESTIMATE_MAX_MINUTES, `An estimate is at most ${ESTIMATE_MAX_MINUTES} minutes (one day).`);

export const todoRecurrenceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily") }),
  z.object({
    kind: z.literal("weekly"),
    // 0 = Sunday ... 6 = Saturday. Stored de-duplicated and sorted.
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Pick at least one weekday.")
      .transform((days) => dedupe(days).sort((a, b) => a - b)),
  }),
  z.object({ kind: z.literal("monthly"), day: z.number().int().min(1).max(31) }),
  z.object({
    kind: z.literal("dates"),
    // Hand-picked calendar days. Stored de-duplicated and in date order.
    dates: z
      .array(dayKeySchema)
      .min(1, "Pick at least one day.")
      .max(SCHEDULE_DATES_MAX, `Pick at most ${SCHEDULE_DATES_MAX} days.`)
      .transform((days) => dedupe(days).sort()),
  }),
]);

const habitIdListSchema = z.array(todoIdSchema).max(20).transform(dedupe);
const identityListSchema = z.array(z.string().trim().min(1).max(160)).max(20).transform(dedupe);

const RECURRENCE_NEEDS_DUE_DATE = "A recurring todo needs a due date.";

/**
 * The "a recurring todo needs a due date" rule as a reusable refinement, so
 * every schema that holds a whole todo (create, backup import) applies it the same way.
 */
export function refineRecurrenceNeedsDueDate(
  todo: { recurrence?: unknown; dueDate?: string | null },
  ctx: z.RefinementCtx,
) {
  if (todo.recurrence && !todo.dueDate) {
    ctx.addIssue({ code: "custom", path: ["recurrence"], message: RECURRENCE_NEEDS_DUE_DATE });
  }
}

export const todoCreateSchema = z
  .object({
    title: titleSchema,
    notes: notesSchema.default(""),
    // New todos start open; "done" is only reached by completing one.
    status: todoOpenStatusSchema.default("todo"),
    favorite: z.boolean().default(false),
    dueDate: dayKeySchema.nullable().default(null),
    weekOf: weekOfSchema.nullable().default(null),
    estimateMinutes: estimateSchema.nullable().default(null),
    recurrence: todoRecurrenceSchema.nullable().default(null),
    habitIds: habitIdListSchema.default([]),
    identities: identityListSchema.default([]),
    // Client-chosen id (a UUID) that makes a retried create return the first attempt's todo.
    requestId: z
      .string()
      .regex(/^[A-Za-z0-9-]{16,64}$/)
      .optional(),
  })
  .superRefine(refineRecurrenceNeedsDueDate);

/**
 * An edit. Every field is optional; only the fields sent are changed.
 * Whether a recurring todo still has a due date after the edit can depend on
 * the saved todo, so the repository re-checks that rule on the merged result.
 */
export const todoUpdateSchema = z
  .object({
    title: titleSchema.optional(),
    notes: notesSchema.optional(),
    favorite: z.boolean().optional(),
    dueDate: dayKeySchema.nullable().optional(),
    weekOf: weekOfSchema.nullable().optional(),
    estimateMinutes: estimateSchema.nullable().optional(),
    recurrence: todoRecurrenceSchema.nullable().optional(),
    habitIds: habitIdListSchema.optional(),
    identities: identityListSchema.optional(),
  })
  .superRefine((patch, ctx) => {
    if (patch.recurrence && patch.dueDate === null) {
      ctx.addIssue({ code: "custom", path: ["recurrence"], message: RECURRENCE_NEEDS_DUE_DATE });
    }
  });

/** A drag/drop or "Move to..." move: a new status, position, due date and/or week. */
export const todoMoveSchema = z.object({
  status: todoStatusSchema.optional(),
  position: z.number().int().min(0).max(100_000).optional(),
  dueDate: dayKeySchema.nullable().optional(),
  weekOf: weekOfSchema.nullable().optional(),
});

/**
 * A column's todo ids in their new display order (at most 60, the most a
 * column can hold). Repeated ids are dropped, keeping the first.
 * Only open todos are ever sent (at most 50 by the open cap); Done has no
 * manual order, so its unbounded history never reaches this limit.
 */
export const todoReorderSchema = z.array(todoIdSchema).max(60).transform(dedupe);

/**
 * A request for one page of older done todos ("Load older"). `before` is a
 * completion day; `afterId` continues within that day. Limit defaults to 30, max 50.
 */
export const todoDonePageSchema = z.object({
  before: dayKeySchema.optional(),
  afterId: todoIdSchema.optional(),
  limit: z.number().int().min(1).max(50).default(30),
});

export type TodoCreateInput = z.input<typeof todoCreateSchema>;
export type TodoUpdateInput = z.input<typeof todoUpdateSchema>;
export type TodoMoveInput = z.input<typeof todoMoveSchema>;
export type TodoCreateData = z.output<typeof todoCreateSchema>;
export type TodoUpdateData = z.output<typeof todoUpdateSchema>;
export type TodoMoveData = z.output<typeof todoMoveSchema>;
export type TodoDonePageInput = z.input<typeof todoDonePageSchema>;
