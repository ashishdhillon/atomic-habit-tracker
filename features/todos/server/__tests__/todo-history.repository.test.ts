import { beforeEach, describe, expect, it } from "vitest";

import { countOlderDoneTodosByIdentity, doneHistoryStart, hasOlderDoneTodos, listDoneTodos } from "../todo-history.repository";
import { OTHER_USER, USER, createFakeDb, todoRow } from "./todo-db-fake";

/**
 * Older todo history: the store snapshot loads only the last 30 days of done
 * todos, so older ones are summarised as per-identity counts.
 */

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

const TODAY = "2030-03-31";

describe("todo history repository", () => {
  describe("counting older done todos by identity", () => {
    it("counts only the user's done todos completed before the 30-day window", async () => {
      // Given: older done todos, a recent one, an open one and another user's old todo
      const db = createFakeDb({
        todos: [
          todoRow({ id: "old1", status: "done", completedOn: "2030-02-01", identities: ["a runner", "a reader"] }),
          todoRow({ id: "old2", status: "done", completedOn: "2030-02-28", identities: [" a runner "] }),
          todoRow({ id: "recent", status: "done", completedOn: "2030-03-20", identities: ["a runner"] }),
          todoRow({ id: "open", status: "todo", identities: ["a runner"] }),
          todoRow({ id: "theirs", userId: OTHER_USER, status: "done", completedOn: "2030-01-01", identities: ["a runner"] }),
        ],
      });

      // When
      const counts = await countOlderDoneTodosByIdentity(USER, TODAY, db as never);

      // Then: labels are trimmed and only the user's two old todos count
      expect(counts).toEqual({ "a runner": 2, "a reader": 1 });
      // And: the query uses the same cutoff as the loaded list, scoped to the user
      expect(db.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: USER, status: "done", completedOn: { lt: doneHistoryStart(TODAY) } } }),
      );
    });

    it("adds identity counts from summarised (compacted) todos, for the user only", async () => {
      // Given: one old detail row, two of the user's summaries and another user's summary
      const summary = { seriesKey: "one-off", title: null, count: 1, habitCounts: {} };
      const db = createFakeDb({
        todos: [todoRow({ status: "done", completedOn: "2030-02-01", identities: ["a runner"] })],
        summaries: [
          { ...summary, id: "s1", userId: USER, month: "2029-01", identityCounts: { "a runner": 3, "a reader": 1 } },
          { ...summary, id: "s2", userId: USER, month: "2029-02", identityCounts: { "a runner": 2, broken: "x" } },
          { ...summary, id: "s3", userId: OTHER_USER, month: "2029-01", identityCounts: { "a runner": 50 } },
        ],
      });
      // When
      const counts = await countOlderDoneTodosByIdentity(USER, TODAY, db as never);
      // Then: detail rows and summaries add up; malformed values are ignored
      expect(counts).toEqual({ "a runner": 6, "a reader": 1 });
    });

    it("counts a todo once even when it repeats a label", async () => {
      // Given: an old todo listing the same identity twice
      const db = createFakeDb({
        todos: [todoRow({ status: "done", completedOn: "2030-01-05", identities: ["a runner", "a runner "] })],
      });
      // When
      const counts = await countOlderDoneTodosByIdentity(USER, TODAY, db as never);
      // Then
      expect(counts).toEqual({ "a runner": 1 });
    });
  });

  describe("paging older done todos", () => {
    const history = () =>
      createFakeDb({
        todos: [
          todoRow({ id: "d", status: "done", completedOn: "2030-02-20" }),
          todoRow({ id: "b", status: "done", completedOn: "2030-02-10" }),
          todoRow({ id: "a", status: "done", completedOn: "2030-02-10" }),
          todoRow({ id: "c", status: "done", completedOn: "2030-02-10" }),
          todoRow({ id: "recent", status: "done", completedOn: "2030-03-20" }),
          todoRow({ id: "open", status: "todo" }),
          todoRow({ id: "theirs", userId: OTHER_USER, status: "done", completedOn: "2030-02-15" }),
        ],
      });

    it("returns the user's done todos before the cursor, newest day first then by id", async () => {
      // Given: older and recent done todos, an open one and another user's
      const db = history();

      // When: the first page before the 30-day window is asked for
      const page = await listDoneTodos(USER, { before: doneHistoryStart(TODAY) }, db as never);

      // Then: only the user's older done todos, in a stable order, with nothing more to load
      expect(page.todos.map((todo) => todo.id)).toEqual(["d", "a", "b", "c"]);
      expect(page.hasMore).toBe(false);
    });

    it("flags more pages and continues within a shared day without skipping or repeating", async () => {
      // Given: four older todos, three finished on the same day
      const db = history();

      // When: two pages of two are read, the second continuing from the first's last todo
      const first = await listDoneTodos(USER, { before: doneHistoryStart(TODAY), limit: 2 }, db as never);
      const last = first.todos.at(-1)!;
      const second = await listDoneTodos(USER, { before: last.completedOn!, afterId: last.id, limit: 2 }, db as never);

      // Then: together they cover every older todo exactly once
      expect(first).toMatchObject({ hasMore: true });
      expect(first.todos.map((todo) => todo.id)).toEqual(["d", "a"]);
      expect(second.todos.map((todo) => todo.id)).toEqual(["b", "c"]);
      expect(second.hasMore).toBe(false);
    });

    it("caps a page at 50 todos", async () => {
      // Given: 60 old done todos
      const db = createFakeDb({
        todos: Array.from({ length: 60 }, (_, index) =>
          todoRow({ id: `old_${String(index).padStart(2, "0")}`, status: "done", completedOn: "2030-01-01" }),
        ),
      });

      // When: a page of 500 is asked for
      const page = await listDoneTodos(USER, { before: "2030-02-01", limit: 500 }, db as never);

      // Then: only 50 come back and more remain
      expect(page.todos).toHaveLength(50);
      expect(page.hasMore).toBe(true);
    });

    it("tells whether any older done todo exists for the user", async () => {
      // Given: one user with an old done todo and one with only another user's history
      const db = history();
      // When / Then
      await expect(hasOlderDoneTodos(USER, TODAY, db as never)).resolves.toBe(true);
      await expect(hasOlderDoneTodos("user_3", TODAY, db as never)).resolves.toBe(false);
    });
  });
});