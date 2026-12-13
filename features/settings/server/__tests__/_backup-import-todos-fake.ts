import { vi } from "vitest";

import { BACKUP_APP_MARKER, BACKUP_SCHEMA_VERSION } from "../../contracts";

/** Shared mock Prisma client and backup builders for the todo import tests. */

type Row = { id: string; userId?: string; recurrence?: unknown; status?: string };
type Stored = Record<string, unknown> & { id: string; userId: string };

/**
 * A mock Prisma client with a tiny in-memory todo table. `openTodos` are the
 * user's open todos already saved (for the caps); `foreignTodoIds` belong to
 * another account; `ownTodoIds` are already saved for user_1.
 */
export function makeDb({
  ownedHabits = [] as string[],
  openTodos = [] as Row[],
  foreignTodoIds = [] as string[],
  ownTodoIds = [] as string[],
  hiddenFromPrecheck = [] as string[],
} = {}) {
  const table = new Map<string, Stored>();
  for (const id of foreignTodoIds) table.set(id, { id, userId: "someone_else", title: "Theirs" });
  for (const id of ownTodoIds) table.set(id, { id, userId: "user_1", title: "Mine" });
  const tx = {
    // The per-user todo lock taken before counting against the caps.
    $executeRaw: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 0),
    habit: {
      findUnique: vi.fn(async () => null),
      // Only the user's habits are returned, filtered by the asked-for ids.
      findMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) =>
        ownedHabits
          .filter((id) => !args.where.id || args.where.id.in.includes(id))
          .map((id) => ({ id, stackNextId: null })),
      ),
      upsert: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
    todo: {
      findMany: vi.fn(async () => openTodos.map((row) => ({ id: row.id, recurrence: row.recurrence ?? null }))),
      // The ownership pre-check. `findUniqueOverride` lets a test pretend the
      // id looked free here even though another account takes it before the write.
      findUnique: vi.fn(async (args: { where: { id?: string } }) => {
        const row = args.where.id ? table.get(args.where.id) : undefined;
        return row && !hiddenFromPrecheck.includes(row.id) ? { userId: row.userId, id: row.id } : null;
      }),
      // A write limited to { id, userId }: it changes nothing for a row another account owns.
      updateMany: vi.fn(async (args: { where: { id: string; userId: string }; data: Record<string, unknown> }) => {
        const row = table.get(args.where.id);
        if (!row || row.userId !== args.where.userId) return { count: 0 };
        table.set(row.id, { ...row, ...args.data });
        return { count: 1 };
      }),
      // "Skip duplicates": an id that already exists, for anyone, is left alone.
      createMany: vi.fn(async (args: { data: Record<string, unknown>[] }) => {
        let count = 0;
        for (const data of args.data) {
          if (table.has(data.id as string)) continue;
          table.set(data.id as string, data as Stored);
          count += 1;
        }
        return { count };
      }),
    },
    todoHabit: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async (args: { data: { todoId: string; habitId: string }[] }) => ({ count: args.data.length })),
    },
    ...Object.fromEntries(
      ["habitCheckIn", "habitNote", "habitContract", "journalEntry", "identityProfile", "userPreference", "weeklyReview", "lessonProgress", "formationVerdict"].map(
        (model) => [model, { findUnique: vi.fn(async () => null), upsert: vi.fn(async () => ({})) }],
      ),
    ),
  };
  const db = { $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) };
  return { db, tx, table };
}

export function envelope(data: Record<string, unknown>) {
  return { app: BACKUP_APP_MARKER, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: "2030-01-09T00:00:00.000Z", data };
}

export function backupTodo(patch: Record<string, unknown> = {}) {
  return { id: "t1", title: "Book dentist", createdAt: "2030-01-01T09:00:00.000Z", ...patch };
}

export const weekly = { kind: "weekly", weekdays: [1] };

/** The ids of the user's todos that were saved by the import, in order. */
export function writtenIds(table: ReturnType<typeof makeDb>["table"]) {
  return [...table.values()].filter((row) => row.userId === "user_1" && row.title !== "Mine").map((row) => row.id);
}
