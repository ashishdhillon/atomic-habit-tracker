import type { WeeklyReviewAnswers } from "@/lib/types";

/**
 * One question in the guided weekly review. The identity step stores its
 * multi-select in `identities` and uses `field` for an optional note.
 */
export interface ReviewStep {
  field: Exclude<keyof WeeklyReviewAnswers, "identities">;
  /** Short step name shown in the progress indicator. */
  title: string;
  /** The question itself — also the textarea's label. */
  question: string;
  hint: string;
}

/**
 * The guided review, in order: wins → friction & the smallest fix → the
 * identity to carry into next week. Each step maps 1:1 onto a stored
 * WeeklyReviewAnswers field, so saved reviews keep their shape.
 */
export const REVIEW_STEPS: readonly ReviewStep[] = [
  {
    field: "wentWell",
    title: "Wins",
    question: "What went well? Why?",
    hint: "Name a moment you're glad about and what made it work.",
  },
  {
    field: "smallestFix",
    title: "Friction",
    question: "What didn't? What's the smallest fix?",
    hint: "Pick one tiny adjustment for next week — make the cue obvious or the habit easier.",
  },
  {
    field: "identityVote",
    title: "Next week",
    question: "Who did I vote to become this week?",
    hint: "Pick the identities your habits voted for. The review is linked to them on your Identity page.",
  },
];

export const EMPTY_REVIEW: WeeklyReviewAnswers = { wentWell: "", smallestFix: "", identityVote: "", identities: [] };

/** Label for the optional free-text note under the identity multi-select. */
export const IDENTITY_NOTE_LABEL = "Anything to add? (optional)";

/** True iff any answer has text or at least one identity is selected. */
export function hasReviewText(review: WeeklyReviewAnswers): boolean {
  return (
    review.identities.length > 0 ||
    [review.wentWell, review.smallestFix, review.identityVote].some((value) => value.trim())
  );
}

/** True iff a step has been answered (the identity step counts selections too). */
export function isStepAnswered(review: WeeklyReviewAnswers, field: ReviewStep["field"]): boolean {
  return Boolean(review[field].trim()) || (field === "identityVote" && review.identities.length > 0);
}

/** Strip extra fields (weekStartKey, updatedAt) down to just the answers. */
export function toReviewAnswers(review: WeeklyReviewAnswers): WeeklyReviewAnswers {
  return {
    wentWell: review.wentWell,
    smallestFix: review.smallestFix,
    identityVote: review.identityVote,
    identities: [...review.identities],
  };
}

/**
 * First non-empty answer as a one-line plain-text preview of a past review.
 * Common markdown syntax (emphasis, headings, quotes, link targets) is
 * stripped so the preview reads as prose; the expanded view renders it fully.
 */
export function reviewPreview(review: WeeklyReviewAnswers): string {
  const source = review.wentWell || review.smallestFix || review.identityVote || review.identities.join(", ");
  if (!source.trim()) return "No notes saved yet.";
  return source
    .replace(/\]\([^)]*\)/g, "")
    .replace(/[*_`#>~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
