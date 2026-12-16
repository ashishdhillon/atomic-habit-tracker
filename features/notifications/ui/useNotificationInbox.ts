"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { clientLogger } from "@/lib/logger-client";

import {
  clearNotificationsAction,
  dismissNotificationsAction,
  loadNotificationsAction,
  markNotificationReadAction,
  restoreNotificationsAction,
} from "../actions";
import { UNDO_MS, type NotificationView } from "../model/kinds";

export type InboxStatus = "loading" | "ready" | "error";

export interface PendingUndo {
  label: string;
  removed: NotificationView[];
}

function localClockInput(): { day: string; hour: number } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return { day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, hour: now.getHours() };
}

function byNewest(a: NotificationView, b: NotificationView): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/**
 * Inbox state: loads once per mount (re-renders never re-fetch), and wraps
 * delete / clear all in an optimistic removal with a short undo window.
 */
export function useNotificationInbox() {
  const [items, setItems] = useState<NotificationView[]>([]);
  const [status, setStatus] = useState<InboxStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<PendingUndo | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const started = useRef(false);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      setItems(await loadNotificationsAction(localClockInput()));
      setStatus("ready");
    } catch (cause) {
      clientLogger.warn("Notifications failed to load", { event: "notifications.load.failed", error: cause });
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);

  const startUndo = useCallback((pending: PendingUndo) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(pending);
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  }, []);

  const hide = useCallback(
    async (removed: NotificationView[], run: () => Promise<string[]>, label: string) => {
      if (removed.length === 0) return;
      const ids = new Set(removed.map((n) => n.id));
      setError(null);
      setItems((current) => current.filter((n) => !ids.has(n.id)));
      try {
        await run();
        startUndo({ label, removed });
      } catch (cause) {
        clientLogger.warn("Notification delete failed", { event: "notifications.delete.failed", error: cause });
        setItems((current) => [...current.filter((n) => !ids.has(n.id)), ...removed].sort(byNewest));
        setError("Couldn't delete. Try again.");
      }
    },
    [startUndo],
  );

  const remove = useCallback(
    (item: NotificationView) => hide([item], () => dismissNotificationsAction([item.id]), "Notification deleted"),
    [hide],
  );

  const clearAll = useCallback(() => hide(items, () => clearNotificationsAction(), "All notifications cleared"), [hide, items]);

  const undoLast = useCallback(async () => {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const { removed } = undo;
    setUndo(null);
    try {
      await restoreNotificationsAction(removed.map((n) => n.id));
      const ids = new Set(removed.map((n) => n.id));
      setItems((current) => [...current.filter((n) => !ids.has(n.id)), ...removed].sort(byNewest));
    } catch (cause) {
      clientLogger.warn("Notification undo failed", { event: "notifications.undo.failed", error: cause });
      setError("Couldn't undo. The notification stays deleted.");
    }
  }, [undo]);

  const markRead = useCallback((item: NotificationView) => {
    if (item.read) return;
    setItems((current) => current.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    markNotificationReadAction(item.id).catch((cause: unknown) => {
      clientLogger.warn("Notification mark-read failed", { event: "notifications.read.failed", error: cause });
    });
  }, []);

  return { items, status, error, undo, load, remove, clearAll, undoLast, markRead };
}
