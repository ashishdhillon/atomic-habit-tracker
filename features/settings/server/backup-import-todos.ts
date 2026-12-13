import "server-only";

import { capReason, isOpenStatus, type OpenTodoCounts } from "@/features/todos";
import { lockUserTodos } from "@/features/todos/server";
import { Prisma } from "@/lib/generated/prisma/client";

import type { BackupData, BackupTodo } from "../contracts";
import { toDate, type ImportSummary, type Tx } from "./backup-import-shared";

/**
 * Restore todos from a backup. Runs after `importHabits`, so habit links can
 * be checked against the habits the user owns once the import is done.
 *
 * - Each todo is upserted by its own id, so importing the same file twice
 *   changes nothing.
 * - A todo whose id belongs to another account is skipped.
 * - Open (not done) todos still obey the caps: at most 50 open and 10 open
 *   recurring per user, counting the todos already in the account. Rows past
 *   a cap are skipped and counted. Done todos are never capped.
 * - Habit ids are kept as-is by the habit import, so a link survives when the
 *   user owns that habit; a link to any other habit is dropped.
 */
export async function importTodos(tx: Tx, userId: string, data: BackupData, summary: ImportSummary) {
  if (data.todos.length === 0) return;

  const ownedHabitIds = await loadOwnedHabitIds(tx, userId, data.todos);

  // Hold the per-user todo lock so a save in another tab can't slip past the caps mid-import.
  await lockUserTodos(tx, userId);
  // The account's open todos right now: id -> is it recurring?
  const openRows = await tx.todo.findMany({
    where: { userId, status: { not: "done" } },
    select: { id: true, recurrence: true },
  });
  const openById = new Map(openRows.map((row) => [row.id, row.recurrence != null]));

  // First decide which rows will be restored, so a recurring series link can
  // point at a todo restored later in this same file.
  const accepted: BackupTodo[] = [];
  for (const todo of data.todos) {
    const existing = await tx.todo.findUnique({ where: { id: todo.id }, select: { userId: true } });
    if (existing && existing.userId !== userId) {
      // A different account already owns this id — never overwrite their data.
      summary.skipped += 1;
      continue;
    }

    // Count the open todos as they would be without this row, then check the caps.
    const others = new Map(openById);
    others.delete(todo.id);
    const isOpen = isOpenStatus(todo.status);
    const recurring = todo.recurrence != null;
    if (isOpen && capReason(countOpen(others), { open: true, recurring })) {
      summary.skipped += 1;
      continue;
    }

    accepted.push(todo);
    if (isOpen) openById.set(todo.id, recurring);
    else openById.delete(todo.id);
  }

  const restoredIds = new Set(accepted.map((todo) => todo.id));
  for (const todo of accepted) {
    const isOpen = isOpenStatus(todo.status);
    const fields = {
      title: todo.title,
      notes: todo.notes,
      status: todo.status,
      favorite: todo.favorite,
      dueDate: todo.dueDate,
      weekOf: todo.weekOf,
      estimateMinutes: todo.estimateMinutes,
      recurrence: todo.recurrence ?? Prisma.DbNull,
      // Only a done todo has a completion day.
      completedOn: isOpen ? null : todo.completedOn,
      generatedFromId: await safeGeneratedFromId(tx, userId, todo, restoredIds),
      identities: todo.identities,
      position: todo.position,
    };
    const links = todo.habitIds.filter((habitId) => ownedHabitIds.has(habitId)).map((habitId) => ({ habitId }));

    await tx.todo.upsert({
      where: { id: todo.id },
      create: { id: todo.id, userId, ...fields, createdAt: toDate(todo.createdAt), habits: { create: links } },
      update: { ...fields, habits: { deleteMany: {}, create: links } },
    });
    summary.todos += 1;
  }
}

/** The habit ids from the backup's todo links that the user really owns. */
async function loadOwnedHabitIds(tx: Tx, userId: string, todos: readonly BackupTodo[]): Promise<Set<string>> {
  const linked = Array.from(new Set(todos.flatMap((todo) => todo.habitIds)));
  if (linked.length === 0) return new Set();
  const owned = await tx.habit.findMany({ where: { userId, id: { in: linked } }, select: { id: true } });
  return new Set(owned.map((habit) => habit.id));
}

function countOpen(openById: Map<string, boolean>): OpenTodoCounts {
  let recurring = 0;
  for (const isRecurring of openById.values()) if (isRecurring) recurring += 1;
  return { open: openById.size, recurring };
}

/**
 * A recurring series links each todo to the one before it, and no two todos
 * may point at the same predecessor. Keep the link only when no other todo
 * already claims it; otherwise restore the todo without it.
 *
 * The predecessor must also belong to this user — either already saved in
 * their account or restored by this same import. A crafted file pointing at
 * another user's todo would otherwise "use up" that todo's one successor slot
 * and stop their recurring series from continuing.
 */
async function safeGeneratedFromId(
  tx: Tx,
  userId: string,
  todo: BackupTodo,
  restoredIds: ReadonlySet<string>,
): Promise<string | null> {
  if (!todo.generatedFromId) return null;
  if (!restoredIds.has(todo.generatedFromId)) {
    const predecessor = await tx.todo.findUnique({ where: { id: todo.generatedFromId }, select: { userId: true } });
    if (!predecessor || predecessor.userId !== userId) return null;
  }
  const claimant = await tx.todo.findUnique({ where: { generatedFromId: todo.generatedFromId }, select: { id: true } });
  return claimant && claimant.id !== todo.id ? null : todo.generatedFromId;
}