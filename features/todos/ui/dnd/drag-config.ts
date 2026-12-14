import { closestCorners, pointerWithin, type CollisionDetection } from "@dnd-kit/core";

/** Ids of whole-column drop zones start with this; card ids are plain todo ids. */
const COLUMN_PREFIX = "column:";

/**
 * Work out what a dragged card is over.
 *
 * With a mouse or finger we trust the pointer: whatever is directly under it
 * wins, and a card under the pointer beats the column around it so the card
 * lands at that exact spot. This stops the "flies back" effect, where the
 * nearest-corner maths picked a card in the old column even though the
 * pointer was clearly over the new one. A pointer outside every column is
 * over nothing, so letting go there cancels the move. The keyboard has no
 * pointer, so it falls back to the nearest corners.
 */
export const pointerFirstCollision: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCorners(args);
  const hits = pointerWithin(args);
  const cards = hits.filter((hit) => !String(hit.id).startsWith(COLUMN_PREFIX));
  return cards.length > 0 ? cards : hits;
};

/** A mouse drag starts after 6px of movement, so a plain click still opens menus and buttons. */
export const MOUSE_ACTIVATION = { distance: 6 } as const;

/**
 * A touch drag starts after a short press-and-hold, so a normal swipe still
 * scrolls the page instead of grabbing a card by accident.
 */
export const TOUCH_ACTIVATION = { delay: 200, tolerance: 6 } as const;
