import { beforeEach, describe, expect, it } from "vitest";

import { doneRetentionCutoff } from "../../model/done-retention";
import { compactDoneTodos, hasTodosAwaitingCompaction, listDoneMonthSummaries } from "../todo-compaction.repository";
import { countOlderDoneTodosByIdentity, listDoneTodos } from "../todo-history.repository";
import { completeTodo, reopenTodo } from "../todo-lifecycle.repository";
import { OTHER_USER, USER, createFakeDb, rowById, todoRow, type FakeTodoRow } from "./todo-db-fake";

/**
 * Compaction: done todos older than 90 days are folded into monthly summaries
 * and their detail rows deleted, so the Todo table (not just the UI) stays
 * bounded while all-time identity totals stay the same.
 */

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

const TODAY = "2030-04-01";
const CUTOFF = doneRetentionCutoff(TODAY); // 2030-01-01

/** One done occurrence per day of a daily series, `days` days ending the day before `last`. */
function dailyHistory(days: number, last: string, patch: Partial<FakeTodoRow> = {}): FakeTodoRow[] {
  const end = new Date(`${last}T00:00:00Z`);
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - index - 1);
    return todoRow({
      id: `run_${String(index).padStart(5, "0")}`,
      title: "Run",
      status: "done",
      recurrence: { kind: "daily" },
      completedOn: day.toISOString().slice(0, 10),
      identities: ["a runner"],
      habits: [{ habitId: "h1" }],
      ...patch,
    });
  });
}

