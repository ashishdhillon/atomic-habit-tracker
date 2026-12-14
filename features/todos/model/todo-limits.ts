/**
 * Todo field limits, shared by the Zod contracts (server) and the todo
 * editor (client), so both show the same numbers. Kept free of Zod on purpose.
 */

/** Longest allowed todo title, in characters. */
export const TITLE_MAX = 120;
/** Longest allowed notes, in characters. */
export const NOTES_MAX = 2000;
/** Largest time estimate, in minutes (one day). */
export const ESTIMATE_MAX_MINUTES = 1440;
/** Most calendar days one "specific days" todo can be scheduled on (about two months). */
export const SCHEDULE_DATES_MAX = 62;
