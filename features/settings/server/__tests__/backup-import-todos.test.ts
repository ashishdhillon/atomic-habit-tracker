import { beforeEach, describe, expect, it, vi } from "vitest";

import { BACKUP_APP_MARKER, BACKUP_SCHEMA_VERSION } from "../../contracts";
import { mergeBackup } from "../backup-import";

/**
 * Tests for restoring todos from a backup: links to the user's habits are
 * kept and unknown ones dropped, rows past the 50-open / 10-recurring caps are
 * skipped and counted, done todos are never capped, and an older backup
 * without todos still imports.
 */

type Row = { id: string; userId?: string; recurrence?: unknown; status?: string };

/** A mock Prisma client. `openTodos` are the user's open todos already saved. */
function makeDb({
  ownedHabits = [] as string[],
  openTodos = [] as Row[],
  foreignTodoIds = [] as string[],
  ownTodoIds = [] as string[],
} = {}) {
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
      // `foreignTodoIds` belong to another account; `ownTodoIds` are already saved for user_1.
      findUnique: vi.fn(async (args: { where: { id?: string } }) => {
        if (args.where.id && foreignTodoIds.includes(args.where.id)) return { userId: "someone_else", id: args.where.id };
        if (args.where.id && ownTodoIds.includes(args.where.id)) return { userId: "user_1", id: args.where.id };
        return null;
      }),
      upsert: vi.fn(async () => ({})),
    },
    ...Object.fromEntries(
      ["habitCheckIn", "habitNote", "habitContract", "journalEntry", "identityProfile", "userPreference", "weeklyReview", "lessonProgress", "formationVerdict"].map(
        (model) => [model, { findUnique: vi.fn(async () => null), upsert: vi.fn(async () => ({})) }],
      ),
    ),
  };
  const db = { $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) };
  return { db, tx };
}

function envelope(data: Record<string, unknown>) {
  return { app: BACKUP_APP_MARKER, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: "2030-01-09T00:00:00.000Z", data };
}

function backupTodo(patch: Record<string, unknown> = {}) {
  return { id: "t1", title: "Book dentist", createdAt: "2030-01-01T09:00:00.000Z", ...patch };
}

const weekly = { kind: "weekly", weekdays: [1] };

/** The ids of the todos that were written, in order. */
function writtenIds(tx: ReturnType<typeof makeDb>["tx"]) {
  return tx.todo.upsert.mock.calls.map((call) => (call as unknown as [{ where: { id: string } }])[0].where.id);
}

/** The create/update payload of the n-th todo write. */
function upsertArgs(tx: ReturnType<typeof makeDb>["tx"], n: number) {
  return (tx.todo.upsert.mock.calls[n] as unknown as [{ create: Record<string, unknown> }])[0];
}

