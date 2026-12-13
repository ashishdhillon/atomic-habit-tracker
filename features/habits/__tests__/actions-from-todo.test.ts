import { beforeEach, describe, expect, it, vi } from "vitest";

import { testHabit } from "@/lib/test/fixtures";

// ---------------------------------------------------------------------------
// Mocks — hoisted so they exist before the real action module is imported.
// The habits and todos repositories are faked; the action code itself is real.
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  createHabit: vi.fn(),
  deleteTodo: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/habits/server", () => ({
  createHabit: mocks.createHabit,
  updateHabit: vi.fn(),
  archiveHabit: vi.fn(),
  upsertCheckIn: vi.fn(),
  saveFormationVerdict: vi.fn(),
}));
vi.mock("@/features/todos/server", () => ({ deleteTodo: mocks.deleteTodo }));

const draft = { name: "Water the plants", identity: "a gardener" };

describe("createHabitAction: turning a recurring todo into a habit", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.requireUserId.mockResolvedValue("user_1");
    mocks.deleteTodo.mockResolvedValue({ ok: true, id: "todo_1" });
  });

  it("creates the habit and removes the source todo when under the habit cap", async () => {
    // Given: the user has room for another habit
    mocks.createHabit.mockResolvedValue({ ok: true, habit: testHabit({ id: "h_new", name: "Water the plants" }) });
    const { createHabitAction } = await import("@/features/habits/actions");

    // When: the habit is created from the todo
    const result = await createHabitAction(draft, "todo_1");

    // Then: the habit exists, the todo is deleted for the same user, and /todos is refreshed
    expect(result).toMatchObject({ ok: true, habit: { id: "h_new" } });
    expect(mocks.deleteTodo).toHaveBeenCalledWith("user_1", "todo_1");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/todos");
  });

  it("still returns the saved habit when deleting the todo fails", async () => {
    // Given: the habit saves, but the todo delete throws (e.g. a database hiccup)
    mocks.createHabit.mockResolvedValue({ ok: true, habit: testHabit({ id: "h_new" }) });
    mocks.deleteTodo.mockRejectedValue(new Error("connection reset"));
    const { createHabitAction } = await import("@/features/habits/actions");

    // When
    const result = await createHabitAction(draft, "todo_1");

    // Then: the action resolves with the habit and says the todo is still there
    expect(result).toMatchObject({ ok: true, habit: { id: "h_new" }, promotedTodoRemoved: false });
  });

  it("reports the todo as removed after a successful delete", async () => {
    // Given: both the habit save and the todo delete succeed
    mocks.createHabit.mockResolvedValue({ ok: true, habit: testHabit({ id: "h_new" }) });
    const { createHabitAction } = await import("@/features/habits/actions");

    // When
    const result = await createHabitAction(draft, "todo_1");

    // Then
    expect(result).toMatchObject({ ok: true, promotedTodoRemoved: true });
  });

  it("leaves the todo untouched when the habit cap refuses the create", async () => {
    // Given: the user already has the maximum number of active habits
    mocks.createHabit.mockResolvedValue({ ok: false, reason: "cap" });
    const { createHabitAction } = await import("@/features/habits/actions");

    // When: they try to turn the todo into a habit
    const result = await createHabitAction(draft, "todo_1");

    // Then: the cap refusal is returned and the todo is not deleted
    expect(result).toEqual({ ok: false, reason: "cap" });
    expect(mocks.deleteTodo).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalledWith("/todos");
  });

  it("never deletes a todo when the habit was not made from one", async () => {
    // Given: a normal habit create with no source todo
    mocks.createHabit.mockResolvedValue({ ok: true, habit: testHabit({ id: "h_plain" }) });
    const { createHabitAction } = await import("@/features/habits/actions");

    // When
    const result = await createHabitAction(draft);

    // Then: the habit is created and no todo is touched
    expect(result.ok).toBe(true);
    expect(mocks.deleteTodo).not.toHaveBeenCalled();
  });

  it("still creates the habit when the todo belongs to someone else", async () => {
    // Given: the todo id is not the user's, so the user-scoped delete finds nothing
    mocks.createHabit.mockResolvedValue({ ok: true, habit: testHabit({ id: "h_new" }) });
    mocks.deleteTodo.mockResolvedValue({ ok: false, reason: "not_found" });
    const { createHabitAction } = await import("@/features/habits/actions");

    // When
    const result = await createHabitAction(draft, "someone_elses_todo");

    // Then: the delete was scoped to the signed-in user and the habit is kept
    expect(mocks.deleteTodo).toHaveBeenCalledWith("user_1", "someone_elses_todo");
    expect(result).toMatchObject({ ok: true, habit: { id: "h_new" } });
  });
});