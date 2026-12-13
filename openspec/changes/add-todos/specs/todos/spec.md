# Spec Delta

## Purpose

Lets a signed-in user keep a bounded list of personal todos that support their habits and identities, organise them by date, week and status, and earn a small, capped reward for finishing them.

## ADDED Requirements

### Requirement: Create and edit a todo
The system SHALL let a signed-in user create and edit their own todos. A todo has:
- a required title of 1-120 characters, after trimming;
- optional notes of up to 2000 characters;
- a status of todo, doing or done, defaulting to todo;
- a favourite flag;
- an optional due date, week allocation and time estimate;
- optional recurrence;
- zero or more linked habits and identities.

#### Scenario: Create with a valid title
- **WHEN** the user submits a new todo titled "Lay out running kit"
- **THEN** the todo is saved with status todo and appears in their list

#### Scenario: Reject an invalid title or notes
- **WHEN** the user submits a blank title, a title over 120 characters, or notes over 2000 characters
- **THEN** the todo is not saved and the form explains the limit

#### Scenario: Edit notes and favourite
- **WHEN** the user adds notes to an existing todo and marks it as a favourite
- **THEN** the saved todo shows the notes and is listed among favourites

### Requirement: Todos are private to their owner
The system MUST scope every todo read and write to the signed-in user.

#### Scenario: Another user's todo
- **WHEN** a user tries to read, edit, move, complete or delete a todo they do not own
- **THEN** the system treats it as not found and changes nothing

#### Scenario: Signed-out access
- **WHEN** a signed-out visitor requests /todos or a todo mutation
- **THEN** they are redirected to sign in or rejected, and no todo data is returned

### Requirement: Cap open todos at 50
The system MUST NOT allow a user to have more than 50 open (not done) todos. The cap is enforced on the server.

#### Scenario: Creating the 51st open todo
- **WHEN** the user already has 50 open todos and creates another
- **THEN** the todo is not saved and the user is told the 50-open limit is reached

#### Scenario: Reopening at the cap
- **WHEN** the user has 50 open todos and moves a done todo back to todo or doing
- **THEN** the move is rejected with the same limit message

#### Scenario: Completing frees a slot
- **WHEN** the user completes one of 50 open non-recurring todos and then creates a new todo
- **THEN** the new todo is saved

### Requirement: Cap recurring todos at 10
The system MUST NOT allow more than 10 open recurring todos per user. These also count toward the 50-open cap.

#### Scenario: Eleventh recurring todo
- **WHEN** the user has 10 open recurring todos and creates or edits a todo to recur
- **THEN** the change is rejected and the user is told the 10-recurring limit is reached

### Requirement: Due dates and rescheduling
The system SHALL let the user set, change or clear a todo's due date. Rescheduling a todo means changing its due date. An open todo whose due date is before today SHALL be shown as overdue.

#### Scenario: Reschedule an overdue todo
- **WHEN** an open todo was due yesterday and the user moves it to tomorrow
- **THEN** it is no longer overdue and appears under Upcoming

### Requirement: Allocate a todo to a week
The system SHALL let the user allocate a todo to a calendar week, Monday to Sunday, without giving it a specific due date.

#### Scenario: Allocate to this week
- **WHEN** the user allocates an undated todo to the current week
- **THEN** it appears in the Week view's "This week" lane and not under any specific day

### Requirement: Time estimate
The system SHALL let the user record an optional time estimate, in whole minutes from 1 to 1440, and show it on the todo.

#### Scenario: Show an estimate
- **WHEN** the user sets a 25-minute estimate
- **THEN** the todo card shows "25 min"

### Requirement: Link todos to habits and identities
The system SHALL let a todo link to zero or more of the user's habits, and to zero or more identity labels taken from those habits. Each link is stored at most once.

#### Scenario: Link to two habits
- **WHEN** the user links a todo to habits "Read" and "Run"
- **THEN** the todo shows both habits, and each habit's detail page lists it under "Related todos"

#### Scenario: Linked habit deleted
- **WHEN** a linked habit is deleted
- **THEN** the todo remains and only that link is removed

#### Scenario: Habit owned by someone else
- **WHEN** a request links a todo to a habit the user does not own
- **THEN** the link is rejected