describe("mergeBackup todos", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
  });

  it("imports an older backup with no todos block and leaves todos alone", async () => {
    // Given: a backup made before todos existed
    const { db, tx } = makeDb();

    // When
    const summary = await mergeBackup("user_1", envelope({ habits: [] }), db as never);

    // Then: it succeeds and no todo is touched
    expect(summary.todos).toBe(0);
    expect(tx.todo.upsert).not.toHaveBeenCalled();
  });

  it("restores a todo with its fields, identities and links to the user's own habits only", async () => {
    // Given: a todo linked to one habit the user owns and one that does not exist
    const { db, tx } = makeDb({ ownedHabits: ["h_read"] });
    const file = envelope({
      todos: [
        backupTodo({
          status: "doing",
          favorite: true,
          dueDate: "2030-01-10",
          recurrence: weekly,
          identities: ["a reader"],
          habitIds: ["h_read", "h_gone"],
          completedOn: "2030-01-02",
        }),
      ],
    });

    // When
    const summary = await mergeBackup("user_1", file, db as never);

    // Then: one todo is written, for this user, with the unknown link dropped
    expect(summary.todos).toBe(1);
    const [args] = tx.todo.upsert.mock.calls[0] as unknown as [{ create: Record<string, unknown>; update: Record<string, unknown> }];
    expect(args.create).toMatchObject({
      id: "t1",
      userId: "user_1",
      title: "Book dentist",
      status: "doing",
      favorite: true,
      dueDate: "2030-01-10",
      recurrence: weekly,
      identities: ["a reader"],
      habits: { create: [{ habitId: "h_read" }] },
    });
    // And: an open todo never keeps a completion day
    expect(args.create.completedOn).toBeNull();
    expect(args.update).toMatchObject({ habits: { deleteMany: {}, create: [{ habitId: "h_read" }] } });
  });

  it("imports 50 of 55 open todos and counts the other 5 as skipped", async () => {
    // Given: 55 open one-off todos and an empty account
    const { db, tx } = makeDb();
    const todos = Array.from({ length: 55 }, (_, i) => backupTodo({ id: `t${i}`, title: `Task ${i}` }));

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the open cap of 50 holds
    expect(summary.todos).toBe(50);
    expect(summary.skipped).toBe(5);
    expect(writtenIds(tx)).toHaveLength(50);
  });

  it("imports 10 of 12 recurring todos", async () => {
    // Given: 12 open recurring todos
    const { db } = makeDb();
    const todos = Array.from({ length: 12 }, (_, i) =>
      backupTodo({ id: `r${i}`, dueDate: "2030-01-14", recurrence: weekly }),
    );

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the recurring cap of 10 holds
    expect(summary.todos).toBe(10);
    expect(summary.skipped).toBe(2);
  });

  it("counts the todos already in the account against the caps, but not a todo being refreshed", async () => {
    // Given: the account already has 49 open todos, one of which (t0) is also in the backup
    const openTodos = Array.from({ length: 49 }, (_, i) => ({ id: `t${i}` }));
    const { db, tx } = makeDb({ openTodos });
    const todos = [backupTodo({ id: "t0" }), backupTodo({ id: "new1" }), backupTodo({ id: "new2" })];

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: refreshing t0 is fine, one new todo fills the 50th slot, the last is skipped
    expect(writtenIds(tx)).toEqual(["t0", "new1"]);
    expect(summary.skipped).toBe(1);
  });

  it("takes the user's todo lock before counting their open todos", async () => {
    // Given: a backup with one open todo
    const { db, tx } = makeDb();

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo()] }), db as never);

    // Then: the lock for user_1 runs before the open todos are counted
    const [, lockedUser] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, string];
    expect(lockedUser).toBe("user_1");
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.todo.findMany.mock.invocationCallOrder[0]);
  });

  it("always imports done todos, even when the account is at the open cap", async () => {
    // Given: a full account and three done todos in the backup
    const openTodos = Array.from({ length: 50 }, (_, i) => ({ id: `open${i}` }));
    const { db } = makeDb({ openTodos });
    const todos = Array.from({ length: 3 }, (_, i) =>
      backupTodo({ id: `d${i}`, status: "done", completedOn: "2030-01-05" }),
    );

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: all three are restored
    expect(summary.todos).toBe(3);
    expect(summary.skipped).toBe(0);
  });

  it("never overwrites a todo owned by a different user", async () => {
    // Given: a todo id that already belongs to someone else
    const { db, tx } = makeDb({ foreignTodoIds: ["t1"] });

    // When
    const summary = await mergeBackup("user_1", envelope({ todos: [backupTodo()] }), db as never);

    // Then: it is skipped, not written
    expect(tx.todo.upsert).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
  });

  it("drops a series link that points at another user's todo", async () => {
    // Given: a crafted backup whose todo claims to follow someone else's todo
    const { db, tx } = makeDb({ foreignTodoIds: ["their_todo"] });
    const file = envelope({ todos: [backupTodo({ generatedFromId: "their_todo" })] });

    // When
    await mergeBackup("user_1", file, db as never);

    // Then: the todo is restored without the link, so their series is untouched
    expect(upsertArgs(tx, 0).create.generatedFromId).toBeNull();
  });

  it("drops a series link to a todo that exists nowhere", async () => {
    // Given: a link to an id that is not in the account or the file
    const { db, tx } = makeDb();

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo({ generatedFromId: "ghost" })] }), db as never);

    // Then: the link is dropped
    expect(upsertArgs(tx, 0).create.generatedFromId).toBeNull();
  });

  it("keeps a series link to the user's own saved todo", async () => {
    // Given: the predecessor is already in the user's account
    const { db, tx } = makeDb({ ownTodoIds: ["mine"] });

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo({ generatedFromId: "mine" })] }), db as never);

    // Then: the link survives
    expect(upsertArgs(tx, 0).create.generatedFromId).toBe("mine");
  });

  it("keeps a series link to a predecessor restored later in the same file", async () => {
    // Given: the successor is listed before its predecessor in the backup
    const { db, tx } = makeDb();
    const todos = [
      backupTodo({ id: "next", generatedFromId: "prev" }),
      backupTodo({ id: "prev", status: "done", completedOn: "2030-01-05" }),
    ];

    // When
    await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the link survives because "prev" is restored by this import
    expect(upsertArgs(tx, 0).create.generatedFromId).toBe("prev");
  });

  it("rejects the whole file when a todo row is invalid", async () => {
    // Given: a todo with no title (like any other invalid backup record)
    const { db, tx } = makeDb();

    // When / Then: validation fails before anything is written
    await expect(mergeBackup("user_1", envelope({ todos: [backupTodo({ title: "" })] }), db as never)).rejects.toThrow();
    expect(tx.todo.upsert).not.toHaveBeenCalled();
  });
});