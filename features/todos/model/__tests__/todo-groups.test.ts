import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";

import { groupForBoard, groupForList, groupForWeek, isOverdue } from "../todo-groups";

// "Today" is Wednesday 2030-01-09; its week runs Monday 2030-01-07 to Sunday 2030-01-13.
const TODAY = "2030-01-09";
const THIS_MONDAY = "2030-01-07";

const ids = (todos: { id: string }[]) => todos.map((todo) => todo.id);

describe("todo List view sections", () => {
  it("sorts open todos into overdue, today, upcoming and no-date sections", () => {
    // Given: one open todo for each kind of due date
    const todos = [
      testTodo({ id: "late", dueDate: "2030-01-08" }),
      testTodo({ id: "now", dueDate: TODAY }),
      testTodo({ id: "soon", dueDate: "2030-01-10" }),
      testTodo({ id: "someday", dueDate: null }),
    ];

    // When: the list is grouped for today
    const sections = groupForList(todos, TODAY);

    // Then: each todo lands in exactly one matching section
    expect(ids(sections.overdue)).toEqual(["late"]);
    expect(ids(sections.today)).toEqual(["now"]);
    expect(ids(sections.upcoming)).toEqual(["soon"]);
    expect(ids(sections.noDate)).toEqual(["someday"]);
    expect(sections.favourites).toEqual([]);
    expect(sections.done).toEqual([]);
  });

  it("shows a favourite once, in Favourites, even when it is overdue (spec: favourite overdue todo)", () => {
    // Given: a favourite that was due yesterday
    const todo = testTodo({ id: "fav-late", favorite: true, dueDate: "2030-01-08" });

    // When: the list is grouped
    const sections = groupForList([todo], TODAY);

    // Then: it appears only in Favourites and is still flagged overdue for its badge
    expect(ids(sections.favourites)).toEqual(["fav-late"]);
    expect(sections.overdue).toEqual([]);
    expect(isOverdue(todo, TODAY)).toBe(true);
  });

  it("keeps undated and future favourites in Favourites too", () => {
    // Given: favourites with no date, today's date and a future date
    const todos = [
      testTodo({ id: "f1", favorite: true, position: 2 }),
      testTodo({ id: "f2", favorite: true, dueDate: TODAY, position: 0 }),
      testTodo({ id: "f3", favorite: true, dueDate: "2030-02-01", position: 1 }),
    ];

    // When / Then: they are all favourites, in the user's manual order
    expect(ids(groupForList(todos, TODAY).favourites)).toEqual(["f2", "f3", "f1"]);
  });

  it("puts done todos only in Done, newest completion first, even if favourite or overdue", () => {
    // Given: completed todos, one a favourite and one with a past due date
    const todos = [
      testTodo({ id: "old", status: "done", completedOn: "2030-01-02", dueDate: "2030-01-01" }),
      testTodo({ id: "new", status: "done", completedOn: "2030-01-09", favorite: true }),
    ];

    // When: the list is grouped
    const sections = groupForList(todos, TODAY);

    // Then: both are in Done only and neither counts as overdue
    expect(ids(sections.done)).toEqual(["new", "old"]);
    expect(sections.favourites).toEqual([]);
    expect(sections.overdue).toEqual([]);
    expect(isOverdue(todos[0], TODAY)).toBe(false);
  });

  it("treats a 'doing' todo as open", () => {
    // Given: a todo in progress that was due yesterday
    const todo = testTodo({ id: "wip", status: "doing", dueDate: "2030-01-08" });
    // When / Then: it is overdue, not done
    expect(ids(groupForList([todo], TODAY).overdue)).toEqual(["wip"]);
  });

  it("orders dated sections soonest first and same-day todos by position", () => {
    // Given: upcoming todos out of order, two on the same day
    const todos = [
      testTodo({ id: "c", dueDate: "2030-01-20" }),
      testTodo({ id: "b2", dueDate: "2030-01-12", position: 5 }),
      testTodo({ id: "b1", dueDate: "2030-01-12", position: 1 }),
    ];
    // When / Then: earliest date first, then position
    expect(ids(groupForList(todos, TODAY).upcoming)).toEqual(["b1", "b2", "c"]);
  });

  it("stops being overdue once rescheduled to tomorrow (spec: reschedule an overdue todo)", () => {
    // Given: a todo due yesterday, then the same todo moved to tomorrow
    const before = testTodo({ id: "t", dueDate: "2030-01-08" });
    const after = { ...before, dueDate: "2030-01-10" };
    // When / Then: it moves from Overdue to Upcoming
    expect(ids(groupForList([before], TODAY).overdue)).toEqual(["t"]);
    expect(ids(groupForList([after], TODAY).upcoming)).toEqual(["t"]);
    expect(isOverdue(after, TODAY)).toBe(false);
  });

  it("does not treat a todo due today as overdue", () => {
    // Given / When / Then: due today is "Today", not overdue
    expect(isOverdue(testTodo({ dueDate: TODAY }), TODAY)).toBe(false);
  });

  it("returns empty sections for an empty list", () => {
    // Given / When: no todos
    // Then: every section is empty
    expect(groupForList([], TODAY)).toEqual({ favourites: [], overdue: [], today: [], upcoming: [], noDate: [], done: [] });
  });
});

