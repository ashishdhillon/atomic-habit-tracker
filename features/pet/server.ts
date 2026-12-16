import "server-only";

/**
 * Pet feature — server-only public API.
 *
 * Database access for the pet ecosystem: listing/adopting/feeding/burying/
 * releasing pets, the shared daily food pool, and care actions with their
 * daily world supplies and supply flights. Server code only; guarded by
 * `server-only`.
 */

export * from "./server/care.repository";
export * from "./server/food.repository";
export * from "./server/pets.repository";
