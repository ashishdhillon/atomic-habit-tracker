/**
 * Reminder rules: turn what the user already has (habits, pets, todos,
 * journal, verdicts) into candidate cards. Each candidate has a dedup key that
 * embeds its day where it is a daily reminder, so recomputing on every load
 * produces the same keys and never a second card.
 */

import { isDone, isDueOn } from "@/features/habits";
import type { FormationVerdict, Habit, JournalEntry, Pet, Todo } from "@/lib/types";

import { clip, type NotificationCandidate } from "./kinds";

export interface RuleInput {
  habits: Pick<Habit, "id" | "name" | "schedule" | "createdAt" | "history">[];
  pets: Pick<Pet, "id" | "name" | "satiety" | "health" | "isAlive" | "lastFedAt">[];
  todos: Pick<Todo, "status" | "dueDate">[];
  journal: Pick<JournalEntry, "date">[];
  verdicts: Pick<FormationVerdict, "habitId" | "formed" | "reviewedAt">[];
  /** The user's local day (YYYY-MM-DD), yesterday, and local hour 0–23. */
  today: string;
  yesterday: string;
  hour: number;
  /** Epoch ms, for the achievement look-back window. */
  now: number;
}

export const HABIT_DUE_HOUR = 12;
export const PET_PLAY_HOUR = 17;
export const JOURNAL_HOUR = 19;
export const PET_LOW_HEALTH = 40;
const ACHIEVEMENT_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

const card = (c: NotificationCandidate): NotificationCandidate => ({ ...c, title: clip(c.title, 80), body: clip(c.body, 200) });

export function petNeedsCare(pet: Pick<Pet, "satiety" | "health" | "isAlive">): boolean {
  return pet.isAlive && (pet.satiety <= 0 || pet.health < PET_LOW_HEALTH);
}

export function fedOn(pet: Pick<Pet, "lastFedAt">, day: string): boolean {
  return pet.lastFedAt.slice(0, 10) === day;
}

export function buildCandidates(input: RuleInput): NotificationCandidate[] {
  const { today, yesterday, hour } = input;
  const out: NotificationCandidate[] = [];

  for (const pet of input.pets) {
    if (!pet.isAlive) continue;
    if (petNeedsCare(pet)) {
      out.push(card({ kind: "pet_care", dedupKey: `pet_care:${pet.id}:${today}`, title: `${pet.name} is hungry`, body: "Feed them with today's food before their health drops.", route: "/pet", action: "feed", entityId: pet.id }));
    } else if (hour >= PET_PLAY_HOUR && !fedOn(pet, today)) {
      out.push(card({ kind: "pet_play", dedupKey: `pet_play:${pet.id}:${today}`, title: `${pet.name} misses you`, body: "Drop by and spend a minute with your companion.", route: "/pet", action: "visit", entityId: pet.id }));
    }
  }

  for (const habit of input.habits) {
    if (hour >= HABIT_DUE_HOUR && isDueOn(habit, today) && !isDone(habit.history[today])) {
      out.push(card({ kind: "habit_due", dedupKey: `habit_due:${habit.id}:${today}`, title: `${habit.name} is due today`, body: "Two minutes counts. Mark it done when you show up.", route: `/habits/${habit.id}`, action: "check-in", entityId: habit.id }));
    }
    if (isDueOn(habit, yesterday) && !isDone(habit.history[yesterday])) {
      out.push(card({ kind: "habit_missed", dedupKey: `habit_missed:${habit.id}:${yesterday}`, title: `Missed ${habit.name} yesterday`, body: "Never miss twice. Today is a fresh vote.", route: `/habits/${habit.id}`, action: "view", entityId: habit.id }));
    }
  }

  const due = input.todos.filter((todo) => todo.status !== "done" && todo.dueDate !== null && todo.dueDate <= today).length;
  if (due > 0) {
    out.push(card({ kind: "todo_count", dedupKey: `todo_count:${today}`, title: due === 1 ? "1 todo is due" : `${due} todos are due`, body: "Pick the smallest one and finish it.", route: "/todos", action: "view-due", entityId: null }));
  }

  for (const verdict of input.verdicts) {
    if (!verdict.formed || input.now - Date.parse(verdict.reviewedAt) > ACHIEVEMENT_LOOKBACK_MS) continue;
    const habit = input.habits.find((h) => h.id === verdict.habitId);
    out.push(card({ kind: "achievement", dedupKey: `achievement:${verdict.habitId}`, title: habit ? `${habit.name} joined the Hall of Fame` : "A habit joined the Hall of Fame", body: "You built this one. Take a moment to celebrate.", route: "/hall-of-fame", action: "view", entityId: verdict.habitId }));
  }

  if (hour >= JOURNAL_HOUR && !input.journal.some((entry) => entry.date === today)) {
    out.push(card({ kind: "journal", dedupKey: `journal:${today}`, title: "How did today go?", body: "A few lines tonight make next week's review easier.", route: "/journal", action: "write-entry", entityId: null }));
  }

  return out;
}
