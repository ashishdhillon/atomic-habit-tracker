import type { Announcements, DragEndEvent } from "@dnd-kit/core";

/** Where a drag is hovering: the card or column id under the pointer, and the column it belongs to. */
export interface DropOverTarget {
  id: string;
  columnId: string;
}

/** Read the hovered card or column from a dnd-kit `over`, or null when over nothing we know. */
export function overOf(over: DragEndEvent["over"]): DropOverTarget | null {
  const columnId = over?.data.current?.columnId;
  return over && typeof columnId === "string" ? { id: String(over.id), columnId } : null;
}

/** Spoken once when keyboard or screen-reader users focus a card, so they know how to move it. */
export const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "To pick up a todo, press Space or Enter. Use the arrow keys to move it between columns, " +
    "press Space or Enter again to drop it, or Escape to cancel. You can also use the Move to menu.",
};

/**
 * The messages read aloud while a card is dragged, so screen-reader users hear
 * which todo they picked up, which column it is over and where it landed.
 */
export function dragAnnouncements(
  titleOf: (id: string | number) => string,
  columnTitle: (columnId: string) => string,
): Announcements {
  return {
    onDragStart: ({ active }) => `Picked up "${titleOf(active.id)}".`,
    onDragOver: ({ active, over }) => {
      const target = overOf(over);
      // Over its own starting spot: keep the "Picked up" message instead.
      if (!target || target.id === String(active.id)) return undefined;
      return `"${titleOf(active.id)}" is over ${columnTitle(target.columnId)}.`;
    },
    onDragEnd: ({ active, over }) => {
      const target = overOf(over);
      return target
        ? `Dropped "${titleOf(active.id)}" in ${columnTitle(target.columnId)}.`
        : `"${titleOf(active.id)}" was dropped outside the columns.`;
    },
    onDragCancel: ({ active }) => `Moving "${titleOf(active.id)}" was cancelled.`,
  };
}
