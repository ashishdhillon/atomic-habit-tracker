"use client";

import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Button } from "@/components/ui";
import { todayKey } from "@/lib/helpers";

import type { NotificationView } from "../model/kinds";
import { resolveTarget, targetHref } from "../model/targets";

import { NotificationCard } from "./NotificationCard";
import styles from "./NotificationInbox.module.css";
import { useNotificationInbox } from "./useNotificationInbox";

const FOCUSABLE = 'button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])';

/**
 * Floating inbox: a bottom-right button that opens an anchored, scrollable
 * bubble. The page is dimmed only while it is open; Escape, a click outside
 * or the button close it and focus returns to the button.
 */
export function NotificationInbox() {
  const store = useStoreContext();
  const router = useRouter();
  const inbox = useNotificationInbox();
  const [open, setOpen] = useState(false);
  const [stale, setStale] = useState<ReadonlySet<string>>(new Set());
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusIndex = useRef<number | null>(null);
  const dialogId = useId();
  const headingId = useId();

  const unread = inbox.items.filter((n) => !n.read).length;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open]);

  // After a delete, move focus to the next card (or the heading when empty).
  useLayoutEffect(() => {
    if (focusIndex.current === null || !dialogRef.current) return;
    const cards = dialogRef.current.querySelectorAll<HTMLButtonElement>("[data-card-main]");
    const next = cards[Math.min(focusIndex.current, cards.length - 1)];
    (next ?? headingRef.current)?.focus();
    focusIndex.current = null;
  }, [inbox.items]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const nodes = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const openCard = (item: NotificationView) => {
    inbox.markRead(item);
    const status = resolveTarget(item, {
      habits: store.habits,
      pets: store.pets,
      todos: store.todos,
      journal: store.journal,
      verdicts: store.formationVerdicts,
      today: todayKey(),
    });
    if (status === "missing") {
      setStale((current) => new Set(current).add(item.id));
      return;
    }
    setOpen(false);
    if (status === "done") {
      router.push(item.route);
      store.showToast("Already done", item.title);
      return;
    }
    router.push(targetHref(item));
  };

  const remove = (item: NotificationView) => {
    focusIndex.current = inbox.items.findIndex((n) => n.id === item.id);
    void inbox.remove(item);
  };

  return (
    <>
      {open ? <div className={styles.backdrop} aria-hidden="true" data-testid="inbox-backdrop" onClick={close} /> : null}
      <div className={styles.anchor}>
        {open ? (
          <div
            ref={dialogRef}
            id={dialogId}
            className={styles.bubble}
            role="dialog"
            aria-modal="true"
            aria-labelledby={headingId}
            onKeyDown={onKeyDown}
          >
            <header className={styles.header}>
              <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles.heading}>
                Notifications
              </h2>
              {inbox.items.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={() => { focusIndex.current = 0; void inbox.clearAll(); }}>
                  Clear all
                </Button>
              ) : null}
            </header>
            {inbox.undo ? (
              <p className={styles.undo} role="status">
                {inbox.undo.label}.{" "}
                <Button variant="ghost" size="sm" onClick={() => void inbox.undoLast()}>
                  Undo
                </Button>
              </p>
            ) : null}
            {inbox.error ? (
              <p className={styles.error} role="alert">
                {inbox.error}
              </p>
            ) : null}
            <div className={styles.scroll}>
              {inbox.status === "loading" ? (
                <p className={styles.note} role="status">Loading…</p>
              ) : inbox.status === "error" ? (
                <div className={styles.note} role="alert">
                  <p>Couldn&apos;t load notifications.</p>
                  <Button variant="secondary" size="sm" onClick={() => void inbox.load()}>
                    Retry
                  </Button>
                </div>
              ) : inbox.items.length === 0 ? (
                <p className={styles.note}>You&apos;re all caught up.</p>
              ) : (
                <ul className={styles.list}>
                  {inbox.items.map((item) => (
                    <NotificationCard key={item.id} item={item} stale={stale.has(item.id)} onOpen={openCard} onDelete={remove} />
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
        <button
          ref={buttonRef}
          type="button"
          className={styles.trigger}
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <Bell size={20} strokeWidth={1.75} aria-hidden="true" />
          {unread > 0 ? (
            <span className={styles.badge} aria-hidden="true">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </button>
      </div>
    </>
  );
}
