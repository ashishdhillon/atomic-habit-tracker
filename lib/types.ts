/**
 * One atomic change to a habit stack: insert a habit before/after another,
 * remove a habit from its stack, or reorder a whole stack. Defined here in the
 * shared kernel so `lib/` never depends on a feature; the stacks feature's Zod
 * schema (`stackMutationSchema`) is checked against this type at compile time.
 */
export type StackMutationInput =
  | { kind: "insert"; habitId: string; position: "before" | "after"; targetId: string }
  | { kind: "remove"; habitId: string }
  | { kind: "reorder"; habitIds: string[] };

export interface CheckIn {
  done: boolean;
  mood?: number | null;
  journal?: string;
}

export interface Note {
  id: string;
  body: string;
  createdAt: string;
}

export interface Habit {
  id: string;
  name: string;
  emoji: string;
  cue: string;
  craving: string;
  response: string;
  reward: string;
  loopCue: string;
  loopCraving: string;
  loopResponse: string;
  loopReward: string;
  twoMin: string;
  identity: string;
  environment: string;
  schedule: string;
  time: string;
  stackNextId?: string | null;
  contract: string;
  contractPartners: string[];
  history: Record<string, boolean | CheckIn>;
  notes: Note[];
  createdAt: string;
}

export type HabitDraft = Partial<
  Omit<Habit, 'id' | 'history' | 'notes' | 'createdAt'>
> & {
  name: string;
  identity: string;
};

export interface JournalEntry {
  id: string;
  date: string;
  title: string;
  body: string;
  mood: string;
  tags: string[];
}

export interface Identity {
  statement: string;
  values: string[];
}

export interface ToastState {
  msg: string;
  sub?: string;
  id: number;
}

export interface StoreState {
  habits: Habit[];
  setHabits: (habits: Habit[]) => void;
  toggleHabit: (id: string, dateKey?: string, payload?: Partial<CheckIn> | null) => void;
  logCheckIn: (id: string, payload: Partial<CheckIn>, dateKey?: string) => void;
  /** `fromTodoId`: the recurring todo this habit replaces; it is removed once the habit is saved. */
  addHabit: (draft: HabitDraft, fromTodoId?: string) => void;
  updateHabit: (id: string, patch: Partial<Habit>) => void;
  applyStackMutation: (input: StackMutationInput) => Promise<void>;
  deleteHabit: (id: string) => void;
  journal: JournalEntry[];
  addJournal: (entry: Partial<JournalEntry>) => void;
  updateJournal: (id: string, patch: Partial<JournalEntry>) => void;
  identity: Identity;
  setIdentity: (identity: Identity) => void;
  weeklyReview: WeeklyReviewAnswers;
  weeklyReviews: WeeklyReview[];
  setWeeklyReview: (weekStartKey: string, answers: WeeklyReviewAnswers) => void;
  completedLessons: Set<number>;
  lessonMode: LessonMode;
  setLessonMode: (mode: LessonMode) => void;
  markLessonRead: (lessonId: number) => void;
  formationVerdicts: FormationVerdict[];
  saveFormationVerdict: (verdict: FormationVerdict) => void;
  preferences: UserPreferences;
  /** Saves optimistically; resolves `true` once the server has saved, `false` after a rollback. */
  setPreferences: (preferences: Partial<UserPreferences>) => Promise<boolean>;
  pets: Pet[];
  petFeedsUsedToday: number;
  adoptPet: (draft: PetDraft) => Promise<void>;
  feedPet: (petId: string, amount: number) => Promise<void>;
  buryPet: (petId: string) => Promise<void>;
  deletePet: (petId: string) => Promise<void>;
  /** Today's world supplies and per-pet care allowances. */
  petCareToday: PetCareDay;
  /** Do a care action (drink, rest, ...) for a pet, spending allowance and supplies. */
  carePet: (petId: string, action: string) => Promise<void>;
  /** Ask for today's supply flight; the scenery changes either way. */
  flyWorld: () => Promise<void>;
  /** The user's todos (open, plus recently done). */
  todos: Todo[];
  /**
   * Done todos NOT loaded in `todos`, counted per identity label. Starts as the
   * server's count of todos done before `todoHistoryStart`; each todo that
   * "Load older" brings in is taken off, so no todo is counted twice.
   */
  olderTodoIdentityCounts: Record<string, number>;
  /** Read-only: the first completion day the snapshot loaded, or null if unknown. */
  todoHistoryStart: string | null;
  /** True while older done todos may still be fetched with `loadOlderDone`. */
  hasMoreDoneTodos: boolean;
  /** True while a "Load older" request is in flight. */
  loadingOlderDoneTodos: boolean;
  /** Fetch the next page of older done todos and add them to `todos`. */
  loadOlderDone: () => Promise<void>;
  /** Read-only: done todos older than the retention window, as monthly totals. */
  doneHistory: DoneHistory;
  /**
   * Todo mutations (optimistic, see `features/todos/store.ts`). Each resolves
   * `true` once the server saved the change, `false` after a refusal or error
   * (the change is rolled back and a toast explains why).
   */
  createTodo: (draft: TodoDraft) => Promise<boolean>;
  updateTodo: (id: string, patch: TodoPatch) => Promise<boolean>;
  moveTodo: (id: string, move: TodoMove) => Promise<boolean>;
  /**
   * Board/Week placement: apply `move` (or none when the card stayed in its
   * column), then renumber the target column to `orderedIds`. When `after` is
   * given (a related edit already queued), nothing is saved and the cards go
   * back unless it succeeds.
   */
  placeTodo: (id: string, move: TodoMove | null, orderedIds: string[], after?: Promise<boolean>) => Promise<boolean>;
  completeTodo: (id: string) => Promise<boolean>;
  reopenTodo: (id: string, status?: "todo" | "doing") => Promise<boolean>;
  deleteTodo: (id: string) => Promise<boolean>;
  toast: ToastState | null;
  showToast: (msg: string, sub?: string) => void;
  streak: (habit: Habit) => number;
  longestStreak: (habit: Habit) => number;
  completionRate: (habit: Habit, days?: number) => number;
}

