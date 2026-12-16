import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MAX_NEW_PER_DAY, MAX_NOTIFICATIONS, type NotificationCandidate } from "../../model/kinds";
import {
  dismissNotifications,
  listNotifications,
  markNotificationRead,
  restoreNotifications,
  syncNotifications,
} from "../notifications.repository";
import { recordSync, resetSyncThrottle, shouldSync } from "../sync-throttle";

/** Minimal in-memory Prisma stand-in for the notification table. */
type Row = Record<string, unknown> & { id: string; userId: string; dedupKey: string; createdAt: Date; expiresAt: Date; readAt: Date | null; dismissedAt: Date | null };
type Where = Record<string, unknown>;

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    const value = row[key];
    if (cond === null) return value === null;
    if (typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as { in?: unknown[]; gt?: Date; lte?: Date; not?: null };
      if (c.in && !c.in.includes(value)) return false;
      if (c.gt && !((value as Date) > c.gt)) return false;
      if (c.lte && !((value as Date) <= c.lte)) return false;
      if ("not" in c && c.not === null && value === null) return false;
      return true;
    }
    return value === cond;
  });
}

function fakeDb() {
  const rows: Row[] = [];
  let seq = 0;
  const newest = (a: Row, b: Row) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
  const notification = {
    findMany: vi.fn(async ({ where, skip = 0, take }: { where: Where; skip?: number; take?: number }) => {
      const found = rows.filter((r) => matches(r, where)).sort(newest).slice(skip);
      return take === undefined ? found : found.slice(0, take);
    }),
    count: vi.fn(async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length),
    createMany: vi.fn(async ({ data }: { data: Omit<Row, "id" | "readAt" | "dismissedAt">[] }) => {
      let count = 0;
      for (const d of data) {
        if (rows.some((r) => r.userId === d.userId && r.dedupKey === d.dedupKey)) continue;
        seq += 1;
        rows.push({ ...d, id: `n${String(seq).padStart(3, "0")}`, readAt: null, dismissedAt: null } as Row);
        count += 1;
      }
      return { count };
    }),
    deleteMany: vi.fn(async ({ where }: { where: Where }) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i -= 1) if (matches(rows[i], where)) rows.splice(i, 1);
      return { count: before - rows.length };
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<Row> }) => {
      const hit = rows.filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data);
      return { count: hit.length };
    }),
  };
  const db = {
    notification,
    $executeRaw: vi.fn(async () => 0),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  };
  return { db: db as never, rows, raw: db };
}

const NOW = Date.parse("2030-06-10T12:00:00.000Z");
const DAY = 86_400_000;
const A = "user_a";
const B = "user_b";
const cand = (n: number, patch: Partial<NotificationCandidate> = {}): NotificationCandidate => ({
  kind: "journal",
  dedupKey: `k${n}`,
  title: `Card ${n}`,
  body: "Body",
  route: "/journal",
  action: "write-entry",
  entityId: null,
  ...patch,
});

