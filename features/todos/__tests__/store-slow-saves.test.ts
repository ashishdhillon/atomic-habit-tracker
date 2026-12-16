import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { completeTodoAction, createTodoAction, moveTodoAction, reorderTodosAction, updateTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { SAVE_GIVE_UP_MESSAGE, SAVE_GIVE_UP_MS, SAVE_SLOW_MESSAGE, SAVE_SLOW_MS, SAVE_SLOW_TITLE, SAVING_NOTICE_MS } from "@/features/todos/store-changes";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Slow database writes: an edit shows at once, a slow one is marked
 * "Saving…" then "Still saving…" (with a toast), is never undone just for
 * being slow, and is reconciled once the late answer arrives.
 */

vi.mock("@/features/todos/actions", () => ({
  createTodoAction: vi.fn(),
  updateTodoAction: vi.fn(),
  moveTodoAction: vi.fn(),
  completeTodoAction: vi.fn(),
  reopenTodoAction: vi.fn(),
  deleteTodoAction: vi.fn(),
  listDoneTodosAction: vi.fn(),
  reorderTodosAction: vi.fn(),
}));

type UpdateResult = Awaited<ReturnType<typeof updateTodoAction>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const original = testTodo({ id: "t", title: "Stretch", favorite: false, status: "todo" });
const other = testTodo({ id: "u", title: "Read", favorite: false, status: "todo" });

function renderSlice(todos: Todo[] = [original, other]) {
  const showToast = vi.fn();
  return { showToast, ...renderHook(() => useTodosSlice({ todos }, showToast)) };
}

const find = (todos: Todo[], id: string) => todos.find((todo) => todo.id === id);

describe("todos store: slow saves", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(updateTodoAction).mockReset();
    vi.mocked(completeTodoAction).mockReset();
    vi.mocked(createTodoAction).mockReset();
    vi.mocked(moveTodoAction).mockReset();
    vi.mocked(reorderTodosAction).mockReset().mockResolvedValue({ ok: true, updated: 2 });
  });
  afterEach(() => vi.useRealTimers());

  it("keeps a fast save free of any saving notice", async () => {
    vi.mocked(updateTodoAction).mockResolvedValue({ ok: true, todo: { ...original, title: "Stretch well" } });
    const { result, showToast } = renderSlice();

    await act(async () => {
      expect(await result.current.updateTodo("t", { title: "Stretch well" })).toBe(true);
      vi.advanceTimersByTime(SAVE_SLOW_MS);
    });
    expect(result.current.todoSaving).toEqual({});
    expect(showToast).not.toHaveBeenCalled();
  });

  it("marks a slow edit Saving…, then Still saving… with a toast, and clears it on success", async () => {
    const slow = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValue(slow.promise);
    const { result, showToast } = renderSlice();

    let saved!: Promise<boolean>;
    act(() => {
      saved = result.current.updateTodo("t", { title: "Stretch well" });
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");
    expect(result.current.todoSaving).toEqual({});

    act(() => vi.advanceTimersByTime(SAVING_NOTICE_MS));
    expect(result.current.todoSaving).toEqual({ t: "saving" });
    act(() => vi.advanceTimersByTime(SAVE_SLOW_MS));
    expect(result.current.todoSaving).toEqual({ t: "slow" });
    expect(showToast).toHaveBeenCalledWith(SAVE_SLOW_TITLE, SAVE_SLOW_MESSAGE);
    // Being slow never undoes the change on screen.
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");

    await act(async () => {
      slow.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      expect(await saved).toBe(true);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");
    expect(result.current.todoSaving).toEqual({});
    expect(updateTodoAction).toHaveBeenCalledTimes(1);
  });

  it("undoes a very slow edit only when the server finally fails, and says so", async () => {
    const slow = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValue(slow.promise);
    const { result, showToast } = renderSlice();

    let saved!: Promise<boolean>;
    act(() => {
      saved = result.current.updateTodo("t", { title: "Stretch well" });
    });
    act(() => vi.advanceTimersByTime(SAVE_SLOW_MS));
    await act(async () => {
      slow.reject(new Error("offline"));
      expect(await saved).toBe(false);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch");
    expect(result.current.todoSaving).toEqual({});
    expect(showToast).toHaveBeenLastCalledWith("Couldn't save todo", "offline");
  });

  it("gives up on a save that never answers, undoes it, and sends the next change", async () => {
    const stalled = deferred<UpdateResult>();
    vi.mocked(updateTodoAction)
      .mockReturnValueOnce(stalled.promise)
      .mockResolvedValueOnce({ ok: true, todo: { ...original, favorite: true } });
    const { result, showToast } = renderSlice();

    let saved!: Promise<boolean>;
    act(() => {
      saved = result.current.updateTodo("t", { title: "Stretch well" });
    });
    await act(async () => {
      vi.advanceTimersByTime(SAVE_GIVE_UP_MS);
      expect(await saved).toBe(false);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch");
    expect(result.current.todoSaving).toEqual({});
    expect(showToast).toHaveBeenLastCalledWith("Couldn't save todo", SAVE_GIVE_UP_MESSAGE);

    // The stalled call no longer blocks this todo's queue.
    await act(async () => {
      expect(await result.current.updateTodo("t", { favorite: true })).toBe(true);
    });
    expect(updateTodoAction).toHaveBeenCalledTimes(2);
    expect(find(result.current.todos, "t")?.favorite).toBe(true);
  });

  it("still shows a given-up save that lands late, and ignores one that fails late", async () => {
    const landed = deferred<UpdateResult>();
    const lost = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValueOnce(landed.promise).mockReturnValueOnce(lost.promise);
    const { result } = renderSlice();

    act(() => {
      void result.current.updateTodo("t", { title: "Stretch well" });
      void result.current.updateTodo("u", { title: "Read more" });
    });
    await act(async () => {
      vi.advanceTimersByTime(SAVE_GIVE_UP_MS);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch");

    await act(async () => {
      landed.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      lost.reject(new Error("offline"));
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");
    expect(find(result.current.todos, "u")?.title).toBe("Read");
  });

  it("shows one slow toast while several saves are slow, and again for a later slow spell", async () => {
    const first = deferred<UpdateResult>();
    const second = deferred<UpdateResult>();
    const third = deferred<UpdateResult>();
    vi.mocked(updateTodoAction)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const { result, showToast } = renderSlice();
    const slowToasts = () => showToast.mock.calls.filter(([title]) => title === SAVE_SLOW_TITLE).length;

    act(() => {
      void result.current.updateTodo("t", { title: "Stretch well" });
      void result.current.updateTodo("u", { title: "Read more" });
    });
    act(() => vi.advanceTimersByTime(SAVE_SLOW_MS));
    expect(slowToasts()).toBe(1);
    expect(result.current.todoSaving).toEqual({ t: "slow", u: "slow" });

    await act(async () => {
      first.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      second.resolve({ ok: true, todo: { ...other, title: "Read more" } });
    });
    act(() => {
      void result.current.updateTodo("t", { favorite: true });
    });
    act(() => vi.advanceTimersByTime(SAVE_SLOW_MS));
    expect(slowToasts()).toBe(2);
    await act(async () => third.resolve({ ok: true, todo: { ...original, title: "Stretch well", favorite: true } }));
  });

  it("does not block or mark other todos while one is slow", async () => {
    vi.mocked(updateTodoAction).mockImplementation((id) =>
      id === "t" ? new Promise<UpdateResult>(() => {}) : Promise.resolve({ ok: true, todo: { ...other, favorite: true } }),
    );
    const { result } = renderSlice();

    act(() => {
      void result.current.updateTodo("t", { title: "Stretch well" });
    });
    await act(async () => {
      expect(await result.current.updateTodo("u", { favorite: true })).toBe(true);
    });
    act(() => vi.advanceTimersByTime(SAVING_NOTICE_MS));
    expect(find(result.current.todos, "u")?.favorite).toBe(true);
    expect(result.current.todoSaving).toEqual({ t: "saving" });
  });

  it("reconciles a late success without wiping a newer edit, and sends the newer edit only after it", async () => {
    const late = deferred<UpdateResult>();
    const newer = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValueOnce(late.promise).mockReturnValueOnce(newer.promise);
    const { result } = renderSlice();

    act(() => {
      void result.current.updateTodo("t", { title: "Stretch well" });
    });
    act(() => vi.advanceTimersByTime(SAVE_SLOW_MS));
    act(() => {
      void result.current.updateTodo("t", { favorite: true });
    });
    expect(updateTodoAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      late.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      await Promise.resolve();
    });
    expect(find(result.current.todos, "t")).toMatchObject({ title: "Stretch well", favorite: true });
    // Still waiting for the star, so the todo stays marked.
    expect(result.current.todoSaving.t).toBeDefined();
    expect(updateTodoAction).toHaveBeenCalledTimes(2);

    await act(async () => {
      newer.resolve({ ok: true, todo: { ...original, title: "Stretch well", favorite: true } });
      await Promise.resolve();
    });
    expect(result.current.todoSaving).toEqual({});
  });

  it("keeps the newer edit when an earlier slow one is refused late", async () => {
    const late = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValueOnce(late.promise);
    vi.mocked(updateTodoAction).mockResolvedValueOnce({ ok: true, todo: { ...original, favorite: true } });
    const { result } = renderSlice();

    act(() => {
      void result.current.updateTodo("t", { title: "Stretch well" });
      void result.current.updateTodo("t", { favorite: true });
    });
    await act(async () => {
      vi.advanceTimersByTime(SAVE_SLOW_MS);
      late.resolve({ ok: false, reason: "not_found" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(find(result.current.todos, "t")).toMatchObject({ title: "Stretch", favorite: true });
  });

  it("retrying a completion after a failure sends one write at a time and ends done", async () => {
    vi.mocked(completeTodoAction)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: true, todo: { ...original, status: "done", completedOn: "2030-01-09" }, next: null });
    const { result } = renderSlice();

    await act(async () => {
      expect(await result.current.completeTodo("t")).toBe(false);
    });
    expect(find(result.current.todos, "t")?.status).toBe("todo");
    await act(async () => {
      expect(await result.current.completeTodo("t")).toBe(true);
    });
    expect(find(result.current.todos, "t")?.status).toBe("done");
    expect(completeTodoAction).toHaveBeenCalledTimes(2);
  });

  it("sends a request id with every create and reuses a given one, so a retry can't duplicate", async () => {
    const saved = testTodo({ id: "req-0000000000000001", title: "Plan" });
    vi.mocked(createTodoAction).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true, todo: saved });
    const { result } = renderSlice([]);

    await act(async () => {
      expect(await result.current.createTodo({ title: "Plan", requestId: saved.id })).toBe(false);
      expect(await result.current.createTodo({ title: "Plan", requestId: saved.id })).toBe(true);
    });
    expect(vi.mocked(createTodoAction).mock.calls.map(([draft]) => draft.requestId)).toEqual([saved.id, saved.id]);
    expect(result.current.todos.map((todo) => todo.id)).toEqual([saved.id]);

    // A create without one still gets a fresh id from the store.
    vi.mocked(createTodoAction).mockResolvedValueOnce({ ok: true, todo: testTodo({ id: "other", title: "Read" }) });
    await act(async () => {
      await result.current.createTodo({ title: "Read" });
    });
    expect(vi.mocked(createTodoAction).mock.calls[2][0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  describe("reordering on the Board/Week", () => {
    const a = testTodo({ id: "a", position: 0 });
    const d = testTodo({ id: "d", status: "doing", position: 0 });
    const doingOrder = (todos: Todo[]) =>
      todos.filter((todo) => todo.status === "doing").sort((x, y) => x.position - y.position).map((todo) => todo.id);

    it("keeps a slow drag on screen, marks it Saving…, then saves the order once the move lands", async () => {
      const move = deferred<Awaited<ReturnType<typeof moveTodoAction>>>();
      vi.mocked(moveTodoAction).mockReturnValue(move.promise);
      const { result } = renderSlice([a, d]);

      let placed!: Promise<boolean>;
      act(() => {
        placed = result.current.placeTodo("a", { status: "doing" }, ["a", "d"]);
      });
      await act(async () => {
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
        vi.advanceTimersByTime(SAVE_SLOW_MS);
      });
      expect(doingOrder(result.current.todos)).toEqual(["a", "d"]);
      expect(result.current.todoSaving.a).toBe("slow");
      expect(reorderTodosAction).not.toHaveBeenCalled();

      await act(async () => {
        move.resolve({ ok: true, todo: { ...a, status: "doing", position: 0 }, next: null, removedNextId: null });
        expect(await placed).toBe(true);
      });
      expect(reorderTodosAction).toHaveBeenCalledWith(["a", "d"]);
      expect(doingOrder(result.current.todos)).toEqual(["a", "d"]);
      expect(result.current.todoSaving).toEqual({});
    });

    it("puts the card back and saves no order when a slow move finally fails", async () => {
      const move = deferred<Awaited<ReturnType<typeof moveTodoAction>>>();
      vi.mocked(moveTodoAction).mockReturnValue(move.promise);
      const { result } = renderSlice([a, d]);

      let placed!: Promise<boolean>;
      act(() => {
        placed = result.current.placeTodo("a", { status: "doing" }, ["a", "d"]);
      });
      await act(async () => {
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
        vi.advanceTimersByTime(SAVE_SLOW_MS);
        move.reject(new Error("offline"));
        expect(await placed).toBe(false);
      });
      expect(find(result.current.todos, "a")?.status).toBe("todo");
      expect(reorderTodosAction).not.toHaveBeenCalled();
      expect(result.current.todoSaving).toEqual({});
    });

    it("runs an edit made during a slow drag after the drag, keeping both", async () => {
      const move = deferred<Awaited<ReturnType<typeof moveTodoAction>>>();
      vi.mocked(moveTodoAction).mockReturnValue(move.promise);
      vi.mocked(updateTodoAction).mockResolvedValue({ ok: true, todo: { ...a, status: "doing", favorite: true } });
      const { result } = renderSlice([a, d]);

      act(() => {
        void result.current.placeTodo("a", { status: "doing" }, ["a", "d"]);
      });
      act(() => {
        void result.current.updateTodo("a", { favorite: true });
      });
      expect(updateTodoAction).not.toHaveBeenCalled();
      await act(async () => {
        move.resolve({ ok: true, todo: { ...a, status: "doing", position: 0 }, next: null, removedNextId: null });
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
      });
      expect(updateTodoAction).toHaveBeenCalledTimes(1);
      expect(find(result.current.todos, "a")).toMatchObject({ status: "doing", favorite: true });
    });
  });
});
