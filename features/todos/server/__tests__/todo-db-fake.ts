import { vi } from "vitest";

/**
 * A tiny in-memory stand-in for the Prisma client, covering just the calls the
 * todo repositories make. Each method is a `vi.fn` so tests can also assert on
 * call shapes. Rows live in plain arrays, so tests can check the outcome
 * (what is stored afterwards) rather than only which calls were made.
 */

export const USER = "user_1";
export const OTHER_USER = "user_2";

export interface FakeTodoRow {
  id: string;
  userId: string;
  title: string;
  notes: string;
  status: string;
  favorite: boolean;
  dueDate: string | null;
  weekOf: string | null;
  estimateMinutes: number | null;
  recurrence: unknown;
  completedOn: string | null;
  generatedFromId: string | null;
  identities: string[];
  position: number;
  createdAt: Date;
  updatedAt: Date;
  habits: { habitId: string }[];
}

export interface FakeHabitRow {
  id: string;
  userId: string;
  archivedAt: Date | null;
}

export interface FakeSummaryRow {
  id: string;
  userId: string;
  month: string;
  seriesKey: string;
  title: string | null;
  count: number;
  identityCounts: unknown;
  habitCounts: unknown;
}

type Where = Record<string, unknown>;
type SummaryKey = { userId_month_seriesKey: { userId: string; month: string; seriesKey: string } };

/** Build a stored todo row with sensible defaults. */
export function todoRow(patch: Partial<FakeTodoRow> = {}): FakeTodoRow {
  return {
    id: "todo_1",
    userId: USER,
    title: "Lay out running kit",
    notes: "",
    status: "todo",
    favorite: false,
    dueDate: null,
    weekOf: null,
    estimateMinutes: null,
    recurrence: null,
    completedOn: null,
    generatedFromId: null,
    identities: [],
    position: 0,
    createdAt: new Date("2030-01-01T00:00:00.000Z"),
    updatedAt: new Date("2030-01-01T00:00:00.000Z"),
    habits: [],
    ...patch,
  };
}

/** `count` open todos for the user, the first `recurring` of them recurring. */
export function openRows(count: number, recurring = 0): FakeTodoRow[] {
  return Array.from({ length: count }, (_, index) =>
    todoRow({
      id: `open_${index}`,
      position: index,
      dueDate: index < recurring ? "2030-01-09" : null,
      recurrence: index < recurring ? { kind: "daily" } : null,
    }),
  );
}

/** Does a row match the simple where-filters the repositories use? */
function matches(row: FakeTodoRow, where: Where): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") return (condition as Where[]).some((part) => matches(row, part));
    const value = row[key as keyof FakeTodoRow];
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      const ops = condition as { not?: unknown; gte?: string; gt?: string; lt?: string; in?: unknown[] };
      if ("not" in ops) return value !== ops.not;
      if ("gt" in ops) return value !== null && String(value) > String(ops.gt);
      if ("gte" in ops) return value !== null && String(value) >= String(ops.gte);
      if ("lt" in ops) return value !== null && String(value) < String(ops.lt);
      if ("in" in ops) return (ops.in ?? []).includes(value);
    }
    return value === condition;
  });
}

type OrderBy = Record<string, "asc" | "desc">[];

/** Sort rows like Prisma's `orderBy` list (string/number/date fields only). */
function sortRows(rows: FakeTodoRow[], orderBy: OrderBy = []): FakeTodoRow[] {
  return [...rows].sort((a, b) => {
    for (const rule of orderBy) {
      const [field, direction] = Object.entries(rule)[0];
      const left = a[field as keyof FakeTodoRow] as string | number | Date;
      const right = b[field as keyof FakeTodoRow] as string | number | Date;
      if (left < right) return direction === "asc" ? -1 : 1;
      if (left > right) return direction === "asc" ? 1 : -1;
    }
    return 0;
  });
}

/** Turn Prisma's `Prisma.DbNull` marker (an object) back into a plain null. */
function plainRecurrence(value: unknown): unknown {
  if (value && typeof value === "object" && "kind" in value) return value;
  return null;
}

