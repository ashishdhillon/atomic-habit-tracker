import { beforeEach, describe, expect, it, vi } from "vitest";

import { carePet, flyWorld, getCareStatusByDay } from "@/features/pet/server";

/**
 * Pet care repository against a small in-memory Prisma fake. Transactions run
 * one at a time, like the real per-user advisory lock makes them, so parallel
 * taps can be tested for "only one spends the last unit".
 */

const DAY = "2030-01-01";
const NOW = Date.UTC(2030, 0, 1, 12);
const HOUR = 3_600_000;

type Row = Record<string, unknown>;

function makeDb(opts: { pet?: Row | null; habitsDone?: number } = {}) {
  const at = new Date(NOW);
  const state = {
    pet:
      opts.pet === null
        ? null
        : ({
            id: "pet_1",
            userId: "user_1",
            name: "Pip",
            temperament: "calm",
            seed: 1,
            totalFeeds: 0,
            satiety: 3,
            health: 100,
            bornAt: at,
            lastFedAt: at,
            lastSimAt: at,
            isAlive: true,
            diedAt: null,
            care: { thirst: 50, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 },
            careSimAt: at,
            ...opts.pet,
          } as Row),
    logs: [] as Row[],
    worlds: [] as Row[],
  };
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    $executeRaw: vi.fn(async () => 1),
    $transaction: vi.fn(<T,>(fn: (tx: unknown) => Promise<T>) => {
      const run = queue.then(() => fn(db));
      queue = run.catch(() => undefined);
      return run;
    }),
    pet: {
      findFirst: vi.fn(async ({ where }: { where: Row }) => (state.pet && state.pet.id === where.id && state.pet.userId === where.userId ? { ...state.pet } : null)),
      update: vi.fn(async ({ data }: { data: Row }) => (state.pet = { ...state.pet, ...data })),
    },
    petCareLog: {
      findUnique: vi.fn(async ({ where }: { where: { userId_requestId: Row } }) =>
        state.logs.find((l) => l.requestId === where.userId_requestId.requestId) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        state.logs.push(data);
        return data;
      }),
      groupBy: vi.fn(async ({ where }: { where: Row }) => {
        const counts = new Map<string, Row>();
        for (const log of state.logs.filter((l) => l.dayKey === where.dayKey)) {
          const key = `${log.petId}:${log.action}`;
          const group = counts.get(key) ?? { petId: log.petId, action: log.action, _count: { _all: 0 } };
          (group._count as { _all: number })._all += 1;
          counts.set(key, group);
        }
        return [...counts.values()];
      }),
    },
    worldDay: {
      findFirst: vi.fn(async ({ where }: { where: Row }) => {
        const rows = state.worlds.filter((w) => w.dayKey === where.dayKey).sort((a, b) => (b.slot as number) - (a.slot as number));
        return rows[0] ? { ...rows[0] } : null;
      }),
      count: vi.fn(async ({ where }: { where: { dayKey: { gt: string } } }) => state.worlds.filter((w) => (w.dayKey as string) > where.dayKey.gt).length),
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (state.worlds.some((w) => w.dayKey === data.dayKey && w.slot === data.slot)) throw new Error("unique violation");
        const row = { id: `w${state.worlds.length}`, ...data };
        state.worlds.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: { where: Row; data: Record<string, { decrement: number }> }) => {
        const row = state.worlds.find((w) => w.id === where.id)!;
        for (const [key, op] of Object.entries(data)) row[key] = (row[key] as number) - op.decrement;
        return { ...row };
      }),
    },
    habitCheckIn: { count: vi.fn(async () => opts.habitsDone ?? 0) },
  };
  return { db, state };
}

let serial = 0;
const req = () => `req_${String(++serial).padStart(6, "0")}`;

