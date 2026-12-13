"use client";

import { ListTodo, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Button, Card, EmptyState, PageHeader, Tab, TabList, TabPanel, Tabs } from "@/components/ui";
import { canAddOpen, MAX_OPEN_TODOS } from "@/features/todos";
import { todayKey } from "@/lib/helpers";
import { clientLogger } from "@/lib/logger-client";
import type { Todo } from "@/lib/types";

import { TodoEditor } from "../editor/TodoEditor";
import { TodoList } from "./TodoList";
import styles from "./TodosView.module.css";

/** Which todo the editor is open for: "new", an existing todo, or closed (null). */
type EditorTarget = "new" | Todo | null;

/**
 * TodosView — the /todos page: one-off and repeating tasks that support your
 * habits. The List tab groups them by when they are due.
 */
export function TodosView() {
  const { todos, habits } = useStoreContext();
  const [editing, setEditing] = useState<EditorTarget>(null);
  const today = todayKey();
  const canAdd = canAddOpen(todos);

  useEffect(() => {
    clientLogger.info("Page viewed", { page: "todos" });
  }, []);

  const addButton = (
    <Button variant="primary" icon={<Plus />} disabled={!canAdd} onClick={() => setEditing("new")}>
      New todo
    </Button>
  );

  return (
    <div className={styles.page}>
      <PageHeader
        title="Todos"
        subtitle="Small tasks that move your habits and identity forward."
        actions={addButton}
      />
      {!canAdd ? (
        <p className={styles.capNote} role="status">
          You have {MAX_OPEN_TODOS} open todos. Finish or delete one to add more.
        </p>
      ) : null}

      {todos.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListTodo strokeWidth={1.75} />}
            title="No todos yet"
            action={addButton}
          >
            Add a small task, link it to a habit, and tick it off when it&apos;s done.
          </EmptyState>
        </Card>
      ) : (
        <Tabs defaultValue="list">
          <TabList aria-label="Todo views">
            <Tab value="list">List</Tab>
          </TabList>
          <TabPanel value="list" className={styles.panel}>
            <TodoList todos={todos} today={today} habits={habits} onEdit={setEditing} />
          </TabPanel>
        </Tabs>
      )}

      {editing ? <TodoEditor todo={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
