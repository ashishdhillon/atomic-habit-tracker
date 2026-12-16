import { act, cleanup, fireEvent, within, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testHabit, testStoreContext, testTodo, testWeeklyReview } from "@/lib/test/fixtures";
import { todayKey } from "@/lib/helpers";
import type { Pet } from "@/lib/types";

import { PetEcosystem } from "../PetEcosystem";
import { WORLD_HEIGHT, WORLD_WIDTH, generateWorld, groundYAt } from "../..";
import { useEcosystem } from "../world/useEcosystem";

/**
 * Component tests for the Pet Ecosystem UI. These verify the user-visible
 * behaviour that ties habit completions to caring for pets: earning food,
 * feeding a living companion, adopting a new one, and laying a dead one to rest.
 */

const NOW_ISO = new Date().toISOString();

/** Build a store-shaped pet that is alive and recently simulated (so it renders). */
function makePet(overrides: Partial<Pet> = {}): Pet {
  return {
    id: "pet_1",
    name: "Pip",
    temperament: "calm",
    seed: 12345,
    totalFeeds: 2,
    satiety: 2,
    health: 100,
    bornAt: NOW_ISO,
    lastFedAt: NOW_ISO,
    lastSimAt: NOW_ISO,
    isAlive: true,
    diedAt: null,
    ...overrides,
  };
}

/** A habit completed today, which funds one unit of the shared food pool. */
function completedHabit(id: string) {
  return testHabit({ id, history: { [todayKey()]: true } });
}

function renderEcosystem(store: ReturnType<typeof testStoreContext>) {
  return render(
    <StoreContextProvider value={store}>
      <PetEcosystem />
    </StoreContextProvider>,
  );
}

