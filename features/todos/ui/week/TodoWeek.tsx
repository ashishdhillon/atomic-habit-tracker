"use client";

import { useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { groupForWeek, moveScheduledDay, passesOpenDay } from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { Habit, Todo } from "@/lib/types";

import { TodoDndColumns } from "../dnd/TodoDndColumns";
import { DayPicker } from "./DayPicker";

/** Column id of the Unscheduled row (day columns use their YYYY-MM-DD date). */
export const UNSCHEDULED_ID = "unscheduled";

interface TodoWeekProps {
  todos: Todo[];
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
}

/**
 * TodoWeek — the Week tab: one column per day, Monday to Sunday, with an
 * Unscheduled row underneath holding every open todo that has no date yet.
 *
 * - Drag a todo onto a day to give it that due date; drag it back onto
 *   Unscheduled to clear the date.
 * - "Add todo" on a day opens the DayPicker to tick existing todos onto that
 *   day (a todo can be ticked on several days) or type a new one.
 * - Days where a repeating todo comes back show a dashed preview.
 *
 * Loaded on demand by TodosView.
 */
export function TodoWeek({ todos, today, habits, onEdit }: TodoWeekProps) {
  const { placeTodo, updateTodo, showToast } = useStoreContext();
  const [pickingDay, setPickingDay] = useState<string | null>(null);
  const { days, unscheduled } = groupForWeek(todos, today);
  const columns = days.map((day) => ({
    id: day.date,
    title: fmt.weekday(day.date),
    caption: fmt.short(day.date),
    label: `${fmt.weekday(day.date)} ${fmt.short(day.date)}`,
    current: day.date === today,
    todos: day.todos,
    upcoming: day.upcoming,
  }));
  const footer = {
    id: UNSCHEDULED_ID,
    title: "Unscheduled",
    caption: "drag onto a day",
    todos: unscheduled,
    wide: true,
    emptyText: "Everything has a date. Drop a todo here to clear its date.",
  };

  // A card that stays in its column is only reordered; otherwise its date changes too.
  // A "specific days" todo swaps just the dragged day, so the rest of its series stays.
  // A done card is history: its open successor carries the series, so it just takes the new date.
  const onMove = async (todo: Todo, drop: { columnId: string; orderedIds: string[]; changedColumn: boolean }) => {
    const dueDate = drop.columnId === UNSCHEDULED_ID ? null : drop.columnId;
    const series = drop.changedColumn && dueDate && todo.status !== "done";
    if (series && passesOpenDay(todo, dueDate)) {
      // Jumping over another unfinished day would land the card on that day instead.
      showToast("Can't move past another planned day", "Take that day off first, or move this one a day at a time.");
      return false;
    }
    const seriesMove = series ? moveScheduledDay(todo, dueDate) : null;
    if (seriesMove) {
      // Both are queued right now, in this order, so the placement saves after the date
      // change and a quick reorder made while it saves is never overwritten by this one.
      // The placement is gated on the edit: if the date change fails, the order is not saved.
      const saving = updateTodo(todo.id, seriesMove);
      return placeTodo(todo.id, null, drop.orderedIds, saving);
    }
    return placeTodo(todo.id, drop.changedColumn ? { dueDate } : null, drop.orderedIds);
  };

  return (
    <>
      <TodoDndColumns
        label="Todo week"
        layout="week"
        columns={columns}
        footer={footer}
        today={today}
        habits={habits}
        onEdit={onEdit}
        onMove={onMove}
        onPick={setPickingDay}
      />
      {pickingDay ? <DayPicker day={pickingDay} onClose={() => setPickingDay(null)} /> : null}
    </>
  );
}
