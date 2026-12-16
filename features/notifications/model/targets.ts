/**
 * Where a card leads, and whether that destination still makes sense. Used by
 * the inbox before navigating so a deleted habit or an already-fed pet never
 * lands the user on a broken page or repeats a finished action.
 */

import { isDone } from "@/features/habits";
import type { FormationVerdict, Habit, JournalEntry, Pet, Todo } from "@/lib/types";

import type { NotificationView } from "./kinds";
import { fedOn, petNeedsCare } from "./rules";

export type TargetStatus = "ok" | "missing" | "done";

export interface TargetState {
  habits: Pick<Habit, "id" | "history">[];
  pets: Pick<Pet, "id" | "satiety" | "health" | "isAlive" | "lastFedAt">[];
  todos: Pick<Todo, "status" | "dueDate">[];
  journal: Pick<JournalEntry, "date">[];
  verdicts: Pick<FormationVerdict, "habitId" | "formed">[];
  today: string;
}

type Target = Pick<NotificationView, "kind" | "entityId">;

export function resolveTarget(target: Target, state: TargetState): TargetStatus {
  const { kind, entityId } = target;
  switch (kind) {
    case "pet_care":
    case "pet_play": {
      const pet = state.pets.find((p) => p.id === entityId);
      if (!pet || !pet.isAlive) return "missing";
      if (kind === "pet_care") return petNeedsCare(pet) ? "ok" : "done";
      return fedOn(pet, state.today) ? "done" : "ok";
    }
    case "habit_due":
    case "habit_missed": {
      const habit = state.habits.find((h) => h.id === entityId);
      if (!habit) return "missing";
      return kind === "habit_due" && isDone(habit.history[state.today]) ? "done" : "ok";
    }
    case "todo_count":
      return state.todos.some((t) => t.status !== "done" && t.dueDate !== null && t.dueDate <= state.today) ? "ok" : "done";
    case "achievement":
      return state.verdicts.some((v) => v.habitId === entityId && v.formed) ? "ok" : "missing";
    case "journal":
      return state.journal.some((e) => e.date === state.today) ? "done" : "ok";
  }
}

/** The page plus the action to focus there. */
export function targetHref(target: Pick<NotificationView, "route" | "action" | "entityId">): string {
  const params = new URLSearchParams({ action: target.action });
  if (target.entityId) params.set("ref", target.entityId);
  return `${target.route}?${params.toString()}`;
}
