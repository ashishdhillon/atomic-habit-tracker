import { Suspense } from "react";

import { NewHabitWizard } from "@/features/habits/ui";

/**
 * /habits/new — the create-habit wizard. UI lives in features/habits/ui.
 * The wizard reads `?fromTodo=<id>` (from a todo's "Turn into habit"), so it
 * sits in a Suspense boundary as Next.js requires for `useSearchParams`.
 */
export default function NewHabitPage() {
  return (
    <Suspense>
      <NewHabitWizard />
    </Suspense>
  );
}