## ADDED Requirements

### Requirement: Done todo detail rows are bounded by a retention cutoff

The system SHALL keep full done-todo rows only for todos completed on or after
`today - 90 days`, and SHALL compact older done todos into per-user monthly summaries,
so that primary storage, not only UI rows, is bounded.

#### Scenario: Exact cutoff
- **WHEN** compaction runs and a done todo was completed exactly on the cutoff day
- **THEN** it is kept; a todo completed the day before is compacted

#### Scenario: Large history is bounded
- **WHEN** a user has three years of daily recurring completions and compaction runs
- **THEN** remaining done rows are only those within the retention window
- **AND** summary rows number at most one per series per month beyond the cutoff

#### Scenario: Recent Done and Load older unchanged inside the window
- **WHEN** a user opens Done and pages with Load older within the window
- **THEN** results and order match today's behaviour with no duplicates or gaps

#### Scenario: Older history shown as summaries
- **WHEN** Load older reaches the cutoff
- **THEN** `hasMore` is false and monthly summary counts are shown instead

#### Scenario: Notice before cleanup
- **WHEN** a user has done todos older than the cutoff that are not yet compacted
- **THEN** Done shows a notice that they will be condensed, with a link to download a backup

### Requirement: Compaction preserves live data and totals

#### Scenario: Open recurring successor survives
- **WHEN** the done predecessor of an open recurring todo is compacted
- **THEN** the open successor is unchanged and can still be completed, generating its own successor

#### Scenario: Identity and habit totals preserved
- **WHEN** compaction runs
- **THEN** all-time identity and habit-linked done counts are identical before and after

#### Scenario: Reopen versus cleanup race
- **WHEN** a reopen and compaction touch the same todo concurrently
- **THEN** either the todo is reopened and not compacted, or it is compacted and reopen reports not found; never both or a lost count

### Requirement: Compaction is user-scoped, batched and idempotent

#### Scenario: Repeated run
- **WHEN** compaction runs twice for the same day
- **THEN** the second run changes nothing

#### Scenario: Interrupted run
- **WHEN** a run stops between batches and is restarted
- **THEN** final rows and summary counts equal those of an uninterrupted run

#### Scenario: Cross-user isolation
- **WHEN** compaction runs for user A
- **THEN** no row or summary of user B is read, changed or deleted
