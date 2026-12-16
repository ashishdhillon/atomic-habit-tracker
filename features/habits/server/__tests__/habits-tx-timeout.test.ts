import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHabit, saveFormationVerdict } from "@/features/habits/server";
import { HABIT_TX_OPTIONS, isTransientTxError } from "@/features/habits/server/habits.repository";

const habitInput = {
  name: "Read", emoji: "*", cue: "", craving: "", response: "Read", reward: "", loopCue: "", loopCraving: "",
  loopResponse: "", loopReward: "", twoMin: "", identity: "reader", environment: "", schedule: "Daily", time: "Morning",
  contract: "", contractPartners: [] as string[],
};
const verdictInput = { habitId: "habit_1", score: 3, reflection: "", formed: false, reviewedAt: "2030-01-01T00:00:00.000Z" };

function dbThatThrows(error: unknown) {
  return { $transaction: vi.fn(async () => { throw error; }) } as never;
}

const p2028 = Object.assign(new Error("Transaction API error: Unable to start a transaction in the given time."), { code: "P2028" });

describe("habit-cap transaction limits", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/atomicly";
  });

  it("passes explicit maxWait/timeout above Prisma's 2 s / 5 s defaults", async () => {
    const db = { $transaction: vi.fn(async () => ({ ok: false, reason: "cap" })) };

    await createHabit("user_1", habitInput as never, db as never);
    await saveFormationVerdict("user_1", verdictInput, db as never);

    expect(db.$transaction).toHaveBeenNthCalledWith(1, expect.any(Function), HABIT_TX_OPTIONS);
    expect(db.$transaction).toHaveBeenNthCalledWith(2, expect.any(Function), HABIT_TX_OPTIONS);
    expect(HABIT_TX_OPTIONS.maxWait).toBeGreaterThan(2_000);
    expect(HABIT_TX_OPTIONS.timeout).toBeGreaterThan(5_000);
  });

  it("maps a P2028 transaction timeout on create to a busy result", async () => {
    await expect(createHabit("user_1", habitInput as never, dbThatThrows(p2028))).resolves.toEqual({ ok: false, reason: "busy" });
  });

  it("maps a Postgres lock_not_available (55P03) on verdict save to a busy result", async () => {
    const lockTimeout = Object.assign(new Error("canceling statement due to lock timeout"), { code: "P2010", meta: { code: "55P03" } });
    await expect(saveFormationVerdict("user_1", verdictInput, dbThatThrows(lockTimeout))).resolves.toEqual({ ok: false, reason: "busy" });
  });

  it("still throws non-transient errors so they surface as real failures", async () => {
    const boom = Object.assign(new Error("unique violation"), { code: "P2002" });
    await expect(createHabit("user_1", habitInput as never, dbThatThrows(boom))).rejects.toBe(boom);
    await expect(saveFormationVerdict("user_1", verdictInput, dbThatThrows(boom))).rejects.toBe(boom);
  });

  it.each([null, undefined, "P2028", 42, {}, { code: "P2025" }])("does not treat %j as transient", (value) => {
    expect(isTransientTxError(value)).toBe(false);
  });
});
