"use client";

import { Trash2 } from "lucide-react";

import { Button, IconButton } from "@/components/ui";

import type { NotificationView } from "../model/kinds";

import styles from "./NotificationInbox.module.css";

interface NotificationCardProps {
  item: NotificationView;
  stale: boolean;
  onOpen: (item: NotificationView) => void;
  onDelete: (item: NotificationView) => void;
}

export function NotificationCard({ item, stale, onOpen, onDelete }: NotificationCardProps) {
  return (
    <li className={styles.card} data-unread={item.read ? undefined : "true"}>
      <button type="button" data-card-main className={styles.cardMain} onClick={() => onOpen(item)} disabled={stale}>
        <span className={styles.cardTitle}>
          {item.read ? null : <span className={styles.dot} aria-label="Unread" role="img" />}
          {item.title}
        </span>
        <span className={styles.cardBody}>{item.body}</span>
      </button>
      {stale ? (
        <p className={styles.stale} role="status">
          This item no longer exists.{" "}
          <Button variant="ghost" size="sm" onClick={() => onDelete(item)}>
            Dismiss
          </Button>
        </p>
      ) : null}
      <IconButton
        className={styles.delete}
        aria-label={`Delete notification: ${item.title}`}
        icon={<Trash2 size={16} strokeWidth={1.75} />}
        onClick={() => onDelete(item)}
      />
    </li>
  );
}
