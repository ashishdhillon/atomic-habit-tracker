"use client";

import { useId, useMemo, useState, type FormEvent } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Button, Field, Input, Select, Switch, TextArea } from "@/components/ui";
import { useFocusTrap } from "@/components/useFocusTrap";
import { identityOptions } from "@/features/reflection";
import {
  capReason,
  countOpenTodos,
  ESTIMATE_MAX_MINUTES,
  isOpenStatus,
  MAX_OPEN_RECURRING,
  MAX_OPEN_TODOS,
  NOTES_MAX,
  TITLE_MAX,
} from "@/features/todos";
import { todayKey } from "@/lib/helpers";
import type { Todo } from "@/lib/types";

import { LinkFields } from "./LinkFields";
import { RecurrenceFields } from "./RecurrenceFields";
import styles from "./TodoEditor.module.css";
import { emptyTodoForm, formToDraft, todoToForm, validateTodoForm, weekOptions, type TodoFormState } from "./todo-form";

export interface TodoEditorProps {
  /** The todo to edit; omit to create a new one. */
  todo?: Todo | null;
  /** Called when the dialog should close (saved, cancelled or Escape). */
  onClose: () => void;
  /** Start from this form instead of the todo's values (reopened after a failed save). */
  initialForm?: TodoFormState;
  /**
   * Called with the user's form when a save that already closed the dialog is
   * refused or fails, so the edit can be reopened and retried. Without it the
   * dialog stays open until the server answers.
   */
  onSaveFailed?: (form: TodoFormState) => void;
}

/** Why saving is blocked by a cap right now, as a sentence, or null. */
function capMessage(todos: Todo[], todo: Todo | null | undefined, form: TodoFormState): string | null {
  // One picked day is saved as a plain due date, so it doesn't count as repeating.
  const repeats = form.recurrenceKind === "dates" ? form.dates.length > 1 : form.recurrenceKind !== "none";
  const counts = countOpenTodos(todos);
  const adding = todo
    ? { open: false, recurring: repeats && isOpenStatus(todo.status) && !todo.recurrence }
    : { open: true, recurring: repeats };
  const reason = capReason(counts, adding);
  if (reason === "open_cap") return `You already have ${MAX_OPEN_TODOS} open todos. Finish or delete one to add more.`;
  if (reason === "recurring_cap") {
    return `You already have ${MAX_OPEN_RECURRING} repeating todos. Finish one or make this a one-off.`;
  }
  return null;
}

/**
 * TodoEditor — the dialog for creating or editing a todo: title, notes,
 * favourite, due date, planned week, time estimate, how it repeats, and the
 * habits and identities it supports. Problems are explained next to the
 * field, and Save stays disabled until everything is valid.
 */
export function TodoEditor({ todo, onClose, initialForm, onSaveFailed }: TodoEditorProps) {
  const { habits, todos, createTodo, updateTodo } = useStoreContext();
  const [form, setForm] = useState<TodoFormState>(() => initialForm ?? (todo ? todoToForm(todo) : emptyTodoForm()));
  const [titleTouched, setTitleTouched] = useState(Boolean(todo));
  const [saving, setSaving] = useState(false);
  // One id for every Save of a new todo in this dialog, so a retry never adds it twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const dialogRef = useFocusTrap<HTMLDivElement>(onClose);
  const titleId = useId();
  const today = todayKey();

  const errors = validateTodoForm(form);
  const blockedBy = capMessage(todos, todo, form);
  const invalid = Object.keys(errors).length > 0;
  const identityChoices = useMemo(() => identityOptions(habits, form.identities), [habits, form.identities]);
  const update = (patch: Partial<TodoFormState>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTitleTouched(true);
    if (invalid || blockedBy || saving) return;
    const draft = formToDraft(form, today, todo ?? undefined);
    const save = todo ? updateTodo(todo.id, draft) : createTodo({ ...draft, requestId });
    if (onSaveFailed) {
      // The change is already on screen; a slow server must not hold the dialog open.
      onClose();
      if (!(await save)) onSaveFailed(form);
      return;
    }
    setSaving(true);
    const saved = await save;
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <div ref={dialogRef} className="overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <form className={`overlay-card ${styles.card}`} onSubmit={submit} noValidate>
        <h2 id={titleId} className={styles.title}>
          {todo ? "Edit todo" : "New todo"}
        </h2>

        {/* An empty title is only flagged once the user has been in the box; too long shows at once. */}
        <Field label="Title" required error={titleTouched || form.title ? errors.title : undefined} hint={`Up to ${TITLE_MAX} characters.`}>
          <Input
            autoFocus
            value={form.title}
            onChange={(event) => update({ title: event.target.value })}
            onBlur={() => setTitleTouched(true)}
          />
        </Field>

        <Field label="Notes" error={errors.notes} hint={`Up to ${NOTES_MAX} characters.`}>
          <TextArea rows={3} value={form.notes} onChange={(event) => update({ notes: event.target.value })} />
        </Field>

        <Switch checked={form.favorite} onCheckedChange={(favorite) => update({ favorite })}>
          Favourite
        </Switch>

        <div className={styles.row}>
          {/* "On specific days" sets the due date from the picked days, so the box is hidden. */}
          {form.recurrenceKind === "dates" ? null : (
            <Field label="Due date">
              <Input type="date" value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
            </Field>
          )}
          <Field label="Plan for week">
            <Select value={form.weekOf} onChange={(event) => update({ weekOf: event.target.value })}>
              <option value="">No week</option>
              {weekOptions(today, form.weekOf).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Estimate (minutes)" error={errors.estimate} hint={`1 to ${ESTIMATE_MAX_MINUTES}.`}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={ESTIMATE_MAX_MINUTES}
              value={form.estimate}
              onChange={(event) => update({ estimate: event.target.value })}
            />
          </Field>
        </div>

        <RecurrenceFields form={form} errors={errors} onChange={update} />

        <LinkFields
          habits={habits}
          habitIds={form.habitIds}
          identities={form.identities}
          identityChoices={identityChoices}
          onHabitsChange={(habitIds) => update({ habitIds })}
          onIdentitiesChange={(identities) => update({ identities })}
        />

        {blockedBy ? (
          <p className={styles.cap} role="alert">
            {blockedBy}
          </p>
        ) : null}

        <div className={styles.actions}>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={invalid || Boolean(blockedBy)}>
            {todo ? "Save changes" : "Add todo"}
          </Button>
        </div>
      </form>
    </div>
  );
}