describe("todo compaction", () => {
  it("keeps a todo done exactly on the cutoff day and summarises the day before", async () => {
    // Given
    const db = createFakeDb({
      todos: [
        todoRow({ id: "kept", status: "done", completedOn: CUTOFF }),
        todoRow({ id: "old", status: "done", completedOn: "2029-12-31" }),
      ],
    });
    // When
    const result = await compactDoneTodos(USER, TODAY, {}, db as never);
    // Then
    expect(result).toEqual({ compacted: 1, batches: 1, finished: true });
    expect(db.todos.map((row) => row.id)).toEqual(["kept"]);
    expect(db.summaries).toMatchObject([{ userId: USER, month: "2029-12", seriesKey: "one-off", title: null, count: 1 }]);
  });

  it("bounds three years of daily history to the window plus one summary per month", async () => {
    // Given: ~3 years of a daily series, completed every day up to yesterday
    const db = createFakeDb({ todos: dailyHistory(3 * 365, TODAY) });
    const before = await countOlderDoneTodosByIdentity(USER, TODAY, db as never);

    // When: small batches, to exercise the loop
    const result = await compactDoneTodos(USER, TODAY, { batchSize: 100 }, db as never);

    // Then: only rows inside the 90-day window remain (Jan 1 to Mar 31)
    expect(db.todos).toHaveLength(90);
    expect(db.todos.every((row) => row.completedOn! >= CUTOFF)).toBe(true);
    expect(result.compacted).toBe(3 * 365 - 90);
    expect(result.finished).toBe(true);
    // And: one summary row per month beyond the cutoff (Apr 2027 .. Dec 2029)
    expect(db.summaries).toHaveLength(33);
    expect(db.summaries.reduce((sum, row) => sum + row.count, 0)).toBe(result.compacted);
    // And: all-time identity totals are unchanged
    expect(await countOlderDoneTodosByIdentity(USER, TODAY, db as never)).toEqual(before);
    // And: habit-linked counts are kept
    expect(db.summaries.reduce((sum, row) => sum + (row.habitCounts as Record<string, number>).h1, 0)).toBe(result.compacted);
  });

  it("never touches open todos, and the open successor still completes", async () => {
    // Given: an old done occurrence and its still-open next occurrence
    const db = createFakeDb({
      todos: [
        todoRow({ id: "prev", title: "Run", status: "done", recurrence: { kind: "daily" }, completedOn: "2029-06-01" }),
        todoRow({ id: "next", title: "Run", status: "todo", recurrence: { kind: "daily" }, dueDate: "2029-06-02", generatedFromId: "prev" }),
        todoRow({ id: "oldOpen", status: "doing", dueDate: "2029-01-01" }),
      ],
    });
    // When
    await compactDoneTodos(USER, TODAY, {}, db as never);
    // Then: the predecessor is summarised, open todos are untouched
    expect(rowById(db, "prev")).toBeUndefined();
    expect(rowById(db, "next")).toMatchObject({ status: "todo", generatedFromId: "prev" });
    expect(rowById(db, "oldOpen")).toMatchObject({ status: "doing" });
    // And: completing the successor still generates its own successor
    const completed = await completeTodo(USER, "next", TODAY, db as never);
    expect(completed.ok).toBe(true);
    expect(db.todos.some((row) => row.generatedFromId === "next" && row.status === "todo")).toBe(true);
  });

  it("reopen after cleanup reports not found and the count is kept", async () => {
    const db = createFakeDb({ todos: [todoRow({ id: "old", status: "done", completedOn: "2029-06-01" })] });
    await compactDoneTodos(USER, TODAY, {}, db as never);
    expect(await reopenTodo(USER, "old", "todo", db as never)).toEqual({ ok: false, reason: "not_found" });
    expect(db.summaries[0].count).toBe(1);
  });

  it("a todo reopened before cleanup is skipped", async () => {
    const db = createFakeDb({ todos: [todoRow({ id: "old", status: "done", completedOn: "2029-06-01" })] });
    expect((await reopenTodo(USER, "old", "todo", db as never)).ok).toBe(true);
    const result = await compactDoneTodos(USER, TODAY, {}, db as never);
    expect(result.compacted).toBe(0);
    expect(rowById(db, "old")).toMatchObject({ status: "todo" });
    expect(db.summaries).toEqual([]);
  });

  it("takes the per-user lock in every batch", async () => {
    const db = createFakeDb({ todos: dailyHistory(30, "2029-06-01") });
    await compactDoneTodos(USER, TODAY, { batchSize: 10 }, db as never);
    // 3 full batches + 1 empty check batch, each locked
    expect(db.$executeRaw).toHaveBeenCalledTimes(4);
  });

  it("a repeated run changes nothing", async () => {
    const db = createFakeDb({ todos: [...dailyHistory(40, "2029-06-01"), todoRow({ id: "recent", status: "done", completedOn: "2030-03-30" })] });
    await compactDoneTodos(USER, TODAY, {}, db as never);
    const todos = structuredClone(db.todos);
    const summaries = structuredClone(db.summaries);

    const again = await compactDoneTodos(USER, TODAY, {}, db as never);

    expect(again).toEqual({ compacted: 0, batches: 0, finished: true });
    expect(db.todos).toEqual(todos);
    expect(db.summaries).toEqual(summaries);
  });

  it("an interrupted run, once resumed, ends like an uninterrupted one", async () => {
    const seed = () => dailyHistory(250, "2029-12-31");
    const clean = createFakeDb({ todos: seed() });
    await compactDoneTodos(USER, TODAY, { batchSize: 50 }, clean as never);

    // Given: a run that stops after two batches...
    const db = createFakeDb({ todos: seed() });
    const partial = await compactDoneTodos(USER, TODAY, { batchSize: 50, maxBatches: 2 }, db as never);
    expect(partial).toEqual({ compacted: 100, batches: 2, finished: false });
    // ...and a batch that crashes mid-transaction (after the summary write)
    db.todo.deleteMany.mockRejectedValueOnce(new Error("connection lost"));
    await expect(compactDoneTodos(USER, TODAY, { batchSize: 50 }, db as never)).rejects.toThrow("connection lost");
    expect(db.todos).toHaveLength(150);

    // When: the job is rerun
    await compactDoneTodos(USER, TODAY, { batchSize: 50 }, db as never);

    // Then: same rows and summaries as the clean run, nothing double-counted
    expect(db.todos).toEqual(clean.todos);
    const withoutId = (rows: typeof db.summaries) =>
      rows.map((row) => ({ ...row, id: undefined }));
    expect(withoutId(db.summaries)).toEqual(withoutId(clean.summaries));
  });

  it("only reads and changes the given user's rows and summaries", async () => {
    // Given: both users have old done todos and the other user has a summary
    const db = createFakeDb({
      todos: [
        todoRow({ id: "mine", status: "done", completedOn: "2029-06-01" }),
        todoRow({ id: "theirs", userId: OTHER_USER, status: "done", completedOn: "2029-06-01" }),
      ],
      summaries: [
        { id: "s", userId: OTHER_USER, month: "2029-06", seriesKey: "one-off", title: null, count: 5, identityCounts: {}, habitCounts: {} },
      ],
    });
    // When
    await compactDoneTodos(USER, TODAY, {}, db as never);
    // Then
    expect(rowById(db, "theirs")).toBeDefined();
    expect(db.summaries.find((row) => row.id === "s")).toMatchObject({ count: 5 });
    expect(db.summaries.find((row) => row.userId === USER)).toMatchObject({ month: "2029-06", count: 1 });
    expect(db.todo.findMany.mock.calls.every(([args]) => (args as { where: { userId: string } }).where.userId === USER)).toBe(true);
  });

  it("adds to an existing summary instead of replacing it", async () => {
    const db = createFakeDb({
      todos: [todoRow({ id: "old", status: "done", completedOn: "2029-06-01", identities: ["a reader"] })],
      summaries: [
        { id: "s", userId: USER, month: "2029-06", seriesKey: "one-off", title: null, count: 2, identityCounts: { "a reader": 1 }, habitCounts: "bad" },
      ],
    });
    await compactDoneTodos(USER, TODAY, {}, db as never);
    expect(db.summaries).toMatchObject([{ count: 3, identityCounts: { "a reader": 2 }, habitCounts: {} }]);
  });

  it("does nothing for a user with no old history", async () => {
    const db = createFakeDb({ todos: [todoRow({ id: "open" })] });
    expect(await compactDoneTodos(USER, TODAY, {}, db as never)).toEqual({ compacted: 0, batches: 0, finished: true });
    expect(db.todoDoneSummary.upsert).not.toHaveBeenCalled();
  });

  it("keeps Load older paging inside the window stable after cleanup", async () => {
    const db = createFakeDb({ todos: dailyHistory(200, TODAY) });
    const firstPage = await listDoneTodos(USER, { before: "2030-03-01", limit: 10 }, db as never);
    await compactDoneTodos(USER, TODAY, {}, db as never);
    // The same cursor still returns the same page, and paging ends at the cutoff.
    expect(await listDoneTodos(USER, { before: "2030-03-01", limit: 10 }, db as never)).toEqual(firstPage);
    const tail = await listDoneTodos(USER, { before: "2030-01-05", limit: 50 }, db as never);
    expect(tail.todos.map((todo) => todo.completedOn)).toEqual(["2030-01-04", "2030-01-03", "2030-01-02", "2030-01-01"]);
    expect(tail.hasMore).toBe(false);
  });
});

