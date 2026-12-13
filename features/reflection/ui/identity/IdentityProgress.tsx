"use client";

import { TrendingUp } from "lucide-react";
import Link from "next/link";
import { useId, useMemo } from "react";

import { buttonClassName, Card, EmptyState } from "@/components/ui";
import { identityClaim } from "@/features/habits";
import { fmt, todayKey } from "@/lib/helpers";
import type { Habit, Todo, WeeklyReview } from "@/lib/types";

import {
  buildIdentityProgress,
  type IdentityProgress as Progress,
  type OlderTodoCounts,
} from "../../model/identity-progress";
import styles from "./IdentityProgress.module.css";

interface IdentityProgressProps {
  habits: Habit[];
  reviews: WeeklyReview[];
  /** All todos; only completed ones linked to an identity are counted. */
  todos?: readonly Todo[];
  /** Done todos older than the loaded ones, counted per identity by the server. */
  olderTodos?: OlderTodoCounts;
  streak: (habit: Habit) => number;
}

// A stable empty list, so the memo below doesn't recompute on every render.
const EMPTY_TODOS: readonly Todo[] = [];
const NO_OLDER_TODOS: OlderTodoCounts = { counts: {}, before: null };

const votesLabel = (votes: number) => `${votes} ${votes === 1 ? "vote" : "votes"}`;
const todosDoneLabel = (count: number) => `${count} ${count === 1 ? "todo" : "todos"} done`;

/** One identity's card: its habits, the 8-week vote trend, and linked reviews. */
function IdentityCard({ item, streak }: { item: Progress; streak: (habit: Habit) => number }) {
  const headingId = useId();
  const max = Math.max(1, ...item.weekly.map((week) => week.votes));

  return (
    <Card as="section" padding="lg" aria-labelledby={headingId} className={styles.card}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          {identityClaim(item.identity)}
        </h2>
        <div className={styles.stats}>
          <p className={styles.total}>
            <strong>{item.totalVotes}</strong> {item.totalVotes === 1 ? "vote" : "votes"}
          </p>
          {/* Todos done are shown beside, never added to, the identity's votes. */}
          <p className={styles.muted}>{todosDoneLabel(item.todosDone)}</p>
        </div>
      </div>

      <div className={styles.block}>
        <h3 className={styles.blockTitle}>Habits voting for this</h3>
        {item.habits.length === 0 ? (
          <p className={styles.muted}>No current habit votes for this identity.</p>
        ) : (
          <ul className={styles.habits} role="list">
            {item.habits.map(({ habit, votes }) => (
              <li key={habit.id} className={styles.habit}>
                <Link href={`/habits/${habit.id}`} className={styles.habitName}>
                  <span aria-hidden="true">{habit.emoji}</span> {habit.name}
                </Link>
                <span className={styles.muted}>
                  {streak(habit)}-day streak · {votesLabel(votes)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={styles.block}>
        <h3 className={styles.blockTitle}>Votes per week</h3>
        <ol className={styles.trend} aria-label="Votes per week, last 8 weeks">
          {item.weekly.map((week) => (
            <li key={week.weekStartKey} className={styles.week}>
              {/* Visible count and date so sighted touch/keyboard users can read each bar;
                  screen readers get the full sentence below instead. */}
              <span className={styles.weekCount} aria-hidden="true">
                {week.votes}
              </span>
              <span className={styles.bar}>
                <span
                  className={styles.barFill}
                  // Bar height is data-driven, so it is passed as a custom property.
                  style={{ ["--pct" as string]: `${Math.round((week.votes / max) * 100)}%` }}
                />
              </span>
              <span className={styles.weekLabel} aria-hidden="true">
                {fmt.short(week.weekStartKey)}
              </span>
              <span className={styles.srOnly}>
                Week of {fmt.short(week.weekStartKey)}: {votesLabel(week.votes)}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className={styles.block}>
        <h3 className={styles.blockTitle}>Weekly reviews</h3>
        {item.reviews.length === 0 ? (
          <p className={styles.muted}>No weekly review has picked this identity yet.</p>
        ) : (
          <ul className={styles.reviews} role="list">
            {item.reviews.map((review) => (
              <li key={review.weekStartKey}>
                <Link href="/review" className={styles.reviewLink}>
                  Week of {fmt.short(review.weekStartKey)}
                </Link>
                {review.identityVote ? <p className={styles.note}>{review.identityVote}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/**
 * IdentityProgress — the /identity "Progress" tab. For each identity the
 * user's habits vote for, it shows the habits (streak + votes), the vote
 * trend over the last 8 weeks, and the weekly reviews that selected it, so
 * identity development can be reviewed over time.
 */
export function IdentityProgress({ habits, reviews, todos = EMPTY_TODOS, olderTodos = NO_OLDER_TODOS, streak }: IdentityProgressProps) {
  const progress = useMemo(
    () => buildIdentityProgress(habits, reviews, todayKey(), 8, todos, olderTodos),
    [habits, reviews, todos, olderTodos],
  );

  if (progress.length === 0) {
    return (
      <Card>
        <EmptyState
          headingLevel={2}
          icon={<TrendingUp strokeWidth={1.75} />}
          title="No identities to track yet"
          action={
            <Link href="/habits/new" className={buttonClassName({ variant: "secondary" })}>
              Create a habit
            </Link>
          }
        >
          Every habit votes for an identity. Create one to start tracking how that identity develops.
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className={styles.list}>
      {progress.map((item) => (
        <IdentityCard key={item.identity} item={item} streak={streak} />
      ))}
    </div>
  );
}
