import { ZodError } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dateAdd, todayKey } from "@/lib/helpers";
import { testTodo } from "@/lib/test/fixtures";

// The real action and Zod contract run; auth and the repository are replaced.
const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  listDoneTodos: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/todos/server", () => ({
  listDoneTodos: mocks.listDoneTodos,
  doneHistoryStart: (today: string) => dateAdd(today, -30),
}));

import { listDoneTodosAction } from "../actions";

describe("listDoneTodosAction (Load older)", () => {
  beforeEach(() => {
    mocks.requireUserId.mockReset().mockResolvedValue("user_1");
    mocks.listDoneTodos.mockReset().mockResolvedValue({ todos: [testTodo({ status: "done" })], hasMore: true });
  });

  it("starts just before the loaded 30 days with a page of 30 when no cursor is given", async () => {
    // Given: a signed-in user
    // When: the first older page is requested
    const page = await listDoneTodosAction();

    // Then: the repository is asked for the signed-in user's todos before the 30-day cutoff
    expect(mocks.listDoneTodos).toHaveBeenCalledWith("user_1", {
      before: dateAdd(todayKey(), -30),
      afterId: undefined,
      limit: 30,
    });
    expect(page.hasMore).toBe(true);
  });

  it("passes the cursor and page size through", async () => {
    // Given / When: a follow-up page from a cursor
    await listDoneTodosAction({ before: "2030-01-05", afterId: "todo_9", limit: 50 });

    // Then
    expect(mocks.listDoneTodos).toHaveBeenCalledWith("user_1", { before: "2030-01-05", afterId: "todo_9", limit: 50 });
  });

  it("rejects an impossible cursor day or a page over 50 before reading anything", async () => {
    // Given / When / Then: bad inputs throw a validation error
    await expect(listDoneTodosAction({ before: "2030-02-30" })).rejects.toBeInstanceOf(ZodError);
    await expect(listDoneTodosAction({ limit: 51 })).rejects.toBeInstanceOf(ZodError);
    expect(mocks.listDoneTodos).not.toHaveBeenCalled();
  });

  it("refuses a signed-out visitor", async () => {
    // Given: no session
    mocks.requireUserId.mockRejectedValue(new Error("Unauthorized"));
    // When / Then
    await expect(listDoneTodosAction()).rejects.toThrow("Unauthorized");
    expect(mocks.listDoneTodos).not.toHaveBeenCalled();
  });
});
