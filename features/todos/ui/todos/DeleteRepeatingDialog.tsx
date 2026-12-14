"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui";
import { useFocusTrap } from "@/components/useFocusTrap";
import type { Todo } from "@/lib/types";

import styles from "./DeleteRepeatingDialog.module.css";

interface DeleteRepeatingDialogProps {
  todo: Todo;
  /** Remove just the current day and keep the rest of the series. */
  onDeleteOne: (todo: Todo) => Promise<boolean>;
  /** Remove the todo and every future day. */
  onDeleteAll: (todo: Todo) => Promise<boolean>;
  onClose: () => void;
}

/**
 * DeleteRepeatingDialog — asked when deleting a todo that repeats (on a rule
 * or on specific days): delete only this one, or this and all future ones.
 * Finished days stay in your history either way.
 */
export function DeleteRepeatingDialog({ todo, onDeleteOne, onDeleteAll, onClose }: DeleteRepeatingDialogProps) {
  const dialogRef = useFocusTrap<HTMLDivElement>(onClose);
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  const run = async (action: (todo: Todo) => Promise<boolean>) => {
    setBusy(true);
    const done = await action(todo);
    setBusy(false);
    if (done) onClose();
  };

  return (
    <div ref={dialogRef} className="overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className={`overlay-card ${styles.card}`}>
        <h2 id={titleId} className={styles.title}>
          Delete &ldquo;{todo.title}&rdquo;?
        </h2>
        <p className={styles.text}>This todo repeats. Finished days stay in your history.</p>
        <div className={styles.actions}>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="secondary" onClick={() => void run(onDeleteOne)} disabled={busy}>
            Only this one
          </Button>
          <Button type="button" variant="danger" onClick={() => void run(onDeleteAll)} disabled={busy}>
            This and all future
          </Button>
        </div>
      </div>
    </div>
  );
}
