"use client";

import { useEffect, useState } from "react";

import { todayKey } from "@/lib/helpers";

/** Small buffer past midnight so a timer that fires a touch early still sees the new day. */
const MIDNIGHT_BUFFER_MS = 1000;

/**
 * useToday — today's local date key ("YYYY-MM-DD") that rolls over at local
 * midnight. A long timer can fire early (clock skew) or late (sleep, tab
 * throttling), so the key is also re-checked when the tab becomes visible or
 * focused, and the timer is rescheduled if the day has not changed yet.
 */
export function useToday() {
  const [today, setToday] = useState(() => todayKey());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => setToday(todayKey());
    const schedule = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        if (todayKey() === today) schedule();
        else refresh();
      }, midnight.getTime() - now.getTime() + MIDNIGHT_BUFFER_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };

    schedule();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, [today]);

  return today;
}
