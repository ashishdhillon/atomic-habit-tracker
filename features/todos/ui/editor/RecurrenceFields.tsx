"use client";

import { Field, Input, Select } from "@/components/ui";

import { DateCalendar } from "./DateCalendar";
import styles from "./TodoEditor.module.css";
import { WEEKDAY_CHOICES, type RecurrenceKind, type TodoFormErrors, type TodoFormState } from "./todo-form";

interface RecurrenceFieldsProps {
  form: TodoFormState;
  errors: TodoFormErrors;
  onChange: (patch: Partial<TodoFormState>) => void;
}

/**
 * RecurrenceFields — "Repeats": none, on specific days (pick them on a
 * calendar), daily, weekly (pick the weekdays) or monthly (pick the day of
 * the month). Weekdays are native checkboxes styled as chips so keyboard and
 * screen readers work without extra code.
 */
export function RecurrenceFields({ form, errors, onChange }: RecurrenceFieldsProps) {
  const toggleWeekday = (day: number) =>
    onChange({
      weekdays: form.weekdays.includes(day) ? form.weekdays.filter((item) => item !== day) : [...form.weekdays, day],
    });

  return (
    <div className={styles.group}>
      <Field label="Repeats" error={errors.recurrence} hint="A repeating todo comes back after you finish it.">
        <Select
          value={form.recurrenceKind}
          onChange={(event) => {
            const recurrenceKind = event.target.value as RecurrenceKind;
            // Switching to "On specific days" starts from the current due date, if any.
            const seed = recurrenceKind === "dates" && form.dates.length === 0 && form.dueDate ? { dates: [form.dueDate] } : {};
            onChange({ recurrenceKind, ...seed });
          }}
        >
          <option value="none">Does not repeat</option>
          <option value="dates">On specific days</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
        </Select>
      </Field>

      {form.recurrenceKind === "dates" ? (
        <fieldset className={styles.chipGroup}>
          <legend className={styles.legend}>Do it on</legend>
          <DateCalendar
            value={form.dates}
            onChange={(dates) => onChange({ dates })}
            errorId={errors.dates ? "todo-dates-error" : undefined}
          />
          {errors.dates ? (
            <p id="todo-dates-error" className={styles.error} role="alert">
              {errors.dates}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {form.recurrenceKind === "weekly" ? (
        <fieldset className={styles.chipGroup} aria-describedby={errors.weekdays ? "todo-weekdays-error" : undefined}>
          <legend className={styles.legend}>Repeat on</legend>
          <div className={styles.chips}>
            {WEEKDAY_CHOICES.map((day) => (
              <label key={day.value} className={styles.chip}>
                <input
                  type="checkbox"
                  className={styles.chipInput}
                  checked={form.weekdays.includes(day.value)}
                  onChange={() => toggleWeekday(day.value)}
                  aria-label={day.long}
                />
                <span aria-hidden="true">{day.short}</span>
              </label>
            ))}
          </div>
          {errors.weekdays ? (
            <p id="todo-weekdays-error" className={styles.error} role="alert">
              {errors.weekdays}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {form.recurrenceKind === "monthly" ? (
        <Field label="Day of the month" error={errors.monthDay} hint="Short months use their last day.">
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={form.monthDay}
            onChange={(event) => onChange({ monthDay: event.target.value })}
          />
        </Field>
      ) : null}
    </div>
  );
}