export function createFakeDb(seed: { todos?: FakeTodoRow[]; habits?: FakeHabitRow[]; summaries?: FakeSummaryRow[] } = {}) {
  const todos: FakeTodoRow[] = (seed.todos ?? []).map((row) => ({ ...row, habits: [...row.habits] }));
  const summaries: FakeSummaryRow[] = (seed.summaries ?? []).map((row) => ({ ...row }));
  const findSummary = ({ userId_month_seriesKey: key }: SummaryKey) =>
    summaries.find((row) => row.userId === key.userId && row.month === key.month && row.seriesKey === key.seriesKey);
  const habits: FakeHabitRow[] = [...(seed.habits ?? [])];
  let nextId = 1;

  const db = {
    todos,
    summaries,
    todoDoneSummary: {
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) => summaries.filter((row) => row.userId === where.userId)),
      findUnique: vi.fn(async ({ where }: { where: SummaryKey }) => findSummary(where) ?? null),
      upsert: vi.fn(
        async ({ where, create, update }: { where: SummaryKey; create: Omit<FakeSummaryRow, "id">; update: Partial<FakeSummaryRow> }) => {
          const existing = findSummary(where);
          if (existing) return Object.assign(existing, update);
          const row = { id: `summary_${nextId++}`, ...create };
          summaries.push(row);
          return row;
        },
      ),
    },
    todo: {
      findFirst: vi.fn(async ({ where }: { where: Where }) => todos.find((row) => matches(row, where)) ?? null),
      findMany: vi.fn(async ({ where, orderBy, take }: { where: Where; orderBy?: OrderBy; take?: number }) => {
        const found = orderBy ? sortRows(todos.filter((row) => matches(row, where)), orderBy) : todos.filter((row) => matches(row, where));
        return take === undefined ? found : found.slice(0, take);
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const { habits: links, recurrence, ...rest } = data as {
          habits?: { create: { habitId: string }[] };
          recurrence: unknown;
        } & Partial<FakeTodoRow>;
        const row = todoRow({
          ...rest,
          id: rest.id ?? `created_${nextId++}`,
          recurrence: plainRecurrence(recurrence),
          habits: links?.create ?? [],
        });
        todos.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
        const row = todos.find((candidate) => matches(candidate, where));
        if (!row) throw new Error("Record to update not found.");
        const { habits: links, ...rest } = data as { habits?: { create: { habitId: string }[] } };
        Object.assign(row, rest);
        if ("recurrence" in rest) row.recurrence = plainRecurrence(rest.recurrence);
        if (links) row.habits = links.create;
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<FakeTodoRow> }) => {
        const hits = todos.filter((row) => matches(row, where));
        hits.forEach((row) => Object.assign(row, data));
        return { count: hits.length };
      }),
      deleteMany: vi.fn(async ({ where }: { where: Where }) => {
        const doomed = todos.filter((row) => matches(row, where));
        doomed.forEach((row) => todos.splice(todos.indexOf(row), 1));
        return { count: doomed.length };
      }),
    },
    habit: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] }; userId: string; archivedAt: null } }) =>
        habits.filter((habit) => where.id.in.includes(habit.id) && habit.userId === where.userId && habit.archivedAt === null),
      ),
    },
    // The per-user advisory lock (a tagged-template raw query); a no-op here.
    $executeRaw: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 0),
    // Like Postgres, a transaction that throws leaves todos and summaries unchanged.
    $transaction: vi.fn(async <T>(fn: (tx: unknown) => Promise<T>) => {
      const savedTodos = todos.map((row) => ({ ...row, habits: [...row.habits] }));
      const savedSummaries = summaries.map((row) => ({ ...row }));
      try {
        return await fn(db);
      } catch (error) {
        todos.splice(0, todos.length, ...savedTodos);
        summaries.splice(0, summaries.length, ...savedSummaries);
        throw error;
      }
    }),
  };
  return db;
}

export type FakeDb = ReturnType<typeof createFakeDb>;

/** Find a stored row by id (for asserting what was persisted). */
export const rowById = (db: FakeDb, id: string) => db.todos.find((row) => row.id === id);