### Requirement: Recurring todos regenerate as chores
The system SHALL support recurrence: daily, weekly on chosen weekdays, or monthly on a day of the month. A recurring todo SHALL require a due date. Completing an occurrence SHALL create the next open occurrence, carrying over its title, notes, favourite flag, estimate, recurrence and links. Recurring todos SHALL NOT have streaks or cast identity votes.

#### Scenario: Complete a weekly todo
- **WHEN** a todo recurring every Monday and due this Monday is completed
- **THEN** it is marked done and a new open occurrence is due next Monday

#### Scenario: Monthly on a short month
- **WHEN** a todo recurring monthly on the 31st is completed in January
- **THEN** the next occurrence is due on the last day of February

#### Scenario: Reopen a completed occurrence
- **WHEN** the user reopens a completed recurring occurrence whose generated next occurrence is still open
- **THEN** the generated occurrence is removed, so the series has one open occurrence

### Requirement: Turn a recurring todo into a habit
The system SHALL offer "Turn into habit" on a recurring todo. It opens habit creation pre-filled from the todo. On successful creation the source todo is removed. The existing active-habit cap still applies.

#### Scenario: Promote under the habit cap
- **WHEN** the user has 2 active habits and turns a recurring todo into a habit
- **THEN** a new habit is created from the todo and the recurring todo is removed

#### Scenario: Promote at the habit cap
- **WHEN** the user already has 3 active habits and chooses "Turn into habit"
- **THEN** no habit is created, the todo is unchanged, and the user sees the habit-cap message

### Requirement: Todos earn capped pet food
The system SHALL award 1 pet food for each todo completed today, capped at 3 food per day. This is added to the existing daily food pool. Reopening a todo completed today SHALL withdraw its food if that food is still counted.

#### Scenario: Under the daily cap
- **WHEN** the user completes 2 todos today
- **THEN** today's earned food includes 2 food from todos

#### Scenario: Over the daily cap
- **WHEN** the user completes 5 todos today
- **THEN** today's earned food includes exactly 3 food from todos

### Requirement: Identity progress shows todos done
The system SHALL show, on each identity's card in the identity Progress view, the number of completed todos linked to that identity. This count is separate from habit votes and SHALL NOT change the vote counts.

#### Scenario: Linked todos done
- **WHEN** two completed todos are linked to identity "a runner"
- **THEN** the "I am a runner" progress card shows "2 todos done" and its vote total is unchanged

### Requirement: List view
The system SHALL provide a List view on /todos that groups open todos in this order:
1. Favourites
2. Overdue
3. Today
4. Upcoming
5. No date

Completed todos SHALL be available in a separate Done section.

#### Scenario: Favourite overdue todo
- **WHEN** a todo is both a favourite and overdue
- **THEN** it is shown once, in Favourites, marked as overdue

### Requirement: Board view
The system SHALL provide a Board view with To do, Doing and Done columns. Moving a card between columns SHALL change its status.

#### Scenario: Move to Doing
- **WHEN** the user moves a card from To do to Doing
- **THEN** the todo's status is saved as doing

### Requirement: Week view
The system SHALL provide a Week view of the current Monday-Sunday week with one column per day and a "This week" lane for allocated undated todos. Moving a card to a day SHALL set its due date to that day.

#### Scenario: Drag to Thursday
- **WHEN** the user moves a card into the Thursday column
- **THEN** its due date becomes this week's Thursday

### Requirement: Moving cards is accessible
Every move available by drag and drop SHALL also be available through a "Move to..." menu and by keyboard, and SHALL be announced to assistive technology. Animations SHALL honour reduced-motion preferences.

#### Scenario: Keyboard move
- **WHEN** a keyboard user opens "Move to..." on a card and chooses Done
- **THEN** the todo is completed and a status message announces the move

### Requirement: Todos are included in backups
The system SHALL include todos, with their habit and identity links, in backup export, and SHALL restore them on import. A backup that has no todos SHALL still import.

#### Scenario: Import an older backup
- **WHEN** the user imports a backup created before todos existed
- **THEN** the import succeeds and existing todos are unchanged

#### Scenario: Round trip
- **WHEN** the user exports a backup and imports it into an empty account
- **THEN** the todos, statuses, due dates, recurrence and links match the original
