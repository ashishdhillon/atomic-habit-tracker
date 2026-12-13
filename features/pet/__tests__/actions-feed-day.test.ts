import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Food from todos is booked on the browser's day, so feeding must be checked
 * against the same day; otherwise food the pet page shows can be refused.
 */

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  feedPet: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/pet/server", () => ({
  adoptPet: vi.fn(),
  buryPet: vi.fn(),
  deletePet: vi.fn(),
  feedPet: mocks.feedPet,
}));

const PET_ID = "cmpet00000000000000000001";

describe("feedPetAction day", () => {
  beforeEach(() => {
    mocks.requireUserId.mockResolvedValue("user_1");
    mocks.feedPet.mockResolvedValue({ ok: true });
    // The server clock reads 2030-01-09 23:30 UTC.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-09T23:30:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("books the feed on the browser's day when it is within a day of the server's", async () => {
    // Given: a browser already on 10 January
    const { feedPetAction } = await import("@/features/pet/actions");

    // When: the pet is fed
    await feedPetAction(PET_ID, 1, "2030-01-10");

    // Then: the feed is checked against the browser's day
    expect(mocks.feedPet).toHaveBeenCalledWith("user_1", PET_ID, 1, "2030-01-10", expect.any(Number));
  });

  it.each([
    ["too far away", "2030-01-12"],
    ["not a real date", "2030-02-30"],
    ["missing", undefined],
  ])("falls back to the server's day when the browser's day is %s", async (_label, clientDay) => {
    // Given: an unbelievable or missing browser day
    const { feedPetAction } = await import("@/features/pet/actions");
    const { todayKey } = await import("@/lib/helpers");

    // When: the pet is fed
    await feedPetAction(PET_ID, 1, clientDay);

    // Then: the server's own day is used
    expect(mocks.feedPet).toHaveBeenCalledWith("user_1", PET_ID, 1, todayKey(), expect.any(Number));
  });
});