"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { isAllowedAction } from "../model/kinds";

/**
 * Deep-link landing: after a card navigates to `?action=…&ref=…`, focus and
 * scroll to the matching `[data-notify-action]` control. When the control is
 * absent (already done, deleted) nothing happens and the page stays usable.
 */
export function NotificationActionFocus() {
  const params = useSearchParams();
  const action = params.get("action");
  const ref = params.get("ref");

  useEffect(() => {
    if (!action || !isAllowedAction(action)) return;
    const frame = requestAnimationFrame(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-notify-action="${action}"]`));
      const target = nodes.find((node) => !ref || !node.dataset.notifyRef || node.dataset.notifyRef === ref) ?? null;
      if (!target) return;
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [action, ref]);

  return null;
}
