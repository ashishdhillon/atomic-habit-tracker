import "server-only";

/**
 * Shared pieces for the todo repositories: the Prisma `include` that loads
 * habit links, the record -> `Todo` mapper, and small in-transaction helpers
 * (ownership look-ups, cap counts, habit-link checks).
 */

import { Prisma } from "@/lib/generated/prisma/client";
import type { Todo, TodoRecurrence, TodoStatus } from "@/lib/types";

import { todoRecurrenceSchema } from "../contracts";
import { countOpenTodos, type OpenTodoCounts } from "../model/todo-caps";

/** A Prisma client or the transaction client handed to `$transaction(fn)`. */
export type Tx = Prisma.TransactionClient;

export const todoInclude = { habits: { select: { habitId: true } } } as const;

export interface TodoRecord {
  id: string;
  title: string;
  notes: string;
  status: string;
  favorite: boolean;
  dueDate: string | null;
  weekOf: string | null;
  estimateMinutes: number | null;
  recurrence: unknown;
  completedOn: string | null;
  generatedFromId: string | null;
  identities: string[];
  position: number;
  createdAt: Date;
  updatedAt: Date;
  habits: { habitId: string }[];
}

const STATUSES: readonly TodoStatus[] = ["todo", "doing", "done"];

/** Read the stored JSON recurrence; anything malformed is treated as "not recurring". */
export function parseRecurrence(value: unknown): TodoRecurrence | null {
  if (value == null) return null;
  const parsed = todoRecurrenceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Turn a database row into the JSON-safe `Todo` the client store uses. */
export function toTodo(record: TodoRecord): Todo {
  return {
    id: record.id,
    title: record.title,
    notes: record.notes,
    status: STATUSES.includes(record.status as TodoStatus) ? (record.status as TodoStatus) : "todo",
    favorite: record.favorite,
    dueDate: record.dueDate,
    weekOf: record.weekOf,
    estimateMinutes: record.estimateMinutes,
    recurrence: parseRecurrence(record.recurrence),
    completedOn: record.completedOn,
    generatedFromId: record.generatedFromId,
    habitIds: record.habits.map((link) => link.habitId),
    identities: record.identities,
    position: record.position,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Prisma needs a special marker to store SQL NULL in a JSON column. */
export function recurrenceData(recurrence: TodoRecurrence | null) {
  return recurrence ?? Prisma.DbNull;
}

/** Load one of the user's todos. Another user's todo is simply "not found". */
export async function findOwnedTodo(tx: Tx, userId: string, todoId: string): Promise<TodoRecord | null> {
  return tx.todo.findFirst({ where: { id: todoId, userId }, include: todoInclude });
}

/**
 * Take a per-user lock for the rest of the transaction, before counting todos
 * against the caps. Without it two saves arriving at the same moment could
 * both see 49 open todos and both add one, ending at 51. Postgres releases the
 * lock automatically when the transaction commits or rolls back, and other
 * users are never blocked.
 */
export async function lockUserTodos(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
}

/** Count the user's open todos (and recurring ones) inside the current transaction. */
export async function loadOpenCounts(tx: Tx, userId: string): Promise<OpenTodoCounts & { maxPosition: number }> {
  const rows = await tx.todo.findMany({
    where: { userId, status: { not: "done" } },
    select: { status: true, recurrence: true, position: true },
  });
  const maxPosition = rows.reduce((max, row) => Math.max(max, row.position), -1);
  return { ...countOpenTodos(rows), maxPosition };
}

/**
 * True when every habit id belongs to this user and is not archived. Links to
 * another user's habit (or a made-up id) are refused, never silently dropped.
 */
export async function ownsAllHabits(tx: Tx, userId: string, habitIds: readonly string[]): Promise<boolean> {
  if (habitIds.length === 0) return true;
  const owned = await tx.habit.findMany({
    where: { id: { in: [...habitIds] }, userId, archivedAt: null },
    select: { id: true },
  });
  return owned.length === habitIds.length;
}