describe("notifications repository", () => {
  let fake: ReturnType<typeof fakeDb>;
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
    fake = fakeDb();
  });

  it("creates cards once; a second sync with the same keys adds nothing", async () => {
    expect(await syncNotifications(A, [cand(1), cand(2)], NOW, fake.db)).toBe(2);
    expect(await syncNotifications(A, [cand(1), cand(2)], NOW + 1000, fake.db)).toBe(0);
    expect(await listNotifications(A, NOW, fake.db)).toHaveLength(2);
    expect(fake.raw.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it("drops candidates with a route or action outside the allow-list", async () => {
    await syncNotifications(A, [cand(1, { route: "https://evil.test" }), cand(2, { action: "nuke" as never }), cand(3)], NOW, fake.db);
    expect(fake.rows.map((r) => r.dedupKey)).toEqual(["k3"]);
  });

  it("creates at most the daily budget of new cards", async () => {
    const many = Array.from({ length: 15 }, (_, i) => cand(i));
    expect(await syncNotifications(A, many, NOW, fake.db)).toBe(MAX_NEW_PER_DAY);
    expect(await syncNotifications(A, many, NOW + 1000, fake.db)).toBe(0);
    // A day later the budget refills.
    expect(await syncNotifications(A, many, NOW + DAY + 1, fake.db)).toBe(5);
  });

  it("prunes expired rows and hides them from the list", async () => {
    await syncNotifications(A, [cand(1)], NOW, fake.db);
    const later = NOW + 15 * DAY;
    expect(await listNotifications(A, later, fake.db)).toEqual([]);
    await syncNotifications(A, [], later, fake.db);
    expect(fake.rows).toHaveLength(0);
  });

  it("keeps at most MAX_NOTIFICATIONS rows per user, dropping the oldest", async () => {
    for (let day = 0; day < 6; day += 1) {
      await syncNotifications(A, Array.from({ length: 10 }, (_, i) => cand(day * 10 + i)), NOW + day * (DAY + 1), fake.db);
    }
    const own = fake.rows.filter((r) => r.userId === A);
    expect(own).toHaveLength(MAX_NOTIFICATIONS);
    expect(own.some((r) => r.dedupKey === "k0")).toBe(false);
  });

  it("isolates accounts: one user cannot list, read, hide or restore another's cards", async () => {
    await syncNotifications(A, [cand(1)], NOW, fake.db);
    await syncNotifications(B, [cand(1)], NOW, fake.db);
    const aId = fake.rows.find((r) => r.userId === A)!.id;
    expect(await listNotifications(B, NOW, fake.db)).toEqual([expect.not.objectContaining({ id: aId })]);
    expect(await markNotificationRead(B, aId, NOW, fake.db)).toBe(false);
    expect(await dismissNotifications(B, [aId], NOW, fake.db)).toEqual([]);
    await dismissNotifications(A, [aId], NOW, fake.db);
    expect(await restoreNotifications(B, [aId], NOW, fake.db)).toBe(0);
    expect(await dismissNotifications(B, "all", NOW, fake.db)).toHaveLength(1);
    expect(fake.rows.find((r) => r.id === aId)!.dismissedAt).not.toBeNull();
  });

  it("marks a card read only once", async () => {
    await syncNotifications(A, [cand(1)], NOW, fake.db);
    const id = fake.rows[0].id;
    expect(await markNotificationRead(A, id, NOW, fake.db)).toBe(true);
    expect(await markNotificationRead(A, id, NOW, fake.db)).toBe(false);
    expect((await listNotifications(A, NOW, fake.db))[0].read).toBe(true);
  });

  it("dismiss keeps a tombstone so the same reminder is not recreated; restore undoes it", async () => {
    await syncNotifications(A, [cand(1), cand(2)], NOW, fake.db);
    const [first] = fake.rows;
    expect(await dismissNotifications(A, [first.id], NOW, fake.db)).toEqual([first.id]);
    expect(await listNotifications(A, NOW, fake.db)).toHaveLength(1);
    expect(await syncNotifications(A, [cand(1)], NOW + 1000, fake.db)).toBe(0);
    expect(await restoreNotifications(A, [first.id], NOW, fake.db)).toBe(1);
    expect(await listNotifications(A, NOW, fake.db)).toHaveLength(2);
  });

  it("clear all hides every visible card; restore skips expired ones", async () => {
    await syncNotifications(A, [cand(1), cand(2)], NOW, fake.db);
    const hidden = await dismissNotifications(A, "all", NOW, fake.db);
    expect(hidden).toHaveLength(2);
    expect(await dismissNotifications(A, "all", NOW, fake.db)).toEqual([]);
    expect(await restoreNotifications(A, hidden, NOW + 15 * DAY, fake.db)).toBe(0);
  });

  it("never returns a stored row whose route is not allowed", async () => {
    await syncNotifications(A, [cand(1)], NOW, fake.db);
    fake.rows[0].route = "//evil.test";
    expect(await listNotifications(A, NOW, fake.db)).toEqual([]);
  });

  it("propagates database failures to the caller", async () => {
    fake.raw.$transaction.mockRejectedValueOnce(new Error("db down"));
    await expect(syncNotifications(A, [cand(1)], NOW, fake.db)).rejects.toThrow("db down");
  });
});

describe("sync throttle", () => {
  beforeEach(() => resetSyncThrottle());

  it("allows a sync, then blocks until the interval has passed", () => {
    expect(shouldSync(A, NOW)).toBe(true);
    recordSync(A, NOW);
    expect(shouldSync(A, NOW + 60_000)).toBe(false);
    expect(shouldSync(B, NOW)).toBe(true);
    expect(shouldSync(A, NOW + 15 * 60_000)).toBe(true);
  });

  it("stays bounded by evicting the oldest user", () => {
    for (let i = 0; i <= 10_000; i += 1) recordSync(`u${i}`, NOW);
    expect(shouldSync("u0", NOW)).toBe(true);
    expect(shouldSync("u10000", NOW)).toBe(false);
  });
});
