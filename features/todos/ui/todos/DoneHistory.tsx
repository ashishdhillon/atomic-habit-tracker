import Link from "next/link";

import { DONE_RETENTION_DAYS } from "@/features/todos";
import type { DoneHistory as DoneHistoryData } from "@/lib/types";

import styles from "./DoneHistory.module.css";

const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2029-07" -> "July 2029" */
export function formatSummaryMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? month : monthLabel.format(date);
}

/**
 * The cleanup notice for old done todos. Done todos older than 90 days are
 * condensed into monthly totals, which drops their titles and notes, so the
 * user is pointed at the backup while some still await that.
 */
export function DoneCleanupNotice({ pending }: { pending: boolean }) {
  if (!pending) return null;
  return (
    <p className={styles.notice} role="note">
      Done todos older than {DONE_RETENTION_DAYS} days are condensed into monthly totals, so their titles and notes
      won’t be kept. <Link href="/settings#data">Download a backup</Link> to keep a full copy.
    </p>
  );
}

/**
 * The summarised months: done todos older than 90 days only exist as monthly
 * totals, shown after the last "Load older" page.
 */
export function EarlierDoneMonths({ months }: { months: DoneHistoryData["months"] }) {
  if (months.length === 0) return null;
  return (
    <section aria-labelledby="todos-earlier" className={styles.earlier}>
      <h3 id="todos-earlier" className={styles.heading}>
        Earlier (monthly totals)
      </h3>
      <ul className={styles.months}>
        {months.map(({ month, count }) => (
          <li key={month} className={styles.month}>
            <span>{formatSummaryMonth(month)}</span>
            <span className={styles.count}>{count} done</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
