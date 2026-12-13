import { ZodError } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real action and Zod contract run; auth, cache and the repository are replaced.
const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  reorderTodos: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/todos/server", () => ({ reorderTodos: mocks.reorderTodos }));

import { reorderTodosAction } from "../actions";

describe("reorderTodosAction", () => {
  beforeEach(() => {
    mocks.requireUserId.mockReset().mockResolvedValue("user_1");
    mocks.revalidatePath.mockReset();
    mocks.reorderTodos.mockReset().mockResolvedValue({ ok: true, updated: 3 });
  });

  it("saves the signed-in user's column order with repeats removed and refreshes /todos", async () => {
    // Given / When: an order that repeats an id
    const result = await reorderTodosAction(["c", "a", "c", "b"]);

    // Then: the repository gets each id once, in first-seen order
    expect(mocks.reorderTodos).toHaveBeenCalledWith("user_1", ["c", "a", "b"]);
    expect(result).toEqual({ ok: true, updated: 3 });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/todos");
  });

  it("rejects more than 60 ids without touching the database", async () => {
    // Given: 61 ids
    const ids = Array.from({ length: 61 }, (_, index) => `t${index}`);
    // When / Then
    await expect(reorderTodosAction(ids)).rejects.toBeInstanceOf(ZodError);
    expect(mocks.reorderTodos).not.toHaveBeenCalled();
  });

  it("refuses a signed-out visitor", async () => {
    // Given: no session
    mocks.requireUserId.mockRejectedValue(new Error("Unauthorized"));
    // When / Then
    await expect(reorderTodosAction(["a"])).rejects.toThrow("Unauthorized");
    expect(mocks.reorderTodos).not.toHaveBeenCalled();
  });
});