describe("carePet", () => {
  beforeEach(() => {
    process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
  });

  it("restores the need, spends one supply and one allowance, under the user lock", async () => {
    const { db, state } = makeDb();
    const result = await carePet("user_1", "pet_1", "drink", req(), DAY, NOW, db as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pet.care?.thirst).toBe(90);
    expect(result.status.pool.water).toBe(5);
    expect(result.status.usage.pet_1).toEqual({ drink: 1 });
    expect(state.logs).toHaveLength(1);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("free actions spend no supplies", async () => {
    const { db } = makeDb();
    const result = await carePet("user_1", "pet_1", "cuddle", req(), DAY, NOW, db as never);
    expect(result.ok && result.status.pool).toEqual({ water: 6, soap: 3, toys: 4 });
  });

  it("refuses once the daily allowance is used up", async () => {
    const { db } = makeDb({ pet: { care: { thirst: -300, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 } } });
    for (let i = 0; i < 3; i += 1) expect((await carePet("user_1", "pet_1", "drink", req(), DAY, NOW + i, db as never)).ok).toBe(true);
    const fourth = await carePet("user_1", "pet_1", "drink", req(), DAY, NOW + 5, db as never);
    expect(fourth).toMatchObject({ ok: false, reason: "limit" });
  });

  it("refuses a full need without spending anything", async () => {
    const { db, state } = makeDb({ pet: { care: { thirst: 99, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 } } });
    expect(await carePet("user_1", "pet_1", "drink", req(), DAY, NOW, db as never)).toMatchObject({ ok: false, reason: "full" });
    expect(state.logs).toHaveLength(0);
    expect(state.worlds).toHaveLength(0);
  });

  it("refuses when the world's supply is depleted", async () => {
    const { db, state } = makeDb();
    state.worlds.push({ id: "w0", userId: "user_1", dayKey: DAY, slot: 0, water: 0, soap: 3, toys: 4 });
    expect(await carePet("user_1", "pet_1", "drink", req(), DAY, NOW, db as never)).toMatchObject({ ok: false, reason: "depleted" });
  });

  it("lets only one of two parallel taps spend the last water", async () => {
    const { db, state } = makeDb({ pet: { care: { thirst: -300, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 } } });
    state.worlds.push({ id: "w0", userId: "user_1", dayKey: DAY, slot: 0, water: 1, soap: 3, toys: 4 });
    const results = await Promise.all([
      carePet("user_1", "pet_1", "drink", req(), DAY, NOW, db as never),
      carePet("user_1", "pet_1", "drink", req(), DAY, NOW, db as never),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: "depleted" });
    expect(state.worlds[0].water).toBe(0);
  });

  it("treats a retried request id as a no-op", async () => {
    const { db, state } = makeDb();
    const id = req();
    await carePet("user_1", "pet_1", "talk", id, DAY, NOW, db as never);
    expect(await carePet("user_1", "pet_1", "talk", id, DAY, NOW, db as never)).toMatchObject({ ok: false, reason: "duplicate" });
    expect(state.logs).toHaveLength(1);
  });

  it("refuses a dead pet and a missing pet", async () => {
    const dead = makeDb({ pet: { isAlive: false, health: 0, diedAt: new Date(NOW - HOUR) } });
    expect(await carePet("user_1", "pet_1", "rest", req(), DAY, NOW, dead.db as never)).toMatchObject({ ok: false, reason: "dead" });
    const missing = makeDb({ pet: null });
    expect(await carePet("user_1", "pet_1", "rest", req(), DAY, NOW, missing.db as never)).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("refuses to hop back to an earlier day once a later day has started (time-zone skew)", async () => {
    const { db } = makeDb();
    expect((await carePet("user_1", "pet_1", "rest", req(), "2030-01-02", NOW, db as never)).ok).toBe(true);
    expect(await carePet("user_1", "pet_1", "rest", req(), DAY, NOW, db as never)).toMatchObject({ ok: false, reason: "stale_day" });
  });

  it("persists a neglect death discovered before the action", async () => {
    const neglected = { thirst: -400, energy: -400, fun: -400, social: -400, bladder: -400, love: -400, hygiene: -400 };
    const { db, state } = makeDb({ pet: { health: 10, lastSimAt: new Date(NOW - 2 * 86_400_000), careSimAt: new Date(NOW - 2 * 86_400_000), care: neglected } });
    expect(await carePet("user_1", "pet_1", "rest", req(), DAY, NOW, db as never)).toMatchObject({ ok: false, reason: "dead" });
    expect(state.pet?.isAlive).toBe(false);
  });
});

describe("flyWorld", () => {
  beforeEach(() => {
    process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
  });

  it("is scenery only until a supply flight is earned", async () => {
    const { db, state } = makeDb();
    expect(await flyWorld("user_1", DAY, db as never)).toMatchObject({ granted: false, reason: "not_earned" });
    expect(state.worlds).toHaveLength(0);
  });

  it("adds a fresh pool once a habit is done, and never twice a day", async () => {
    const { db, state } = makeDb({ habitsDone: 1 });
    state.worlds.push({ id: "w0", userId: "user_1", dayKey: DAY, slot: 0, water: 2, soap: 0, toys: 1 });
    const first = await flyWorld("user_1", DAY, db as never);
    expect(first).toMatchObject({ granted: true, status: { pool: { water: 8, soap: 3, toys: 5 }, flightsUsed: 1 } });
    const second = await flyWorld("user_1", DAY, db as never);
    expect(second).toMatchObject({ granted: false, reason: "used", status: { pool: { water: 8, soap: 3, toys: 5 } } });
  });

  it("is earned by spending most supplies, recording the first world too", async () => {
    const { db, state } = makeDb();
    state.worlds.push({ id: "w0", userId: "user_1", dayKey: DAY, slot: 0, water: 0, soap: 0, toys: 2 });
    expect((await flyWorld("user_1", DAY, db as never)).granted).toBe(true);
    expect(state.worlds.map((w) => w.slot)).toEqual([0, 1]);
  });

  it("creates slot 0 when flying before any care today", async () => {
    const { db, state } = makeDb({ habitsDone: 2 });
    expect((await flyWorld("user_1", DAY, db as never)).granted).toBe(true);
    expect(state.worlds.map((w) => [w.slot, w.water])).toEqual([[0, 6], [1, 12]]);
  });

  it("refuses an earlier day once a later day has started", async () => {
    const { db, state } = makeDb({ habitsDone: 1 });
    state.worlds.push({ id: "w0", userId: "user_1", dayKey: "2030-01-02", slot: 0, water: 6, soap: 3, toys: 4 });
    expect(await flyWorld("user_1", DAY, db as never)).toMatchObject({ granted: false, reason: "stale_day" });
  });
});

describe("getCareStatusByDay", () => {
  it("returns a fresh status for days with no care yet", async () => {
    const { db } = makeDb();
    expect(await getCareStatusByDay("user_1", [DAY], db as never)).toEqual({
      [DAY]: { pool: { water: 6, soap: 3, toys: 4 }, flightsUsed: 0, habitsDone: 0, usage: {} },
    });
  });
});
