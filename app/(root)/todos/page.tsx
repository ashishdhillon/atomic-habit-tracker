import type { Metadata } from "next";

import { TodosView } from "@/features/todos/ui";

export const metadata: Metadata = {
  title: "Todos · Atomic Habits",
};

/**
 * The Todos page (`/todos`). A thin server shell; the list, board and week
 * views and the todo editor live in `features/todos/ui`.
 */
export default function TodosPage() {
  return <TodosView />;
}