describe("PetEcosystem", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows available food earned from completed habits", () => {
    // Given two habits completed today (each worth 3 food) and no feeds spent yet
    const store = testStoreContext({
      habits: [completedHabit("h1"), completedHabit("h2")],
      pets: [makePet()],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then the shared food pool shows 6 units available (2 habits x 3 feeds)
    expect(screen.getByText("6")).toBeTruthy();
    expect(screen.getByText(/food available today/i)).toBeTruthy();
  });

  it("earns food from journalling even without completing a habit", () => {
    // Given no completed habits but two Journal entries written today
    const store = testStoreContext({
      habits: [],
      journal: [
        { id: "j1", date: todayKey(), title: "Reflection", body: "", mood: "good", tags: [] },
        { id: "j2", date: todayKey(), title: "Evening", body: "", mood: "good", tags: [] },
      ],
      pets: [makePet({ satiety: 0 })],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then journalling alone funds two units of food and feeding is enabled
    expect(screen.getByText("2")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Feed" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("earns capped food from todos done today and drops it when one is reopened", () => {
    // Given two todos done today, one done yesterday, and one reopened (completedOn cleared)
    const store = testStoreContext({
      habits: [],
      todos: [
        testTodo({ id: "t1", status: "done", completedOn: todayKey() }),
        testTodo({ id: "t2", status: "done", completedOn: todayKey() }),
        testTodo({ id: "t3", status: "done", completedOn: "2000-01-01" }),
        testTodo({ id: "t4", status: "todo", completedOn: null }),
      ],
      pets: [makePet({ satiety: 0 })],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then only today's two completed todos fund food (one unit each)
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("earns weekly-review food only on the day the review was first saved, like the server", () => {
    // Given three reviews edited just now: two first saved today, one first saved long ago
    const now = new Date().toISOString();
    const store = testStoreContext({
      habits: [],
      weeklyReviews: [
        testWeeklyReview({ weekStartKey: "2030-01-14", createdAt: `${todayKey()}T12:00:00.000Z`, updatedAt: now }),
        testWeeklyReview({ weekStartKey: "2030-01-07", createdAt: `${todayKey()}T00:30:00.000Z`, updatedAt: now }),
        testWeeklyReview({ weekStartKey: "2029-12-31", createdAt: "2000-01-01T12:00:00.000Z", updatedAt: now }),
      ],
      pets: [makePet({ satiety: 0 })],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then only the reviews first saved today earn food; editing never earns it again
    expect(screen.getByText("2")).toBeTruthy();
  });
  it("shows the pet's age and lifetime feeds", () => {
    // Given a freshly-hatched pet that has been fed twice
    const store = testStoreContext({
      habits: [],
      pets: [makePet({ totalFeeds: 2 })],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then its age and feed count are visible on the card
    expect(screen.getByText(/just hatched/i)).toBeTruthy();
    expect(screen.getByText(/2 feeds fed/i)).toBeTruthy();
  });

  it("releases a living pet when confirmed", () => {
    // Given a living pet and a user who confirms the release prompt
    const deletePet = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const store = testStoreContext({
      habits: [],
      pets: [makePet()],
      petFeedsUsedToday: 0,
      deletePet,
    });

    // When the user presses Release
    renderEcosystem(store);
    fireEvent.click(screen.getByRole("button", { name: /release/i }));

    // Then the store is asked to release that pet
    expect(deletePet).toHaveBeenCalledWith("pet_1");
  });

  it("feeds a living pet using the chosen amount", () => {
    // Given a hungry pet and three units of food
    const feedPet = vi.fn();
    const store = testStoreContext({
      habits: [completedHabit("h1"), completedHabit("h2"), completedHabit("h3")],
      pets: [makePet({ satiety: 0 })],
      petFeedsUsedToday: 0,
      feedPet,
    });

    // When the user presses Feed
    renderEcosystem(store);
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));

    // Then the store is asked to feed that pet by the displayed amount
    expect(feedPet).toHaveBeenCalledWith("pet_1", 1);
  });

  it("disables feeding when there is no food", () => {
    // Given a pet but no completed habits today
    const store = testStoreContext({
      habits: [testHabit({ id: "h1", history: {} })],
      pets: [makePet({ satiety: 0 })],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then the Feed button is disabled and the user is told to complete a habit
    expect((screen.getByRole("button", { name: "Feed" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/complete a habit to earn food/i)).toBeTruthy();
  });

  it("adopts a companion from the adopt panel", async () => {
    // Given an empty ecosystem
    const adoptPet = vi.fn();
    const store = testStoreContext({ habits: [], pets: [], petFeedsUsedToday: 0, adoptPet });

    // When the user opens the adopt flow, names a pet and adopts it
    renderEcosystem(store);
    fireEvent.click(screen.getByRole("button", { name: "Adopt a companion" }));
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Sunny" } });
    fireEvent.click(screen.getByRole("button", { name: /Adopt Sunny/i }));

    // Then the store adopts with the chosen name and default temperament
    expect(adoptPet).toHaveBeenCalledWith({ name: "Sunny", temperament: "calm" });
  });

  it("offers to lay a dead pet to rest in the graveyard", () => {
    // Given a pet that has died
    const buryPet = vi.fn();
    const store = testStoreContext({
      habits: [],
      pets: [makePet({ isAlive: false, health: 0, satiety: 0, diedAt: NOW_ISO })],
      petFeedsUsedToday: 0,
      buryPet,
    });

    // When the user lays it to rest
    renderEcosystem(store);
    fireEvent.click(screen.getByRole("button", { name: /lay to rest/i }));

    // Then the store buries that pet
    expect(buryPet).toHaveBeenCalledWith("pet_1");
  });

  it("hides the adopt panel once the ecosystem is full", () => {
    // Given three alive pets (the cap)
    const store = testStoreContext({
      habits: [],
      pets: [
        makePet({ id: "p1" }),
        makePet({ id: "p2" }),
        makePet({ id: "p3" }),
      ],
      petFeedsUsedToday: 0,
    });

    // When the ecosystem renders
    renderEcosystem(store);

    // Then there is no way to start another adoption
    expect(screen.queryByText(/Adopt a companion/i)).toBeNull();
  });

  it("invites a first adoption when no companion is alive, and opens the adopt flow", async () => {
    // Given an ecosystem with no living pets
    const store = testStoreContext({ habits: [], pets: [], petFeedsUsedToday: 0 });
    renderEcosystem(store);
    expect(screen.getByRole("heading", { name: "Adopt your first companion" })).toBeTruthy();

    // When the user takes the call to action
    fireEvent.click(screen.getByRole("button", { name: "Adopt a companion" }));

    // Then the focused adopt flow replaces the empty state and takes focus
    const heading = await screen.findByRole("heading", { name: "Adopt a companion" });
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByRole("heading", { name: "Adopt your first companion" })).toBeNull();

    // When they close it, the invitation returns
    fireEvent.click(screen.getByRole("button", { name: "Close adopt panel" }));
    expect(screen.getByRole("heading", { name: "Adopt your first companion" })).toBeTruthy();
  });

  it("closes the adopt flow once the new companion arrives", async () => {
    // Given one living pet and the adopt flow open from the page header
    const store = testStoreContext({ habits: [], pets: [makePet()], petFeedsUsedToday: 0 });
    const { rerender } = renderEcosystem(store);
    fireEvent.click(screen.getByRole("button", { name: "Adopt a companion" }));
    expect(await screen.findByRole("heading", { name: "Adopt a companion" })).toBeTruthy();

    // When the adoption lands in the store
    rerender(
      <StoreContextProvider value={{ ...store, pets: [makePet(), makePet({ id: "pet_2", name: "Sunny" })] }}>
        <PetEcosystem />
      </StoreContextProvider>,
    );

    // Then the flow closes and the new companion's card is shown
    expect(screen.queryByRole("heading", { name: "Adopt a companion" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Sunny" })).toBeTruthy();
  });

  it("explains how food is earned", () => {
    // Given the ecosystem
    renderEcosystem(testStoreContext({ habits: [], pets: [makePet()], petFeedsUsedToday: 0 }));

    // When the user opens the explanation
    fireEvent.click(screen.getByText("How to earn food"));

    // Then each source and its reward is listed
    expect(screen.getByText("Complete a habit")).toBeTruthy();
    expect(screen.getByText("+3 food")).toBeTruthy();
    expect(screen.getByText("Save a weekly review")).toBeTruthy();
    // And finishing a todo is listed with its daily cap
    expect(screen.getByText("Finish a todo (up to 3 food a day)")).toBeTruthy();
  });

  it("reports each vital as an accessible meter", () => {
    // Given a pet at full health
    renderEcosystem(testStoreContext({ habits: [], pets: [makePet()], petFeedsUsedToday: 0 }));

    // Then health is exposed as a 0-100 meter
    const health = screen.getByRole("meter", { name: "Health" });
    expect(health.getAttribute("aria-valuenow")).toBe("100");
  });
});

describe("PetEcosystem world", () => {
  afterEach(cleanup);

  it("pauses and resumes the simulation with the reduced-motion preference", () => {
    vi.useFakeTimers();
    try {
      const world = generateWorld(1, "meadow");
      const { result, rerender, unmount } = renderHook(
        ({ reduceMotion }) => useEcosystem(world, [], reduceMotion),
        { initialProps: { reduceMotion: true } },
      );
      act(() => vi.advanceTimersByTime(1000));
      expect(result.current.time).toBe(0);
      rerender({ reduceMotion: false });
      act(() => vi.advanceTimersByTime(1000));
      expect(result.current.time).toBe(1);
      rerender({ reduceMotion: true });
      act(() => vi.advanceTimersByTime(1000));
      expect(result.current.time).toBe(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows living pets roaming a world and flies to a chosen theme", async () => {
    // Given one living pet
    const store = testStoreContext({ pets: [makePet()] });
    render(
      <StoreContextProvider value={store}>
        <PetEcosystem />
      </StoreContextProvider>,
    );

    // Then the pet appears in the default meadow world
    expect(await screen.findByRole("heading", { name: "Meadow World" })).toBeTruthy();
    expect(screen.getAllByTestId("world-pet")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Meadow World landscape" }).parentElement?.hasAttribute("data-motion-fallback")).toBe(true);

    // When the user flies to the Metal world, the scene switches
    fireEvent.click(screen.getByRole("button", { name: "Metal" }));
    expect(screen.getByRole("heading", { name: "Metal World" })).toBeTruthy();

    // And "Fly" goes somewhere other than the current world
    fireEvent.click(screen.getByRole("button", { name: /^fly$/i }));
    expect(screen.queryByRole("heading", { name: "Metal World" })).toBeNull();
  });

  it("keeps flights scenery-only until a supply flight is earned", async () => {
    // Given no habit done today and full supplies
    const flyWorld = vi.fn(async () => {});
    renderEcosystem(testStoreContext({ pets: [makePet()], habits: [], flyWorld }));
    expect((await screen.findByTestId("flight-hint")).textContent).toMatch(/scenery only/);

    // When the user flies, the scenery changes but no supplies are requested
    fireEvent.click(screen.getByRole("button", { name: /^fly$/i }));
    expect(flyWorld).not.toHaveBeenCalled();
  });

  it("asks for a supply flight once a habit is done today, and offers care actions", async () => {
    // Given a habit completed today
    const flyWorld = vi.fn(async () => {});
    const carePet = vi.fn(async () => {});
    const care = { thirst: 40, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 };
    renderEcosystem(
      testStoreContext({ pets: [makePet({ care, careSimAt: new Date().toISOString() })], habits: [completedHabit("h1")], flyWorld, carePet }),
    );
    expect((await screen.findByTestId("flight-hint")).textContent).toMatch(/Supply flight ready/);

    // When the user flies, the server is asked for fresh supplies
    fireEvent.click(screen.getByRole("button", { name: /^fly$/i }));
    expect(flyWorld).toHaveBeenCalledTimes(1);

    // And a care action reaches the store
    fireEvent.click(screen.getByRole("button", { name: /^Drink Pip, 3 left today$/ }));
    expect(carePet).toHaveBeenCalledWith("pet_1", "drink");
    expect(screen.getByText(/reset at midnight/)).toBeTruthy();
  });

  it("says the daily supply flight is used up", async () => {
    renderEcosystem(
      testStoreContext({
        pets: [makePet()],
        habits: [completedHabit("h1")],
        petCareToday: { pool: { water: 6, soap: 3, toys: 4 }, flightsUsed: 1, habitsDone: 1, usage: {} },
      }),
    );
    expect((await screen.findByTestId("flight-hint")).textContent).toMatch(/flight is used/);
  });

  it("keeps a walking pet's feet on the terrain between destinations", async () => {
    // Given one living pet in the default meadow world
    const store = testStoreContext({ pets: [makePet()] });
    renderEcosystem(store);
    const pet = await screen.findByTestId("world-pet");
    const startX = pet.style.getPropertyValue("--x");
    const world = generateWorld(1, "meadow");

    // When the simulation ticks and the pet walks mid-route
    await waitFor(() => expect(pet.style.getPropertyValue("--x")).not.toBe(startX), { timeout: 3000 });

    // Then its vertical anchor is the ground height under its current x, not a
    // straight line between waypoints that would float over or cut through hills
    const x = (parseFloat(pet.style.getPropertyValue("--x")) / 100) * WORLD_WIDTH;
    const y = (parseFloat(pet.style.getPropertyValue("--y")) / 100) * WORLD_HEIGHT;
    expect(y).toBeCloseTo(groundYAt(world, x), 3);
  });

  it("shows each pet's personality, ambition and needs alongside a living world", async () => {
    // Given one living pet
    const store = testStoreContext({ pets: [makePet()] });
    render(
      <StoreContextProvider value={store}>
        <PetEcosystem />
      </StoreContextProvider>,
    );

    // Then its Sims-style status card lists traits, an ambition and 8 need meters
    const card = await screen.findByRole("article", { name: /status$/ });
    expect(within(card).getByRole("list", { name: "Traits" }).children.length).toBe(3);
    expect(within(card).getByText(/^Ambition:/)).toBeTruthy();
    expect(card.querySelectorAll("meter")).toHaveLength(8);
    expect(within(card).getByRole("meter", { name: "fullness" })).toBeTruthy();
    expect(within(card).queryByRole("meter", { name: "hunger" })).toBeNull();
    expect(within(card).getByRole("meter", { name: "thirst" })).toBeTruthy();
    // And the world contains fruit trees for pets to eat from
    expect(screen.getAllByTestId("fruit-tree").length).toBeGreaterThanOrEqual(2);
    // And the labelled pond and bush carry a role, so their aria-label is valid (axe aria-prohibited-attr)
    const pond = screen.getByTestId("ecosystem-layer").querySelector('[aria-label="Pond"]');
    const bush = screen.getByTestId("ecosystem-layer").querySelector('[aria-label="Bush"]');
    expect(pond?.getAttribute("role")).toBe("img");
    expect(bush?.getAttribute("role")).toBe("img");
  });

  it("keeps world hunger in step with the companion's Fullness across feeds, rollbacks and ticks", () => {
    vi.useFakeTimers();
    try {
      const meters = (name: string) =>
        screen.getAllByRole("meter", { name }).map((m) => Number(m.getAttribute("value") ?? m.getAttribute("aria-valuenow")));
      // Given two pets: Pip empty, Bo full (already at max)
      const pip = makePet({ satiety: 0 });
      const bo = makePet({ id: "pet_2", name: "Bo", seed: 999, satiety: 3 });
      const view = (pets: Pet[]) => (
        <StoreContextProvider value={testStoreContext({ pets })}>
          <PetEcosystem />
        </StoreContextProvider>
      );
      const { rerender, unmount } = render(view([pip, bo]));
      act(() => vi.advanceTimersByTime(2000));
      expect(meters("fullness")).toEqual([0, 100]);
      expect(meters("Fullness")).toEqual(meters("fullness"));

      // When Pip is fed one unit (store applies the optimistic satiety) while ticks keep running
      rerender(view([{ ...pip, satiety: 1 }, bo]));
      act(() => vi.advanceTimersByTime(250));
      // Then Pip's world hunger matches its Fullness and Bo is untouched
      expect(meters("fullness")).toEqual([33, 100]);
      expect(meters("Fullness")).toEqual(meters("fullness"));
      act(() => vi.advanceTimersByTime(5000));
      expect(meters("fullness")).toEqual([33, 100]);

      // When the save is rejected and the store rolls back
      rerender(view([pip, bo]));
      expect(meters("fullness")).toEqual([0, 100]);

      // When the page reloads with the saved fed state
      unmount();
      render(view([{ ...pip, satiety: 1 }, bo]));
      expect(meters("fullness")).toEqual([33, 100]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("hunger sync edge cases", () => {
    const meters = (name: string) =>
      screen.getAllByRole("meter", { name }).map((m) => Number(m.getAttribute("value") ?? m.getAttribute("aria-valuenow")));
    const view = (pets: Pet[]) => (
      <StoreContextProvider value={testStoreContext({ pets })}>
        <PetEcosystem />
      </StoreContextProvider>
    );
    const withFakeTimers = (body: () => void) => () => {
      vi.useFakeTimers();
      try {
        body();
      } finally {
        vi.useRealTimers();
      }
    };

    it("follows several pets fed quickly in a row, ending on the last values", withFakeTimers(() => {
      const pip = makePet({ satiety: 0 });
      const bo = makePet({ id: "pet_2", name: "Bo", seed: 999, satiety: 0 });
      const { rerender } = render(view([pip, bo]));
      // When both are fed back to back with no tick in between
      rerender(view([{ ...pip, satiety: 1 }, bo]));
      rerender(view([{ ...pip, satiety: 1 }, { ...bo, satiety: 2 }]));
      rerender(view([{ ...pip, satiety: 3 }, { ...bo, satiety: 2 }]));
      act(() => vi.advanceTimersByTime(1000));
      // Then each world meter lands on its pet's latest Fullness
      expect(meters("fullness")).toEqual([100, 67]);
      expect(meters("Fullness")).toEqual(meters("fullness"));
    }));

    it("drops world hunger as Fullness decays while the page sits idle", withFakeTimers(() => {
      const pip = makePet({ satiety: 3 });
      const { rerender } = render(view([pip]));
      act(() => vi.advanceTimersByTime(10_000));
      expect(meters("fullness")).toEqual([100]);
      // When real satiety decays (the store re-simulates on its clock)
      rerender(view([{ ...pip, satiety: 1.5 }]));
      act(() => vi.advanceTimersByTime(250));
      expect(meters("fullness")).toEqual([50]);
      expect(meters("Fullness")).toEqual([50]);
    }));

    it("removes a pet that dies from the world and keeps the survivor in sync", withFakeTimers(() => {
      const pip = makePet({ satiety: 1 });
      const bo = makePet({ id: "pet_2", name: "Bo", seed: 999, satiety: 2 });
      const gone = { ...pip, satiety: 0, health: 0, isAlive: false, diedAt: NOW_ISO };
      const { rerender } = render(view([pip, bo]));
      expect(meters("fullness")).toEqual([33, 67]);
      // When Pip dies
      rerender(view([gone, bo]));
      act(() => vi.advanceTimersByTime(1000));
      // Then only Bo roams the world, still mirroring its Fullness
      expect(meters("fullness")).toEqual([67]);
      // And feeding Bo still updates the world
      rerender(view([gone, { ...bo, satiety: 3 }]));
      expect(meters("fullness")).toEqual([100]);
    }));
  });
});