export type LessonMode = "sequential" | "random";
export type Theme = "light" | "dark";

export interface WeeklyReviewAnswers {
  wentWell: string;
  smallestFix: string;
  /** Optional free-text note on the identity step. */
  identityVote: string;
  /** Habit identity labels selected for this week; links the review to identity progress. */
  identities: string[];
}

export interface WeeklyReview extends WeeklyReviewAnswers {
  weekStartKey: string;
  /** When the review was first saved; it earns pet food on that UTC day only. */
  createdAt: string;
  updatedAt: string;
}

export interface FormationVerdict {
  habitId: string;
  score: number;
  reflection: string;
  formed: boolean;
  reviewedAt: string;
}

export interface UserPreferences {
  theme: Theme;
  accentHue: number;
  remindersEnabled: boolean;
  weeklyReviewNudge: boolean;
  accountabilityNudge: boolean;
  onboardingSeen: boolean;
  lessonMode: LessonMode;
  timezone: string;
}

/**
 * A persisted pet companion. Its *appearance* is never stored — only the genome
 * (`temperament` + `seed`), from which the sprite is always regenerated. The
 * remaining fields are the time-varying vital signs advanced by the simulation.
 * Timestamps are ISO strings so the snapshot is JSON-serialisable across the
 * server/client boundary; the client converts them to epoch ms to simulate.
 */
export interface Pet {
  id: string;
  name: string;
  temperament: string;
  seed: number;
  totalFeeds: number;
  satiety: number;
  health: number;
  bornAt: string;
  lastFedAt: string;
  lastSimAt: string;
  isAlive: boolean;
  diedAt: string | null;
  /** Care needs (thirst, energy, ...) exact at `careSimAt`; may be below 0 while neglected. */
  care?: Record<string, number>;
  careSimAt?: string;
}

/**
 * Pet care for one user day: the current world's supplies, supply flights
 * taken, habits completed (one unlocks a supply flight) and each pet's uses of
 * each care action (petId -> action -> count).
 */
export interface PetCareDay {
  pool: { water: number; soap: number; toys: number };
  flightsUsed: number;
  habitsDone: number;
  usage: Record<string, Record<string, number>>;
}

