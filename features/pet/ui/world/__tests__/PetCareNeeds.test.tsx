import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildPetView, emptyCareDay, type CareValues } from "@/features/pet";

import { PetCareNeeds } from "../PetCareNeeds";

const NOW = Date.UTC(2030, 0, 1, 12);

function view(care: Partial<CareValues> | null, alive = true) {
  const values = { thirst: 50, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50, ...care };
  return buildPetView(
    {
      id: "pet_1",
      name: "Pip",
      genome: { seed: 1, temperament: "calm" },
      totalFeeds: 0,
      vitals: { satiety: 3, health: alive ? 100 : 0, lastSimAt: NOW, lastFedAt: NOW, bornAt: NOW, isAlive: alive, diedAt: alive ? null : NOW },
      care: care === null ? undefined : { values, simAt: NOW },
    },
    { now: NOW, hour: 12 },
  );
}

describe("PetCareNeeds", () => {
  afterEach(cleanup);

  it("shows every need with guidance and an action with today's allowance", () => {
    const onCare = vi.fn();
    render(<PetCareNeeds pet={view({})} fullness={80} status={emptyCareDay()} onCare={onCare} />);

    expect(screen.getByRole("meter", { name: "fullness" })).toBeTruthy();
    expect(screen.getByRole("meter", { name: "thirst" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "How do I help thirst?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Drink Pip, 3 left today$/ }));
    expect(onCare).toHaveBeenCalledWith("pet_1", "drink");
    expect(screen.getByRole("button", { name: /^Talk Pip, 5 left today$/ })).toBeTruthy();
  });

  it("disables actions that are used up, not needed or out of supplies", () => {
    const status = { ...emptyCareDay(), pool: { water: 6, soap: 0, toys: 4 }, usage: { pet_1: { rest: 3 } } };
    render(<PetCareNeeds pet={view({ love: 99 })} fullness={80} status={status} onCare={vi.fn()} />);

    expect((screen.getByRole("button", { name: /^Rest Pip, 0 left today \(Done for today\)/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Cuddle .*\(Not needed\)/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Clean .*\(No soap left\)/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Drink Pip, 3 left today$/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("warns about neglect and that death is permanent", () => {
    render(<PetCareNeeds pet={view({ thirst: -50 })} fullness={80} status={emptyCareDay()} onCare={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toMatch(/neglected \(thirst\).*dies for good/);
  });

  it("disables every action for a pet that passed away", () => {
    render(<PetCareNeeds pet={view({}, false)} fullness={0} status={emptyCareDay()} onCare={vi.fn()} />);
    for (const button of screen.getAllByRole("button", { name: /left today/ })) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has no actions to take before care data exists", () => {
    render(<PetCareNeeds pet={view(null)} fullness={80} status={emptyCareDay()} onCare={vi.fn()} />);
    expect((screen.getByRole("button", { name: /^Drink .*\(Unavailable\)/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
