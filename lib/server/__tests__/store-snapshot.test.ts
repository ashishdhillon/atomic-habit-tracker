import { beforeEach, describe, expect, it, vi } from "vitest";

import { getStoreSnapshot } from "@/lib/server/store-snapshot";

// Only `listHabits` is stubbed; every other repository runs for real against
// the hand-built mock Prisma client below.
vi.mock("@/features/habits/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/habits/server")>()),
  listHabits: vi.fn(async () => [{ id: "habit_1", name: "Read" }]),
}));

describe("store snapshot composition", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
  });

  it("builds a store snapshot from all user-scoped reflection sources and todos", async () => {
    const db = {
      journalEntry: { findMany: vi.fn(async () => []) },
      identityProfile: { upsert: vi.fn(async () => ({ statement: "I show up", values: [] })) },
      weeklyReview: {
        findUnique: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
      },
      lessonProgress: { findMany: vi.fn(async () => [{ lessonId: 2 }]) },
      formationVerdict: { findMany: vi.fn(async () => []) },
      pet: { findMany: vi.fn(async () => []) },
      petFeedLog: {
        groupBy: vi.fn(async () => [{ dateKey: "2030-01-01", _sum: { amount: 2 } }]),
      },
      // Pet care: one spent water and one drink for each candidate day.
      worldDay: { findFirst: vi.fn(async () => ({ slot: 0, water: 5, soap: 3, toys: 4 })) },
      petCareLog: { groupBy: vi.fn(async () => [{ petId: "pet_1", action: "drink", _count: { _all: 1 } }]) },
      habitCheckIn: { count: vi.fn(async () => 1) },
      todo: {
        // An older done todo exists, so the page can offer "Load older".
        findFirst: vi.fn(async () => ({ id: "todo_old" })),
        findMany: vi.fn(async (args: { where: { completedOn?: { lt: string } } }) =>
          // The older-history query (completed before the window) only needs identity labels.
          args.where.completedOn?.lt
            ? [{ identities: ["a runner"] }, { identities: ["a runner", "a reader"] }]
            : [
          {
            id: "todo_1",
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
            habits: [{ habitId: "habit_1" }],
          },
        ],
        ),
      },
      // Older history already summarised by month (identity counts add to the totals).
      todoDoneSummary: {
        findMany: vi.fn(async () => [{ month: "2029-01", count: 4, identityCounts: { "a runner": 4 } }]),
      },
      userPreference: {
        upsert: vi.fn(async () => ({
          theme: "light",
          accentHue: 60,
          remindersEnabled: true,
          weeklyReviewNudge: true,
          accountabilityNudge: false,
          onboardingSeen: false,
          lessonMode: "sequential",
          timezone: "UTC",
        })),
      },
    };

    await expect(getStoreSnapshot("user_1", "2030-01-01", db as never)).resolves.toMatchObject({
      habits: [{ id: "habit_1" }],
      completedLessons: [2],
      identity: { statement: "I show up" },
      todos: [{ id: "todo_1", habitIds: ["habit_1"], createdAt: "2030-01-01T00:00:00.000Z" }],
      // Done todos older than the loaded window arrive only as per-identity counts.
      olderTodoIdentityCounts: { "a runner": 6, "a reader": 1 },
      todoHistoryStart: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      hasOlderDoneTodos: true,
      // Summarised months, and an old done todo still awaiting cleanup (findFirst finds one).
      doneHistory: { months: [{ month: "2029-01", count: 4 }], cleanupPending: true },
      // Feeds per day, for the browser to pick its own day.
      petFeedsUsedByDay: { "2030-01-01": 2 },
    });
    const careSnapshot = await getStoreSnapshot("user_1", "2030-01-01", db as never);
    // Care status for each candidate day, so the browser can pick its own.
    const careDays = Object.values(careSnapshot.petCareByDay ?? {});
    expect(careDays).toHaveLength(3);
    expect(careDays[0]).toEqual({ pool: { water: 5, soap: 3, toys: 4 }, flightsUsed: 0, habitsDone: 1, usage: { pet_1: { drink: 1 } } });
    // One query per snapshot covers the three days the browser's "today" could be.
    expect(db.petFeedLog.groupBy).toHaveBeenCalledTimes(2);
    expect(db.petFeedLog.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user_1", dateKey: { in: [expect.any(String), expect.any(String), expect.any(String)] } },
      }),
    );
    // Todos are loaded for this user only: open ones plus recently completed ones.
    expect(db.todo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "user_1",
          OR: [{ status: { not: "done" } }, { status: "done", completedOn: { gte: expect.any(String) } }],
        },
      }),
    );
    // And the older counts use the very same cutoff day, so no todo is counted in both.
    const snapshot = await getStoreSnapshot("user_1", "2030-01-01", db as never);
    expect(db.todo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user_1", status: "done", completedOn: { lt: snapshot.todoHistoryStart } },
      }),
    );
  });
});