describe("todo Board view columns", () => {
  it("puts each todo in its status column, ordered by position", () => {
    // Given: todos in every status, out of position order
    const todos = [
      testTodo({ id: "t2", status: "todo", position: 2 }),
      testTodo({ id: "d1", status: "doing", position: 0 }),
      testTodo({ id: "t1", status: "todo", position: 1 }),
      testTodo({ id: "x1", status: "done", position: 0, completedOn: TODAY }),
    ];

    // When: the board is built
    const columns = groupForBoard(todos);

    // Then: To do / Doing / Done hold the right cards in order
    expect(ids(columns.todo)).toEqual(["t1", "t2"]);
    expect(ids(columns.doing)).toEqual(["d1"]);
    expect(ids(columns.done)).toEqual(["x1"]);
  });

  it("breaks position ties by creation time", () => {
    // Given: two cards with the same position
    const todos = [
      testTodo({ id: "later", createdAt: "2030-01-02T00:00:00.000Z" }),
      testTodo({ id: "earlier", createdAt: "2030-01-01T00:00:00.000Z" }),
    ];
    // When / Then: the older one comes first
    expect(ids(groupForBoard(todos).todo)).toEqual(["earlier", "later"]);
  });

  it("orders Done by newest completion, then most recently changed, ignoring manual positions", () => {
    // Given: done cards whose stored positions disagree with when they were finished
    const todos = [
      testTodo({ id: "old", status: "done", position: 0, completedOn: "2030-01-02" }),
      testTodo({ id: "new-early", status: "done", position: 1, completedOn: "2030-01-09", updatedAt: "2030-01-09T08:00:00.000Z" }),
      testTodo({ id: "new-late", status: "done", position: 2, completedOn: "2030-01-09", updatedAt: "2030-01-09T20:00:00.000Z" }),
    ];

    // When / Then: the latest finished comes first
    expect(ids(groupForBoard(todos).done)).toEqual(["new-late", "new-early", "old"]);
  });

  it("returns three empty columns for an empty list", () => {
    // Given / When / Then: no todos, three empty columns
    expect(groupForBoard([])).toEqual({ todo: [], doing: [], done: [] });
  });
});

