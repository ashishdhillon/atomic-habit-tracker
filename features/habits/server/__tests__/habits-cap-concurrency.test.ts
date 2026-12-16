import { beforeEach, describe, expect, it } from "vitest";

import { MAX_ACTIVE_HABITS } from "@/features/habits";
import { archiveHabit, createHabit, saveFormationVerdict } from "@/features/habits/server";

/**
 * A tiny in-memory stand-in for Prisma that models what matters for the cap:
 * per-user rows, archive/induction state, interactive transactions and a
 * per-key advisory lock. Every await yields, so two "simultaneous" requests
 * really interleave unless the repository serialises them.
 */
type Row = { id: string; userId: string; archivedAt: Date | null };
type Verdict = { habitId: string; userId: string; decision: string; score: number; reflection: string; reviewedAt: Date };

function fakeDb() {
  const habits: Row[] = [];
  const verdicts: Verdict[] = [];
  const locks = new Map<string, Promise<void>>();
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  let seq = 0;

  const matches = (row: Row, where: Record<string, unknown>) => {
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.userId !== undefined && row.userId !== where.userId) return false;
    if ("archivedAt" in where && where.archivedAt === null && row.archivedAt !== null) return false;
    if (where.verdicts) {
      if (verdicts.some((v) => v.habitId === row.id && v.decision === "formed")) return false;
    }
    return true;
  };

  const record = (row: Row) => ({
    ...row, name: "H", emoji: "*", cue: "", craving: "", response: "", reward: "", loopCue: "", loopCraving: "",
    loopResponse: "", loopReward: "", twoMin: "", identity: "", environment: "", schedule: "Daily", time: "Morning",
    createdAt: new Date("2030-01-01T00:00:00.000Z"), checkIns: [], notes: [], contract: null,
  });

  const client = {
    habit: {
      count: async ({ where }: { where: Record<string, unknown> }) => { await tick(); return habits.filter((h) => matches(h, where)).length; },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => { await tick(); const h = habits.find((r) => matches(r, where)); return h ? record(h) : null; },
      create: async ({ data }: { data: { userId: string } }) => { await tick(); const row = { id: `habit_${++seq}`, userId: data.userId, archivedAt: null }; habits.push(row); return record(row); },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => { await tick(); const h = habits.find((r) => r.id === where.id)!; Object.assign(h, data); return record(h); },
    },
    formationVerdict: {
      findUnique: async ({ where }: { where: { habitId: string } }) => { await tick(); return verdicts.find((v) => v.habitId === where.habitId) ?? null; },
      upsert: async ({ where, create, update }: { where: { habitId: string }; create: Verdict; update: Partial<Verdict> }) => {
        await tick();
        const existing = verdicts.find((v) => v.habitId === where.habitId);
        if (existing) { Object.assign(existing, update); return existing; }
        verdicts.push(create); return create;
      },
    },
    $transaction: async <T,>(fn: (tx: unknown) => Promise<T>) => {
      const held: (() => void)[] = [];
      const tx = {
        ...client,
        // pg_advisory_xact_lock: wait for the key, hold it until the transaction ends.
        $executeRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
          const key = values.join("|");
          while (locks.has(key)) await locks.get(key);
          let release!: () => void;
          locks.set(key, new Promise<void>((resolve) => { release = () => { locks.delete(key); resolve(); }; }));
          held.push(release);
          return 1;
        },
      };
      try { return await fn(tx); } finally { held.forEach((release) => release()); }
    },
  };

  return { db: client, habits, verdicts };
}

const input = {
  name: "Read", emoji: "*", cue: "", craving: "", response: "Read", reward: "", loopCue: "", loopCraving: "",
  loopResponse: "", loopReward: "", twoMin: "", identity: "reader", environment: "", schedule: "Daily", time: "Morning",
  contract: "", contractPartners: [] as string[],
};

const activeOf = (habits: Row[], verdicts: Verdict[], userId: string) =>
  habits.filter((h) => h.userId === userId && !h.archivedAt && !verdicts.some((v) => v.habitId === h.id && v.decision === "formed")).length;

