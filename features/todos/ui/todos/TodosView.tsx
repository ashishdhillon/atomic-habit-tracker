"use client";

import { ListTodo } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Card, EmptyState, PageHeader, Skeleton, Tab, TabList, TabPanel, Tabs } from "@/components/ui";
import { canAddOpen, MAX_OPEN_TODOS } from "@/features/todos";
import { todayKey } from "@/lib/helpers";
import { clientLogger } from "@/lib/logger-client";
import type { Todo } from "@/lib/types";

import { TodoEditor } from "../editor/TodoEditor";
import { QuickAdd } from "./QuickAdd";
import { TodoList } from "./TodoList";
import styles from "./TodosView.module.css";

/** Shown while the Board/Week code downloads. */
function ViewLoading() {
  return (
    <div aria-busy="true" aria-label="Loading view">
      <Skeleton height={320} />
    </div>
  );
}

// Board and Week use drag-and-drop (dnd-kit). They are loaded only when their
// tab is opened, so the List view and every other page stay light.
const TodoBoard = dynamic(() => import("../board/TodoBoard").then((mod) => mod.TodoBoard), {
  ssr: false,
  loading: ViewLoading,
});
const TodoWeek = dynamic(() => import("../week/TodoWeek").then((mod) => mod.TodoWeek), {
  ssr: false,
  loading: ViewLoading,
});


/**
 * TodosView — the /todos page: one-off and repeating tasks that support your
 * habits. The List tab groups them by when they are due; Board sorts them by
 * status (To do / Doing / Done) and Week lays them out over this week.
 *
 * New todos are added from the one-line box at the top: just a title. Dates,
 * repeats, notes and links are set afterwards from the todo's Edit dialog.
 */
export function TodosView() {
  const { todos, habits, hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone, createTodo } = useStoreContext();
  const [editing, setEditing] = useState<Todo | null>(null);
  const [today, setToday] = useState(() => todayKey());
  const canAdd = canAddOpen(todos);

  useEffect(() => {
    clientLogger.info("Page viewed", { page: "todos" });
  }, []);

  // Roll "today" over at local midnight so the Week highlight and due labels move on.
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(() => setToday(todayKey()), midnight.getTime() - now.getTime());
    return () => clearTimeout(timer);
  }, [today]);


  return (
    <div className={styles.page}>
      <PageHeader
        title="Todos"
        subtitle="Small tasks that move your habits and identity forward."
      />
      <QuickAdd label="New todo title" disabled={!canAdd} onAdd={(title) => createTodo({ title })} />
      {!canAdd ? (
        <p className={styles.capNote} role="status">
          You have {MAX_OPEN_TODOS} open todos. Finish or delete one to add more.
        </p>
      ) : null}

      {/* With only old history left, keep the tabs so "Load older" stays reachable. */}
      {todos.length === 0 && !hasMoreDoneTodos ? (
        <Card>
          <EmptyState
            icon={<ListTodo strokeWidth={1.75} />}
            title="No todos yet"
          >
            Type a small task in the box above and press Enter. Open it later to add a date or link a habit.
          </EmptyState>
        </Card>
      ) : (
        <Tabs defaultValue="list">
          <TabList aria-label="Todo views">
            <Tab value="list">List</Tab>
            <Tab value="board">Board</Tab>
            <Tab value="week">Week</Tab>
          </TabList>
          <TabPanel value="list" className={styles.panel}>
            <TodoList
              todos={todos}
              today={today}
              habits={habits}
              onEdit={setEditing}
              olderDone={{ hasMore: hasMoreDoneTodos, loading: loadingOlderDoneTodos, onLoad: loadOlderDone }}
            />
          </TabPanel>
          <TabPanel value="board" className={styles.panel}>
            <TodoBoard todos={todos} today={today} habits={habits} onEdit={setEditing} />
          </TabPanel>
          <TabPanel value="week" className={styles.panel}>
            <TodoWeek todos={todos} today={today} habits={habits} onEdit={setEditing} />
          </TabPanel>
        </Tabs>
      )}

      {editing ? <TodoEditor todo={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