describe("todo Week view columns", () => {
  it("shows Monday to Sunday of the current week", () => {
    // Given / When: the week is built on a Wednesday
    const week = groupForWeek([], TODAY);
    // Then: seven day columns start on Monday and end on Sunday
    expect(week.weekStart).toBe(THIS_MONDAY);
    expect(week.days.map((day) => day.date)).toEqual([
      "2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12", "2030-01-13",
    ]);
    expect(week.thisWeek).toEqual([]);
  });

  it("uses the week that ends on Sunday when today is Sunday", () => {
    // Given / When: the week is built on Sunday 2030-01-13
    // Then: it still starts on Monday 2030-01-07
    expect(groupForWeek([], "2030-01-13").weekStart).toBe(THIS_MONDAY);
  });

  it("places dated todos in their day column (spec: drag to Thursday)", () => {
    // Given: todos due Monday, Thursday and Sunday of this week, one already done
    const todos = [
      testTodo({ id: "mon", dueDate: "2030-01-07" }),
      testTodo({ id: "thu", dueDate: "2030-01-10" }),
      testTodo({ id: "sun", dueDate: "2030-01-13", status: "done", completedOn: "2030-01-13" }),
    ];

    // When: the week is built
    const week = groupForWeek(todos, TODAY);

    // Then: each sits under its own day
    expect(ids(week.days[0].todos)).toEqual(["mon"]);
    expect(ids(week.days[3].todos)).toEqual(["thu"]);
    expect(ids(week.days[6].todos)).toEqual(["sun"]);
  });

  it("puts an undated todo allocated to this week in the 'This week' lane (spec: allocate to this week)", () => {
    // Given: an undated todo allocated to this Monday's week
    const todo = testTodo({ id: "wk", weekOf: THIS_MONDAY });

    // When: the week is built
    const week = groupForWeek([todo], TODAY);

    // Then: it is in the lane and under no specific day
    expect(ids(week.thisWeek)).toEqual(["wk"]);
    expect(week.days.every((day) => day.todos.length === 0)).toBe(true);
  });

  it("shows a todo allocated to this week under its day when its due date is in the week", () => {
    // Given: a todo allocated to this week and due on Friday
    const todo = testTodo({ id: "fri", weekOf: THIS_MONDAY, dueDate: "2030-01-11" });
    // When / Then: it appears in Friday's column, not the lane
    const week = groupForWeek([todo], TODAY);
    expect(ids(week.days[4].todos)).toEqual(["fri"]);
    expect(week.thisWeek).toEqual([]);
  });

  it("keeps a this-week allocation in the lane when its due date is outside the week", () => {
    // Given: a todo allocated to this week but due next month
    const todo = testTodo({ id: "lane", weekOf: THIS_MONDAY, dueDate: "2030-02-01" });
    // When / Then: it is shown in the lane
    expect(ids(groupForWeek([todo], TODAY).thisWeek)).toEqual(["lane"]);
  });

  it("leaves out todos from other weeks and undated todos with no allocation", () => {
    // Given: a todo due next week, one allocated to next week, and one with no date or week
    const todos = [
      testTodo({ id: "next", dueDate: "2030-01-14" }),
      testTodo({ id: "next-week", weekOf: "2030-01-14" }),
      testTodo({ id: "loose" }),
    ];
    // When: the week is built
    const week = groupForWeek(todos, TODAY);
    // Then: none of them is shown
    expect(week.thisWeek).toEqual([]);
    expect(week.days.flatMap((day) => day.todos)).toEqual([]);
  });

  it("orders cards within a day by position", () => {
    // Given: two todos on the same day
    const todos = [
      testTodo({ id: "b", dueDate: TODAY, position: 3 }),
      testTodo({ id: "a", dueDate: TODAY, position: 1 }),
    ];
    // When / Then: lower position first
    expect(ids(groupForWeek(todos, TODAY).days[2].todos)).toEqual(["a", "b"]);
  });

  it("shows open cards first by position, then done cards newest completion first", () => {
    // Given: a day mixing done and open cards whose positions interleave
    const todos = [
      testTodo({ id: "done_old", dueDate: TODAY, status: "done", completedOn: "2030-01-01", position: 0 }),
      testTodo({ id: "open_2", dueDate: TODAY, position: 2 }),
      testTodo({ id: "done_new", dueDate: TODAY, status: "done", completedOn: "2030-01-05", position: 1 }),
      testTodo({ id: "open_1", dueDate: TODAY, status: "doing", position: 1 }),
    ];
    // When
    const day = groupForWeek(todos, TODAY).days[2];
    // Then: done positions never mix into the open order
    expect(ids(day.todos)).toEqual(["open_1", "open_2", "done_new", "done_old"]);
  });

  it("puts done cards after open ones in the This week lane too", () => {
    // Given: a done and an open card allocated to this week
    const todos = [
      testTodo({ id: "done", weekOf: THIS_MONDAY, status: "done", completedOn: "2030-01-02", position: 0 }),
      testTodo({ id: "open", weekOf: THIS_MONDAY, position: 5 }),
    ];
    // When / Then
    expect(ids(groupForWeek(todos, TODAY).thisWeek)).toEqual(["open", "done"]);
  });
});
