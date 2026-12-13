"use client";

import { Fingerprint } from "lucide-react";
import { useEffect, useMemo } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { PageHeader, Tab, TabList, TabPanel, Tabs } from "@/components/ui";
import { clientLogger } from "@/lib/logger-client";

import { CoreValues } from "./CoreValues";
import { IdentityProgress } from "./IdentityProgress";
import { IdentityStatement } from "./IdentityStatement";
import { VoteLedger } from "./VoteLedger";
import styles from "./IdentityView.module.css";

/**
 * IdentityView — the /identity page: who you want to be (statement and core
 * values) beside the evidence for it (every check-in is a vote for the
 * identity of its habit). A second "Progress" tab tracks each identity's
 * habits, weekly vote trend and the weekly reviews linked to it.
 */
export function IdentityView() {
  const { habits, identity, setIdentity, weeklyReviews, todos, olderTodoIdentityCounts, todoHistoryStart, streak } =
    useStoreContext();
  // Todos completed before the loaded ones still count towards each identity.
  const olderTodos = useMemo(
    () => ({ counts: olderTodoIdentityCounts, before: todoHistoryStart }),
    [olderTodoIdentityCounts, todoHistoryStart],
  );

  useEffect(() => {
    clientLogger.info("Page viewed", { page: "identity" });
  }, []);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Identity"
        subtitle="Every check-in is a vote for the person you're becoming."
        eyebrow={
          <span className={styles.eyebrow}>
            <Fingerprint size={14} strokeWidth={1.75} aria-hidden="true" />
            Who you&apos;re becoming
          </span>
        }
      />
      <Tabs defaultValue="overview">
        <TabList aria-label="Identity sections" className={styles.tabList}>
          <Tab value="overview">Overview</Tab>
          <Tab value="progress">Progress</Tab>
        </TabList>
        <TabPanel value="overview">
          <div className={styles.layout}>
            <div className={styles.column}>
              <IdentityStatement
                statement={identity.statement}
                onSave={(statement) => setIdentity({ ...identity, statement })}
              />
              <CoreValues values={identity.values} onChange={(values) => setIdentity({ ...identity, values })} />
            </div>
            <VoteLedger habits={habits} />
          </div>
        </TabPanel>
        <TabPanel value="progress">
          <IdentityProgress
            habits={habits}
            reviews={weeklyReviews}
            todos={todos}
            olderTodos={olderTodos}
            streak={streak}
          />
        </TabPanel>
      </Tabs>
    </div>
  );
}
