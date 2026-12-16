/**
 * Notifications feature — client-safe public API: limits, kinds and the pure
 * reminder/target rules. Database code lives behind
 * `@/features/notifications/server`, server actions behind `/actions`.
 * Zod schemas (`/contracts`) are deliberately NOT re-exported here.
 */

export * from "./model/kinds";
export { buildCandidates, type RuleInput } from "./model/rules";
export { resolveTarget, targetHref, type TargetState, type TargetStatus } from "./model/targets";
export { localClock, type LocalClock } from "./model/clock";