describe("active-habit cap under concurrency and slot release", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/atomicly";
  });

  it("lets only one of several simultaneous creates take the last slot", async () => {
    const { db, habits, verdicts } = fakeDb();
    for (let i = 0; i < MAX_ACTIVE_HABITS - 1; i++) await createHabit("user_1", input, db as never);

    const results = await Promise.all([1, 2, 3, 4].map(() => createHabit("user_1", input, db as never)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: "cap" }, { ok: false, reason: "cap" }, { ok: false, reason: "cap" }]);
    expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
  });

  it("never lets simultaneous creates from an empty account exceed the cap", async () => {
    const { db, habits, verdicts } = fakeDb();
    const results = await Promise.all(Array.from({ length: 6 }, () => createHabit("user_1", input, db as never)));
    expect(results.filter((r) => r.ok)).toHaveLength(MAX_ACTIVE_HABITS);
    expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
  });

  it("does not let one user's habits block another user", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < MAX_ACTIVE_HABITS; i++) await createHabit("user_1", input, db as never);
    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });
    await expect(createHabit("user_2", input, db as never)).resolves.toMatchObject({ ok: true });
  });

  it("archiving frees exactly one slot, and repeating the archive frees nothing more", async () => {
    const { db } = fakeDb();
    const created = [];
    for (let i = 0; i < MAX_ACTIVE_HABITS; i++) created.push(await createHabit("user_1", input, db as never));
    const first = created[0];
    if (!first.ok) throw new Error("setup failed");

    await expect(archiveHabit("user_1", first.habit.id, db as never)).resolves.not.toBeNull();
    await expect(archiveHabit("user_1", first.habit.id, db as never)).resolves.toBeNull();

    await expect(createHabit("user_1", input, db as never)).resolves.toMatchObject({ ok: true });
    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });
  });

  it("induction frees exactly one slot; a keep-practicing verdict frees none", async () => {
    const { db } = fakeDb();
    const ids: string[] = [];
    for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
      const r = await createHabit("user_1", input, db as never);
      if (r.ok) ids.push(r.habit.id);
    }
    const verdict = (habitId: string, formed: boolean) => ({ habitId, score: 4, reflection: "", formed, reviewedAt: new Date().toISOString() });

    await saveFormationVerdict("user_1", verdict(ids[0], false), db as never);
    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });

    await saveFormationVerdict("user_1", verdict(ids[1], true), db as never);
    await saveFormationVerdict("user_1", verdict(ids[1], true), db as never);
    await expect(createHabit("user_1", input, db as never)).resolves.toMatchObject({ ok: true });
    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });
  });

  it("refuses to reactivate an inducted habit when the user is at the cap", async () => {
    const { db, habits, verdicts } = fakeDb();
    const first = await createHabit("user_1", input, db as never);
    if (!first.ok) throw new Error("setup failed");
    const verdict = (formed: boolean) => ({ habitId: first.habit.id, score: 4, reflection: "", formed, reviewedAt: new Date().toISOString() });
    await saveFormationVerdict("user_1", verdict(true), db as never);
    for (let i = 0; i < MAX_ACTIVE_HABITS; i++) await createHabit("user_1", input, db as never);

    await expect(saveFormationVerdict("user_1", verdict(false), db as never)).resolves.toEqual({ ok: false, reason: "cap" });
    expect(verdicts[0].decision).toBe("formed");
    expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
  });

  it("allows reactivating an inducted habit when a slot is free", async () => {
    const { db, habits, verdicts } = fakeDb();
    const first = await createHabit("user_1", input, db as never);
    if (!first.ok) throw new Error("setup failed");
    const verdict = (formed: boolean) => ({ habitId: first.habit.id, score: 4, reflection: "", formed, reviewedAt: new Date().toISOString() });
    await saveFormationVerdict("user_1", verdict(true), db as never);

    await expect(saveFormationVerdict("user_1", verdict(false), db as never)).resolves.toMatchObject({ formed: false });
    expect(activeOf(habits, verdicts, "user_1")).toBe(1);
  });

  it("leaves a legacy over-cap account intact: no deletes, creates refused until below the cap", async () => {
    const { db, habits, verdicts } = fakeDb();
    for (let i = 0; i < MAX_ACTIVE_HABITS + 2; i++) habits.push({ id: `legacy_${i}`, userId: "user_1", archivedAt: null });

    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });
    expect(habits).toHaveLength(MAX_ACTIVE_HABITS + 2);
    expect(habits.every((h) => h.archivedAt === null)).toBe(true);

    await archiveHabit("user_1", "legacy_0", db as never);
    await expect(createHabit("user_1", input, db as never)).resolves.toEqual({ ok: false, reason: "cap" });
    expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS + 1);
  });

  describe("archive and restore at the cap", () => {
    const verdict = (habitId: string, formed: boolean) => ({ habitId, score: 4, reflection: "", formed, reviewedAt: new Date().toISOString() });

    it("refuses restoring an inducted habit after an archive's freed slot was refilled", async () => {
      const { db, habits, verdicts } = fakeDb();
      const inducted = await createHabit("user_1", input, db as never);
      if (!inducted.ok) throw new Error("setup failed");
      await saveFormationVerdict("user_1", verdict(inducted.habit.id, true), db as never);
      const ids: string[] = [];
      for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
        const r = await createHabit("user_1", input, db as never);
        if (r.ok) ids.push(r.habit.id);
      }

      // Archive frees one slot, a new create takes it back.
      await archiveHabit("user_1", ids[0], db as never);
      await expect(createHabit("user_1", input, db as never)).resolves.toMatchObject({ ok: true });

      await expect(saveFormationVerdict("user_1", verdict(inducted.habit.id, false), db as never)).resolves.toEqual({ ok: false, reason: "cap" });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
    });

    it("allows restoring an inducted habit once an archive frees a slot", async () => {
      const { db, habits, verdicts } = fakeDb();
      const inducted = await createHabit("user_1", input, db as never);
      if (!inducted.ok) throw new Error("setup failed");
      await saveFormationVerdict("user_1", verdict(inducted.habit.id, true), db as never);
      const ids: string[] = [];
      for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
        const r = await createHabit("user_1", input, db as never);
        if (r.ok) ids.push(r.habit.id);
      }

      await archiveHabit("user_1", ids[0], db as never);
      await expect(saveFormationVerdict("user_1", verdict(inducted.habit.id, false), db as never)).resolves.toMatchObject({ formed: false });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
    });

    it("lets an archived inducted habit be re-reviewed at the cap, since it stays inactive", async () => {
      const { db, habits, verdicts } = fakeDb();
      const inducted = await createHabit("user_1", input, db as never);
      if (!inducted.ok) throw new Error("setup failed");
      await saveFormationVerdict("user_1", verdict(inducted.habit.id, true), db as never);
      await archiveHabit("user_1", inducted.habit.id, db as never);
      for (let i = 0; i < MAX_ACTIVE_HABITS; i++) await createHabit("user_1", input, db as never);

      await expect(saveFormationVerdict("user_1", verdict(inducted.habit.id, false), db as never)).resolves.toMatchObject({ formed: false });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
    });
  });

  describe("induction racing a create", () => {
    const verdict = (habitId: string, formed: boolean) => ({ habitId, score: 4, reflection: "", formed, reviewedAt: new Date().toISOString() });

    it("at the cap: inducting first lets the concurrent create through, and the cap still holds", async () => {
      const { db, habits, verdicts } = fakeDb();
      const ids: string[] = [];
      for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
        const r = await createHabit("user_1", input, db as never);
        if (r.ok) ids.push(r.habit.id);
      }

      const [, created] = await Promise.all([
        saveFormationVerdict("user_1", verdict(ids[0], true), db as never),
        createHabit("user_1", input, db as never),
      ]);

      // The verdict took the lock first, so the create saw the freed slot.
      expect(created).toMatchObject({ ok: true });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
    });

    it("at the cap: a create that wins the lock is refused, and the induction still frees a slot afterwards", async () => {
      const { db, habits, verdicts } = fakeDb();
      const ids: string[] = [];
      for (let i = 0; i < MAX_ACTIVE_HABITS; i++) {
        const r = await createHabit("user_1", input, db as never);
        if (r.ok) ids.push(r.habit.id);
      }

      const [created] = await Promise.all([
        createHabit("user_1", input, db as never),
        saveFormationVerdict("user_1", verdict(ids[0], true), db as never),
      ]);

      expect(created).toEqual({ ok: false, reason: "cap" });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS - 1);
      await expect(createHabit("user_1", input, db as never)).resolves.toMatchObject({ ok: true });
    });

    it("one free slot: a restore and a create racing for it cannot both win", async () => {
      const { db, habits, verdicts } = fakeDb();
      const inducted = await createHabit("user_1", input, db as never);
      if (!inducted.ok) throw new Error("setup failed");
      await saveFormationVerdict("user_1", verdict(inducted.habit.id, true), db as never);
      for (let i = 0; i < MAX_ACTIVE_HABITS - 1; i++) await createHabit("user_1", input, db as never);

      const [restored, created] = await Promise.all([
        saveFormationVerdict("user_1", verdict(inducted.habit.id, false), db as never),
        createHabit("user_1", input, db as never),
      ]);

      expect(restored).toMatchObject({ formed: false });
      expect(created).toEqual({ ok: false, reason: "cap" });
      expect(activeOf(habits, verdicts, "user_1")).toBe(MAX_ACTIVE_HABITS);
    });
  });
});
