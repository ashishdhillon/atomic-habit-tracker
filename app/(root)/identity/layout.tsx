import type { ReactNode } from "react";

import { InsightsTabs } from "@/components/nav/SectionTabs";

/**
 * Identity route layout — renders the Insights hub tab row (Analytics | Hall of Fame | Identity) above the
 * page, because identity progress is part of the Insights section rather than a standalone page.
 */
export default function IdentityLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <InsightsTabs />
      {children}
    </>
  );
}
