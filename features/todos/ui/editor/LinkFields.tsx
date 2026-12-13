"use client";

import { IdentityPicker } from "@/features/reflection/ui";
import type { Habit } from "@/lib/types";

import styles from "./TodoEditor.module.css";

interface LinkFieldsProps {
  habits: Habit[];
  habitIds: string[];
  identities: string[];
  identityChoices: string[];
  onHabitsChange: (habitIds: string[]) => void;
  onIdentitiesChange: (identities: string[]) => void;
}

/**
 * LinkFields — connect a todo to the habits it supports and the identities it
 * votes for. Both are optional multi-selects of checkbox chips; identities
 * reuse the weekly review's IdentityPicker so the two feel the same.
 */
export function LinkFields({
  habits,
  habitIds,
  identities,
  identityChoices,
  onHabitsChange,
  onIdentitiesChange,
}: LinkFieldsProps) {
  const toggleHabit = (id: string) =>
    onHabitsChange(habitIds.includes(id) ? habitIds.filter((item) => item !== id) : [...habitIds, id]);

  return (
    <div className={styles.group}>
      <fieldset className={styles.chipGroup}>
        <legend className={styles.legend}>Supports habits</legend>
        {habits.length === 0 ? (
          <p className={styles.hint}>No habits yet. You can link one later.</p>
        ) : (
          <div className={styles.chips}>
            {habits.map((habit) => (
              <label key={habit.id} className={styles.chip}>
                <input
                  type="checkbox"
                  className={styles.chipInput}
                  checked={habitIds.includes(habit.id)}
                  onChange={() => toggleHabit(habit.id)}
                />
                <span>{habit.name}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <IdentityPicker
        legend="Votes for identities"
        hint="Which kind of person does finishing this make you?"
        options={identityChoices}
        selected={identities}
        onChange={onIdentitiesChange}
      />
    </div>
  );
}
