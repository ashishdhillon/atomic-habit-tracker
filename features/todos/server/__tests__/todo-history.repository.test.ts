import { beforeEach, describe, expect, it } from "vitest";

import { countOlderDoneTodosByIdentity, doneHistoryStart } from "../todo-history.repository";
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
});
