"use client";

import Link from "next/link";

import { identityClaim } from "@/features/habits";

import styles from "./IdentityPicker.module.css";

interface IdentityPickerProps {
  /** The question shown as the group's legend. */
  legend: string;
  hint: string;
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

/**
 * IdentityPicker — the weekly review's "who did I vote to become" step as a
 * multi-select of the identities the user's habits already vote for, so the
 * answer is a pick, not retyped text. Each option is a native checkbox styled
 * as a chip, which keeps keyboard and screen-reader behaviour for free.
 */
export function IdentityPicker({ legend, hint, options, selected, onChange }: IdentityPickerProps) {
  const toggle = (label: string) =>
    onChange(selected.includes(label) ? selected.filter((item) => item !== label) : [...selected, label]);

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      <p className={styles.hint}>{hint}</p>
      {options.length === 0 ? (
        <p className={styles.empty}>
          No identities yet. Each habit votes for an identity, <Link href="/habits/new">create a habit</Link> to add
          one.
        </p>
      ) : (
        <div className={styles.options}>
          {options.map((label) => (
            <label key={label} className={styles.chip}>
              <input
                type="checkbox"
                className={styles.input}
                checked={selected.includes(label)}
                onChange={() => toggle(label)}
              />
              <span>{identityClaim(label)}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