/** Draft used when adopting a new pet (the user picks a name + temperament). */
export interface PetDraft {
  name: string;
  temperament: string;
}

/** Where a todo sits in its workflow. "done" todos carry a `completedOn` day key. */
export type TodoStatus = "todo" | "doing" | "done";

/**
 * How a recurring todo (a "chore") repeats. Weekdays use JavaScript's
 * numbering: 0 = Sunday ... 6 = Saturday. Monthly days past the end of a short
 * month fall on that month's last day. "dates" is a hand-picked set of
 * calendar days (YYYY-MM-DD, sorted): the series ends after the last one.
 */
export type TodoRecurrence =
  | { kind: "daily" }
  | { kind: "weekly"; weekdays: number[] }
  | { kind: "monthly"; day: number }
  | { kind: "dates"; dates: string[] };

/**
 * A personal todo. Dates are `YYYY-MM-DD` day keys; `weekOf` is the Monday of
 * the week it is allocated to. Timestamps are ISO strings so the snapshot is
 * JSON-serialisable across the server/client boundary.
 */
export interface Todo {
  id: string;
  title: string;
  notes: string;
  status: TodoStatus;
  favorite: boolean;
  dueDate: string | null;
  weekOf: string | null;
  estimateMinutes: number | null;
  recurrence: TodoRecurrence | null;
  completedOn: string | null;
  /** The previous occurrence this one was generated from (recurring series only). */
  generatedFromId: string | null;
  habitIds: string[];
  identities: string[];
  position: number;
  createdAt: string;
  updatedAt: string;
}

/** What the todo editor sends to create a todo (mirrors the create contract's input). */
export interface TodoDraft {
  title: string;
  notes?: string;
  status?: "todo" | "doing";
  favorite?: boolean;
  dueDate?: string | null;
  weekOf?: string | null;
  estimateMinutes?: number | null;
  recurrence?: TodoRecurrence | null;
  habitIds?: string[];
  identities?: string[];
}

/** An edit: only the fields sent are changed. Status changes go through move/complete/reopen. */
export type TodoPatch = Partial<Omit<TodoDraft, "status">>;

/** A drag/drop or "Move to..." move: a new status, position, due date and/or week. */
export interface TodoMove {
  status?: TodoStatus;
  position?: number;
  dueDate?: string | null;
  weekOf?: string | null;
}

export interface StoreSnapshot {
  habits: Habit[];
  journal: JournalEntry[];
  identity: Identity;
  weeklyReview: WeeklyReviewAnswers;
  weeklyReviews?: WeeklyReview[];
  completedLessons: number[];
  formationVerdicts: FormationVerdict[];
  preferences: UserPreferences;
  pets?: Pet[];
  /**
   * Feeds spent across the whole ecosystem per day (shared food pool), for
   * each day the user's "today" could be. The browser reads its own day.
   */
  petFeedsUsedByDay?: Record<string, number>;
  /** Pet care status for each day the user's "today" could be (like `petFeedsUsedByDay`). */
  petCareByDay?: Record<string, PetCareDay>;
  /** Open todos plus todos completed in the last 30 days. Optional so older backups still parse. */
  todos?: Todo[];
  /**
   * Done todos completed before `todoHistoryStart`, counted per identity label,
   * so identity totals stay all-time even though old todos are not loaded.
   */
  olderTodoIdentityCounts?: Record<string, number>;
  /** The first completion day included in `todos`; older done todos are "history". */
  todoHistoryStart?: string;
  /** Whether any done todo is older than `todoHistoryStart` (more can be loaded). */
  hasOlderDoneTodos?: boolean;
  /** Monthly totals of summarised old done todos, and whether a cleanup is pending. */
  doneHistory?: DoneHistory;
}

/** Done todos summarised in one month (YYYY-MM) after their detail rows were removed. */
export interface DoneMonthSummary {
  month: string;
  count: number;
}

/**
 * Done todos older than the retention window (90 days) are condensed into
 * monthly totals. `cleanupPending` is true while some still await that, so the
 * UI can offer a backup first.
 */
export interface DoneHistory {
  months: DoneMonthSummary[];
  cleanupPending: boolean;
}
