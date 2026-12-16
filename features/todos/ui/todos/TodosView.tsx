"use client";

import { ListTodo } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Card, EmptyState, PageHeader, Skeleton, Tab, TabList, TabPanel, Tabs } from "@/components/ui";
import { canAddOpen, MAX_OPEN_TODOS } from "@/features/todos";
import { clientLogger } from "@/lib/logger-client";
import type { Todo } from "@/lib/types";

import { TodoEditor } from "../editor/TodoEditor";
import type { TodoFormState } from "../editor/todo-form";
import { QuickAdd } from "./QuickAdd";
import { TodoList } from "./TodoList";
import styles from "./TodosView.module.css";
import { useToday } from "./useToday";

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
  const { todos, habits, hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone, doneHistory, createTodo } = useStoreContext();
  const [editing, setEditing] = useState<Todo | null>(null);
  // The form of an edit whose save failed after the dialog closed, reopened for a retry.
  const [retryForm, setRetryForm] = useState<TodoFormState | undefined>(undefined);
  const todosRef = useRef(todos);
  useEffect(() => {
    todosRef.current = todos;
  }, [todos]);
  const openEditor = useCallback((todo: Todo) => {
    setRetryForm(undefined);
    setEditing(todo);
  }, []);
  const saveFailed = useCallback((todo: Todo, form: TodoFormState) => {
    // Nothing to retry once the todo itself is gone (deleted meanwhile).
    const latest = todosRef.current.find((item) => item.id === todo.id);
    if (!latest) return;
    setRetryForm(form);
    setEditing(latest);
  }, []);
  const today = useToday();
  const canAdd = canAddOpen(todos);

  useEffect(() => {
    clientLogger.info("Page viewed", { page: "todos" });
  }, []);


  return (
    <div className={styles.page}>
      <PageHeader
        title="Todos"
        subtitle="Small tasks that move your habits and identity forward."
      />
      <div className={styles.compose}>
        <QuickAdd label="New todo title" disabled={!canAdd} onAdd={(title, requestId) => createTodo({ title, requestId })} />
        {!canAdd ? (
          <p className={styles.capNote} role="status">
            You have {MAX_OPEN_TODOS} open todos. Finish or delete one to add more.
          </p>
        ) : null}
      </div>

      {/* With only old history left, keep the tabs so "Load older" stays reachable. */}
      {todos.length === 0 && !hasMoreDoneTodos && doneHistory.months.length === 0 ? (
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
              onEdit={openEditor}
              olderDone={{ hasMore: hasMoreDoneTodos, loading: loadingOlderDoneTodos, onLoad: loadOlderDone }}
              doneHistory={doneHistory}
            />
          </TabPanel>
          <TabPanel value="board" className={styles.panel}>
            <TodoBoard todos={todos} today={today} habits={habits} onEdit={openEditor} />
          </TabPanel>
          <TabPanel value="week" className={styles.panel}>
            <TodoWeek todos={todos} today={today} habits={habits} onEdit={openEditor} />
          </TabPanel>
        </Tabs>
      )}

      {editing ? (
        <TodoEditor
          key={`${editing.id}:${retryForm ? "retry" : "edit"}`}
          todo={editing}
          initialForm={retryForm}
          onClose={() => setEditing(null)}
          onSaveFailed={(form) => saveFailed(editing, form)}
        />
      ) : null}
    </div>
  );
}
