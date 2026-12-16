"use client";

import { Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { Button, Input } from "@/components/ui";
import { TITLE_MAX } from "@/features/todos";

import styles from "./QuickAdd.module.css";

interface QuickAddProps {
  /** Accessible name of the title box, e.g. "New todo title". */
  label: string;
  placeholder?: string;
  /**
   * Save a todo with this title. Resolves true when it was saved. A retry of
   * the same attempt passes the same `requestId`, so a save that landed
   * despite reporting failure is not duplicated.
   */
  onAdd: (title: string, requestId: string) => Promise<boolean>;
  /** Blocks adding (e.g. the open-todo cap is reached). */
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * QuickAdd — the one-line "type a title and press Enter" box for new todos.
 * Only the title is asked for; dates, repeats, habits and notes are set
 * later from the todo's Edit dialog, so adding stays quick. The box clears
 * as soon as a title is sent, so several todos can be typed back to back. If a
 * save fails, the title is put back in the box when it is empty; otherwise
 * (the user is already typing the next one) it is listed under the box with a
 * Retry button, so no failed title is lost or overwrites what is being typed.
 * Every retry (Retry button, or resending an unchanged title put back in the
 * box) reuses the first attempt's request id.
 */
export function QuickAdd({ label, placeholder = "Add a todo...", onAdd, disabled = false, autoFocus }: QuickAddProps) {
  const [title, setTitle] = useState("");
  const [failed, setFailed] = useState<Array<{ id: number; title: string; requestId: string }>>([]);
  // The failed attempt put back in the box, reused if it is sent unchanged.
  const restored = useRef<{ title: string; requestId: string } | null>(null);
  // What is in the box right now, readable after an await (state would be stale there).
  const typed = useRef("");
  const nextId = useRef(0);
  const trimmed = title.trim();
  const tooLong = trimmed.length > TITLE_MAX;

  const type = (value: string) => {
    typed.current = value;
    setTitle(value);
  };

  const keepFailed = (failedTitle: string, requestId: string) => {
    if (!typed.current.trim()) {
      restored.current = { title: failedTitle, requestId };
      type(failedTitle);
    } else setFailed((list) => [...list, { id: (nextId.current += 1), title: failedTitle, requestId }]);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || tooLong || disabled) return;
    const requestId = restored.current?.title === trimmed ? restored.current.requestId : crypto.randomUUID();
    restored.current = null;
    type("");
    if (!(await onAdd(trimmed, requestId))) keepFailed(trimmed, requestId);
  };

  const retry = async (item: { id: number; title: string; requestId: string }) => {
    setFailed((list) => list.filter((entry) => entry.id !== item.id));
    if (!(await onAdd(item.title, item.requestId))) keepFailed(item.title, item.requestId);
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <Input
        aria-label={label}
        className={styles.input}
        value={title}
        placeholder={placeholder}
        maxLength={TITLE_MAX + 1}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={tooLong || undefined}
        onChange={(event) => type(event.target.value)}
      />
      <Button type="submit" variant="primary" icon={<Plus />} disabled={disabled || !trimmed || tooLong}>
        Add
      </Button>
      {tooLong ? (
        <p className={styles.error} role="alert">
          Keep the title to {TITLE_MAX} characters or fewer.
        </p>
      ) : null}
      {failed.length > 0 ? (
        <ul className={styles.failed} aria-label="Todos not saved">
          {failed.map((item) => (
            <li key={item.id} className={styles.failedItem}>
              <span className={styles.failedTitle}>Not saved: {item.title}</span>
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => void retry(item)}>
                Retry
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