describe("cleanup notice and monthly summaries", () => {
  it("flags only done todos older than the cutoff as awaiting cleanup", async () => {
    const db = createFakeDb({
      todos: [
        todoRow({ id: "edge", status: "done", completedOn: CUTOFF }),
        todoRow({ id: "openOld", status: "todo", completedOn: null, dueDate: "2029-01-01" }),
        todoRow({ id: "theirs", userId: OTHER_USER, status: "done", completedOn: "2029-01-01" }),
      ],
    });
    expect(await hasTodosAwaitingCompaction(USER, TODAY, db as never)).toBe(false);
    db.todos.push(todoRow({ id: "old", status: "done", completedOn: "2029-12-31" }));
    expect(await hasTodosAwaitingCompaction(USER, TODAY, db as never)).toBe(true);
  });

  it("totals summaries per month, newest first, for the user only", async () => {
    const base = { identityCounts: {}, habitCounts: {}, title: null };
    const db = createFakeDb({
      summaries: [
        { ...base, id: "a", userId: USER, month: "2029-05", seriesKey: "one-off", count: 2 },
        { ...base, id: "b", userId: USER, month: "2029-07", seriesKey: "repeat:Run", count: 31 },
        { ...base, id: "c", userId: USER, month: "2029-07", seriesKey: "one-off", count: 1 },
        { ...base, id: "d", userId: USER, month: "2029-06", seriesKey: "one-off", count: 0 },
        { ...base, id: "e", userId: OTHER_USER, month: "2029-08", seriesKey: "one-off", count: 9 },
      ],
    });
    expect(await listDoneMonthSummaries(USER, db as never)).toEqual([
      { month: "2029-07", count: 32 },
      { month: "2029-05", count: 2 },
    ]);
  });
});
