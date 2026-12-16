import "server-only";

/**
 * Notification inbox storage. Every query is scoped by the signed-in user's
 * id, so one account can never read, hide or restore another's cards.
 *
 * `syncNotifications` writes new reminder cards idempotently: the
 * (userId, dedupKey) unique index makes repeats a no-op, a per-user advisory
 * lock serialises concurrent syncs (two tabs), and the same transaction drops
 * expired rows and prunes the oldest beyond the cap so history stays bounded.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";

import {
  MAX_NEW_PER_DAY,
  MAX_NOTIFICATIONS,
  expiryFor,
  isAllowedAction,
  isAllowedRoute,
  type NotificationCandidate,
  type NotificationKind,
  type NotificationView,
} from "../model/kinds";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.notifications" });
const DAY_MS = 24 * 60 * 60 * 1000;

interface NotificationRecord {
  id: string;
  kind: string;
  dedupKey: string;
  title: string;
  body: string;
  route: string;
  action: string;
  entityId: string | null;
  createdAt: Date;
  readAt: Date | null;
}

function toView(record: NotificationRecord): NotificationView | null {
  // Rows are only ever written by `syncNotifications`, but re-check on the way
  // out so a bad row can never become a link to somewhere unexpected.
  if (!isAllowedRoute(record.route) || !isAllowedAction(record.action)) return null;
  return {
    id: record.id,
    kind: record.kind as NotificationKind,
    dedupKey: record.dedupKey,
    title: record.title,
    body: record.body,
    route: record.route,
    action: record.action,
    entityId: record.entityId,
    createdAt: record.createdAt.toISOString(),
    read: record.readAt !== null,
  };
}

/** Visible (not dismissed, not expired) cards, newest first. */
export async function listNotifications(userId: string, now: number, db: DbClient = defaultDb): Promise<NotificationView[]> {
  validateDatabaseUrl();
  const rows = await db.notification.findMany({
    where: { userId, dismissedAt: null, expiresAt: { gt: new Date(now) } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_NOTIFICATIONS,
  });
  return rows.map(toView).filter((view): view is NotificationView => view !== null);
}

export async function syncNotifications(userId: string, candidates: NotificationCandidate[], now: number, db: DbClient = defaultDb): Promise<number> {
  validateDatabaseUrl();
  const safe = candidates.filter((c) => isAllowedRoute(c.route) && isAllowedAction(c.action));
  const created = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"notifications:" + userId}))`;
    await tx.notification.deleteMany({ where: { userId, expiresAt: { lte: new Date(now) } } });

    let added = 0;
    if (safe.length > 0) {
      const existing = await tx.notification.findMany({
        where: { userId, dedupKey: { in: safe.map((c) => c.dedupKey) } },
        select: { dedupKey: true },
      });
      const known = new Set(existing.map((row) => row.dedupKey));
      const fresh = safe.filter((c) => !known.has(c.dedupKey));
      const recent = await tx.notification.count({ where: { userId, createdAt: { gt: new Date(now - DAY_MS) } } });
      const batch = fresh.slice(0, Math.max(0, MAX_NEW_PER_DAY - recent));
      if (batch.length > 0) {
        const result = await tx.notification.createMany({
          data: batch.map((c) => ({ ...c, userId, createdAt: new Date(now), expiresAt: expiryFor(c.kind, now) })),
          skipDuplicates: true,
        });
        added = result.count;
      }
    }

    const overflow = await tx.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: MAX_NOTIFICATIONS,
      select: { id: true },
    });
    if (overflow.length > 0) {
      await tx.notification.deleteMany({ where: { userId, id: { in: overflow.map((row) => row.id) } } });
    }
    return added;
  });
  log.debug("Notifications synced", { event: "repo.notifications.sync", userId: redactUserId(userId), created });
  return created;
}

export async function markNotificationRead(userId: string, id: string, now: number, db: DbClient = defaultDb): Promise<boolean> {
  validateDatabaseUrl();
  const result = await db.notification.updateMany({ where: { userId, id, readAt: null }, data: { readAt: new Date(now) } });
  return result.count > 0;
}

/** Hide cards (dismiss, delete or clear all). Rows stay as dedup tombstones. */
export async function dismissNotifications(userId: string, ids: string[] | "all", now: number, db: DbClient = defaultDb): Promise<string[]> {
  validateDatabaseUrl();
  const where = ids === "all" ? { userId, dismissedAt: null } : { userId, dismissedAt: null, id: { in: ids } };
  const rows = await db.notification.findMany({ where, select: { id: true } });
  const owned = rows.map((row) => row.id);
  if (owned.length > 0) {
    await db.notification.updateMany({ where: { userId, id: { in: owned } }, data: { dismissedAt: new Date(now) } });
  }
  return owned;
}

/** Undo: un-hide the user's own cards that have not expired yet. */
export async function restoreNotifications(userId: string, ids: string[], now: number, db: DbClient = defaultDb): Promise<number> {
  validateDatabaseUrl();
  const result = await db.notification.updateMany({
    where: { userId, id: { in: ids }, dismissedAt: { not: null }, expiresAt: { gt: new Date(now) } },
    data: { dismissedAt: null },
  });
  return result.count;
}
