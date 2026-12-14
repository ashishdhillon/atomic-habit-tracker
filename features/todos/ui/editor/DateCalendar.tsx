"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui";
import { fmt, todayKey } from "@/lib/helpers";

import styles from "./DateCalendar.module.css";
import { monthGrid, monthOf, restOfWeek, shiftMonth } from "./date-picks";

interface DateCalendarProps {
  /** Picked days, YYYY-MM-DD. */
  value: string[];
  onChange: (dates: string[]) => void;
  /** Id of the error message, linked for screen readers when there is one. */
  errorId?: string;
}

const WEEKDAY_HEADINGS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "May 2030" for the month heading. */
const monthName = (month: string) =>
  new Date(`${month}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

/**
 * DateCalendar — a month calendar where you tap any number of days to put the
 * todo on them ("On specific days"). Quick buttons pick the rest of this week
 * or its remaining weekdays in one go. Days before today can't be newly
 * picked, but an already-picked past day still shows and can be removed.
 * Each day is a toggle button (aria-pressed), so it works with the keyboard
 * and screen readers.
 */
export function DateCalendar({ value, onChange, errorId }: DateCalendarProps) {
  const today = todayKey();
  const [month, setMonth] = useState(() => monthOf([...value].sort().find((day) => day >= today) ?? today));
  const picked = new Set(value);

  const toggle = (day: string) => onChange(picked.has(day) ? value.filter((item) => item !== day) : [...value, day].sort());
  const addAll = (days: string[]) => onChange(Array.from(new Set([...value, ...days])).sort());

  return (
    <div className={styles.calendar} role="group" aria-label="Pick days" aria-describedby={errorId}>
      <div className={styles.quick}>
        <Button type="button" size="sm" variant="secondary" onClick={() => addAll(restOfWeek(today, false))}>
          Every day this week
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => addAll(restOfWeek(today, true))}>
          Weekdays this week
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={value.length === 0} onClick={() => onChange([])}>
          Clear
        </Button>
      </div>
      <div className={styles.header}>
        <button type="button" className={styles.nav} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeft aria-hidden="true" size={16} />
        </button>
        <span className={styles.month} aria-live="polite">
          {monthName(month)}
        </span>
        <button type="button" className={styles.nav} aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
      </div>
      <div className={styles.grid}>
        {WEEKDAY_HEADINGS.map((name) => (
          <span key={name} className={styles.weekday} aria-hidden="true">
            {name}
          </span>
        ))}
        {monthGrid(month).map((day) => {
          const on = picked.has(day);
          const className = [
            styles.day,
            monthOf(day) !== month ? styles.outside : "",
            day === today ? styles.today : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={day}
              type="button"
              className={className}
              aria-pressed={on}
              aria-label={fmt.long(day)}
              disabled={day < today && !on}
              onClick={() => toggle(day)}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <p className={styles.summary} aria-live="polite">
        {value.length === 0 ? "No days picked yet." : `${value.length} ${value.length === 1 ? "day" : "days"} picked.`}
      </p>
    </div>
  );
}
