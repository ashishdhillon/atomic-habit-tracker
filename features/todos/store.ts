"use client";

/**
 * Todos slice of the client store. For now it only holds the todos loaded in
 * the server snapshot; the optimistic mutations (create, update, move,
 * complete, reopen, delete) are added with the todos UI. Composed into the
 * app-wide `StoreState` by `useStore` in `lib/store`.
 */

import { useMemo, useState } from "react";

import type { StoreSnapshot, StoreState, Todo } from "@/lib/types";

export type TodosSlice = Pick<StoreState, "todos">;

export function useTodosSlice(snapshot: Pick<StoreSnapshot, "todos">): TodosSlice {
  const [todos] = useState<Todo[]>(snapshot.todos ?? []);
  return useMemo(() => ({ todos }), [todos]);
}