"use client";

import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button, Input } from "@/components/ui";
import { TITLE_MAX } from "@/features/todos";

import styles from "./QuickAdd.module.css";

interface QuickAddProps {
  /** Accessible name of the title box, e.g. "New todo title". */
  label: string;
  placeholder?: string;
  /** Save a todo with this title. Resolves true when it was saved. */
  onAdd: (title: string) => Promise<boolean>;
  /** Blocks adding (e.g. the open-todo cap is reached). */
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * QuickAdd — the one-line "type a title and press Enter" box for new todos.
 * Only the title is asked for; dates, repeats, habits and notes are set
 * later from the todo's Edit dialog, so adding stays quick. The box clears
 * as soon as a title is sent, so several todos can be typed back to back; if a
 * save fails, the title is put back (unless something new was typed meanwhile).
 */
export function QuickAdd({ label, placeholder = "Add a todo...", onAdd, disabled = false, autoFocus }: QuickAddProps) {
  const [title, setTitle] = useState("");
  const trimmed = title.trim();
  const tooLong = trimmed.length > TITLE_MAX;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || tooLong || disabled) return;
    setTitle("");
    const saved = await onAdd(trimmed);
    if (!saved) setTitle((current) => current || trimmed);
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
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button type="submit" variant="primary" icon={<Plus />} disabled={disabled || !trimmed || tooLong}>
        Add
      </Button>
      {tooLong ? (
        <p className={styles.error} role="alert">
          Keep the title to {TITLE_MAX} characters or fewer.
        </p>
      ) : null}
    </form>
  );
}
