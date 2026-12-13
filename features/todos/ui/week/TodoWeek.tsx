"use client";

import { useStoreContext } from "@/components/StoreProvider";
import { groupForWeek } from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { Habit, Todo } from "@/lib/types";

import { TodoDndColumns } from "../dnd/TodoDndColumns";

/** Column id of the "This week" lane (day columns use their YYYY-MM-DD date). */
export const WEEK_LANE_ID = "week";

interface TodoWeekProps {
  todos: Todo[];
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
}

/**
 * TodoWeek — the Week tab: a "This week" lane for todos you want to do some
 * time this week, then one column per day, Monday to Sunday. Dropping a todo
 * on a day gives it that due date; dropping it on the lane clears the date and
 * keeps it in this week. Loaded on demand by TodosView.
 */
export function TodoWeek({ todos, today, habits, onEdit }: TodoWeekProps) {
  const { moveTodo } = useStoreContext();
  const { weekStart, days, thisWeek } = groupForWeek(todos, today);
  const columns = [
    { id: WEEK_LANE_ID, title: "This week", caption: "no day yet", todos: thisWeek },
    ...days.map((day) => ({
      id: day.date,
      title: fmt.weekday(day.date),
      caption: fmt.short(day.date),
      label: `${fmt.weekday(day.date)} ${fmt.short(day.date)}`,
      current: day.date === today,
      todos: day.todos,
    })),
  ];

  const onMove = (todo: Todo, columnId: string, position: number) =>
    columnId === WEEK_LANE_ID
      ? moveTodo(todo.id, { dueDate: null, weekOf: weekStart, position })
      : moveTodo(todo.id, { dueDate: columnId, position });

  return (
    <TodoDndColumns
      label="Todo week"
      layout="week"
      columns={columns}
      today={today}
      habits={habits}
      onEdit={onEdit}
      onMove={onMove}
    />
  );
}
