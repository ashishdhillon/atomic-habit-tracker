"use client";

import { ArrowRightLeft } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import styles from "./MoveMenu.module.css";

export interface MoveTarget {
  id: string;
  label: string;
}

interface MoveMenuProps {
  /** The todo's title, used in the button's accessible name. */
  title: string;
  /** Where the todo can go (its current place is left out by the caller). */
  targets: readonly MoveTarget[];
  onSelect: (targetId: string) => void;
  disabled?: boolean;
}

/**
 * MoveMenu — the "Move to..." button on every board/week card. It is the
 * no-drag way to move a todo: works with a keyboard, a screen reader or touch.
 * Arrow keys move between choices, Enter picks one, Escape closes the menu.
 */
export function MoveMenu({ title, targets, onSelect, disabled }: MoveMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // When the menu opens, put focus on the first choice.
  useEffect(() => {
    if (open) itemRefs.current[0]?.focus();
  }, [open]);

  // Clicking anywhere outside the menu closes it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") focusAt(current + 1);
    else if (event.key === "ArrowUp") focusAt(current - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") {
      // Close and hand focus back to the trigger without cancelling the Tab,
      // so the browser carries on to the control after "Move to...".
      buttonRef.current?.focus();
      setOpen(false);
      return;
    } else return;
    event.preventDefault();
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Move "${title}" to…`}
        disabled={disabled || targets.length === 0}
        onClick={() => setOpen((value) => !value)}
      >
        <ArrowRightLeft aria-hidden="true" size={16} strokeWidth={1.75} />
        <span className={styles.triggerText}>Move to…</span>
      </button>
      {open ? (
        <div id={menuId} role="menu" aria-label={`Move "${title}" to`} className={styles.menu} onKeyDown={onMenuKeyDown}>
          {targets.map((target, index) => (
            <button
              key={target.id}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.item}
              onClick={() => {
                close();
                onSelect(target.id);
              }}
            >
              {target.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
