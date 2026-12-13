/**
 * Reflection feature — client-safe public API.
 *
 * Validation schemas for journal entries, weekly reviews, identity and lesson
 * progress. Database code lives behind `@/features/reflection/server` and
 * server actions behind `@/features/reflection/actions`.
 */

export { identityOptions } from "./model/identity-progress";
