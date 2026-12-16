## ADDED Requirements

### Requirement: Bounded per-user notification history

The system SHALL keep at most 50 notifications per user, delete notifications past their
expiry (14 days; achievements 30 days), and never return expired notifications.

#### Scenario: Cap prunes oldest
- **WHEN** a user has 50 notifications and a new one is generated
- **THEN** the oldest notification is deleted and the total stays 50

#### Scenario: Expired notifications are pruned
- **WHEN** a sync runs after a notification's `expiresAt`
- **THEN** that notification is deleted and is not shown

#### Scenario: Daily budget
- **WHEN** more than 10 reminders would be generated within 24 hours
- **THEN** only 10 new cards are created

### Requirement: Deduplicated, storm-free generation

Notifications SHALL be generated idempotently using a per-user unique dedup key, and sync
SHALL be throttled per user.

#### Scenario: Reload does not duplicate
- **WHEN** the user reloads the page repeatedly on the same day
- **THEN** each reminder appears at most once

#### Scenario: Repeated renders do not trigger sync
- **WHEN** client components re-render or the store updates
- **THEN** no additional sync request is made

#### Scenario: Concurrent tabs
- **WHEN** two requests sync the same user at once
- **THEN** the unique constraint prevents duplicate rows and neither request fails

### Requirement: Reminder kinds with page and action targets

Each notification SHALL be a short text card of kind pet care/play, habit due/missed, todo
count, achievement or journal, and SHALL carry an allow-listed route **and** action.

#### Scenario: Habit due card deep-links to the check-in action
- **WHEN** the user selects a "habit due" card
- **THEN** the app navigates to that habit's page and focuses its check-in control
- **AND** the card is marked read

#### Scenario: Pet care card opens the feed action
- **WHEN** the user selects a pet care card
- **THEN** the app navigates to `/pet` with the feed action opened

### Requirement: Stale destinations are handled gracefully

#### Scenario: Deleted target
- **WHEN** the user selects a card whose habit or pet no longer exists
- **THEN** the card states that the item no longer exists and offers dismiss, with no navigation to an error page

#### Scenario: Already-resolved target
- **WHEN** the user selects a card whose action is already done
- **THEN** the app navigates to the page without re-running the action and says it is already done

### Requirement: Users can delete notifications

Users SHALL be able to delete a single notification or clear all of them. A deleted
notification SHALL never be shown again and SHALL NOT be regenerated for the same dedup key.

#### Scenario: Delete one
- **WHEN** the user activates Delete on a card
- **THEN** the card disappears, focus moves to the next card or the empty state, and it is gone after reload

#### Scenario: Deleted reminder is not regenerated
- **WHEN** a sync runs on the same day after the user deleted a reminder
- **THEN** the reminder does not reappear

#### Scenario: Clear all
- **WHEN** the user activates Clear all
- **THEN** every notification is deleted and the empty state is shown

#### Scenario: Undo delete
- **WHEN** the user activates Undo within 5 seconds of deleting or clearing
- **THEN** the cards are restored, on the server too

#### Scenario: Dismiss a stale card
- **WHEN** the user dismisses a card whose target no longer exists
- **THEN** the card is hidden and is not recreated that day

#### Scenario: Delete fails
- **WHEN** the delete request fails
- **THEN** the card is restored and an error toast is shown

### Requirement: Cross-account isolation

#### Scenario: Another user's notification id
- **WHEN** a user marks read or deletes a notification id belonging to another user
- **THEN** nothing changes and no data about it is revealed

### Requirement: Accessible floating inbox

The inbox SHALL be a floating bottom-right button clear of safe areas, navigation and existing
actions, opening an anchored, scrollable bubble.

#### Scenario: Open and focus
- **WHEN** the user activates the button (labelled with the unread count)
- **THEN** the bubble opens, the background is dimmed, and focus moves into the bubble

#### Scenario: Close and return focus
- **WHEN** the user presses Escape, clicks away or activates the button again
- **THEN** the bubble closes, the dim is removed and focus returns to the button

#### Scenario: Small screen
- **WHEN** the viewport is 320 px wide
- **THEN** the bubble fits the viewport, scrolls internally and does not overlap the navigation

#### Scenario: Closed state stays readable
- **WHEN** the bubble is closed
- **THEN** only the button is rendered and the page is not dimmed

### Requirement: Empty and failed states

#### Scenario: Empty
- **WHEN** the user has no notifications
- **THEN** the bubble shows an "all caught up" message

#### Scenario: Failed load
- **WHEN** loading notifications fails
- **THEN** the bubble shows an error with a retry button and the rest of the app keeps working
