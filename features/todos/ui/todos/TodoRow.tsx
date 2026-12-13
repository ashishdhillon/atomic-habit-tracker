"use client";

import { Pencil, Sprout, Star, Trash2 } from "lucide-react";

import { IconButton } from "@/components/ui";
import { isPendingTodo, isRecurring } from "@/features/todos";
import type { Habit, Todo } from "@/lib/types";

import styles from "./TodoRow.module.css";
import { TodoMeta } from "./TodoMeta";
import { useTodoActions } from "./useTodoActions";

interface TodoRowProps {
  todo: Todo;
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
}

/**
 * TodoRow — one todo in the List view: a tick box to finish it, the title and
 * its facts, and buttons to favourite, edit or delete it. An open recurring
 * todo also offers "Turn into habit", which opens the new-habit wizard
 * pre-filled from it. While a new todo is still being saved its buttons are disabled.
 */
export function TodoRow({ todo, today, habits, onEdit }: TodoRowProps) {
  const { toggleDone, toggleFavorite, remove } = useTodoActions();
  const pending = isPendingTodo(todo);
  const done = todo.status === "done";

  return (
    <li className={[styles.row, done ? styles.done : ""].filter(Boolean).join(" ")} aria-busy={pending || undefined}>
      {/* The label is a 44px tap area around the small tick box; tapping anywhere in it ticks the box. */}
      <label className={styles.checkHit}>
        <input
          type="checkbox"
          className={styles.check}
          checked={done}
          disabled={pending}
          onChange={() => void toggleDone(todo)}
          aria-label={done ? `Mark "${todo.title}" as not done` : `Mark "${todo.title}" as done`}
        />
      </label>
      <div className={styles.body}>
        <span className={styles.title}>{todo.title}</span>
        <TodoMeta todo={todo} today={today} habits={habits} />
      </div>
      <div className={styles.actions}>
        <IconButton
          aria-label={todo.favorite ? `Unfavourite "${todo.title}"` : `Favourite "${todo.title}"`}
          aria-pressed={todo.favorite}
          icon={<Star className={todo.favorite ? styles.starOn : undefined} />}
          disabled={pending}
          onClick={() => void toggleFavorite(todo)}
        />
        {isRecurring(todo) && !done && !pending ? (
          <IconButton
            aria-label={`Turn "${todo.title}" into a habit`}
            icon={<Sprout />}
            href={`/habits/new?fromTodo=${encodeURIComponent(todo.id)}`}
          />
        ) : null}
        <IconButton aria-label={`Edit "${todo.title}"`} icon={<Pencil />} disabled={pending} onClick={() => onEdit(todo)} />
        <IconButton
          aria-label={`Delete "${todo.title}"`}
          icon={<Trash2 />}
          disabled={pending}
          onClick={() => void remove(todo)}
        />
      </div>
    </li>
  );
}
