// @vitest-environment node
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/lib/generated/prisma/client";

import { lockUserHabits } from "../habits.repository";

/**
 * Runs `lockUserHabits` against a real Postgres so the advisory-lock semantics
 * (block same user, never block other users, release on commit/rollback) are
 * proven, not just modelled by the in-memory fake. Only raw `SELECT`s run, so
 * no schema or migration is needed: any throwaway database works, e.g.
 *   docker run --rm -d -e POSTGRES_PASSWORD=pg -p 55999:5432 postgres:16-alpine
 *   TEST_DATABASE_URL=postgresql://postgres:pg@localhost:55999/postgres npm exec vitest run habits-lock.pg
 * Skipped when TEST_DATABASE_URL is unset, because the default gate has no database.
 */
const url = process.env.TEST_DATABASE_URL;
const db = url ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) : null;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!db)("lockUserHabits on real Postgres", () => {
  afterAll(async () => {
    await db?.$disconnect();
  });

  /** Hold the user's lock for `holdMs`, recording when it was acquired and released. */
  function holder(userId: string, events: string[], label: string, holdMs: number, fail = false) {
    return db!.$transaction(async (tx) => {
      await lockUserHabits(tx, userId);
      events.push(`${label}:locked`);
      await sleep(holdMs);
      events.push(`${label}:done`);
      if (fail) throw new Error("rollback");
    }, { timeout: 10_000 });
  }

  it("makes a second transaction for the same user wait until the first commits", async () => {
    const events: string[] = [];
    const first = holder("pg_user_a", events, "A", 300);
    await sleep(50);
    await Promise.all([first, holder("pg_user_a", events, "B", 0)]);
    expect(events).toEqual(["A:locked", "A:done", "B:locked", "B:done"]);
  }, 15_000);

  it("never blocks a different user", async () => {
    const events: string[] = [];
    const first = holder("pg_user_a", events, "A", 300);
    await sleep(50);
    await Promise.all([first, holder("pg_user_b", events, "B", 0)]);
    expect(events).toEqual(["A:locked", "B:locked", "B:done", "A:done"]);
  }, 15_000);

  it("releases the lock when the holding transaction rolls back", async () => {
    const events: string[] = [];
    const first = holder("pg_user_a", events, "A", 200, true).catch(() => events.push("A:rolledback"));
    await sleep(50);
    await Promise.all([first, holder("pg_user_a", events, "B", 0)]);
    expect(events.indexOf("B:locked")).toBeGreaterThan(events.indexOf("A:done"));
    expect(events).toContain("A:rolledback");
  }, 15_000);
});
