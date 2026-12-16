## ADDED Requirements

### Requirement: Every need has actionable guidance

The world status card SHALL show, for each of Hunger, Thirst, Energy, Fun, Social, Bladder,
Love and Hygiene, a short explanation of the need and the player action that helps it.
Hunger SHALL point to the existing Feed flow.

#### Scenario: Guidance is available for each meter
- **WHEN** the player opens the help for any need meter
- **THEN** it explains what the need means and names the action that restores it

#### Scenario: Hunger defers to feeding
- **WHEN** the player opens Hunger guidance
- **THEN** it points to Feed and uses the same value as the companion Fullness bar (#71)

### Requirement: Care actions are bounded and server-enforced

A care action SHALL apply only if the pet is alive, the per-pet daily limit for that action
is not reached, the world-day pool has the needed resource and the need is not full. Refusals
SHALL be discriminated results, not thrown errors.

#### Scenario: Successful care
- **WHEN** the player gives a thirsty, alive pet a drink with allowance and water remaining
- **THEN** Thirst rises, one allowance and one water are consumed, and the remaining counts are returned

#### Scenario: Daily limit reached
- **WHEN** the per-pet daily limit for that action is already used
- **THEN** the result is `{ ok: false, reason: 'limit' }` and nothing changes

#### Scenario: World resource depleted
- **WHEN** the world-day pool has no remaining resource for the action
- **THEN** the result is `{ ok: false, reason: 'depleted' }` and the UI shows when it resets

#### Scenario: Need already full
- **WHEN** the need is at its maximum
- **THEN** the result is `{ ok: false, reason: 'full' }` and no resource is consumed

#### Scenario: Duplicate or parallel submissions
- **WHEN** the same `requestId` is submitted twice, or two requests race for the last unit
- **THEN** at most one is applied and the other returns `duplicate` or `depleted`

#### Scenario: Insufficient points (if a shop is approved)
- **WHEN** a purchase costs more points than the player has
- **THEN** it is refused with reason `points` and no balance or item changes

#### Scenario: Dead pet
- **WHEN** a care action targets a dead pet
- **THEN** it is refused with reason `dead`

### Requirement: Remaining allowance and reset are visible

The UI SHALL show remaining per-action allowance and world resources, and when they reset.

#### Scenario: Allowance display
- **WHEN** the player views a pet's care actions
- **THEN** each action shows remaining uses today and a reset hint

### Requirement: Neglect has visible consequences and can be fatal

Care needs SHALL decay while the player is away. A need below the neglect threshold for the
neglect period SHALL show a visible warning and drain health via `simulatePet`; sustained
neglect MAY cause permanent death under existing rules. Autonomous behaviour SHALL continue.

#### Scenario: Inactivity
- **WHEN** the player returns after days without care
- **THEN** needs are simulated forward on read and neglected needs are flagged

#### Scenario: Neglect to death
- **WHEN** health reaches zero through neglect
- **THEN** the pet dies permanently with a precise `diedAt` and can be laid to rest or released

#### Scenario: Recovery
- **WHEN** the player cares for a neglected need above the threshold
- **THEN** neglect drain stops

### Requirement: Day rollover follows one time-zone policy

Care allowances and world pools SHALL reset on the same day key as the food economy.

#### Scenario: Rollover
- **WHEN** the day key changes
- **THEN** per-pet allowances reset and a new world-day pool is available

#### Scenario: Time-zone change does not create extra days
- **WHEN** the client submits a day key earlier than the latest stored or more than one day ahead of server time
- **THEN** the server rejects it and no new pool is created

### Requirement: Flight grants new resources only when eligible

Flying SHALL grant a fresh world pool only when the flight eligibility rule is met and no
resource-granting flight was already used today. Other flights SHALL change scenery only.

#### Scenario: Eligible flight
- **WHEN** an eligible player flies for the first time today
- **THEN** the new world has a fresh pool

#### Scenario: Ineligible flight
- **WHEN** the eligibility rule is not met
- **THEN** the flight changes scenery only and the UI explains why no resources were granted

#### Scenario: No farming through repeated travel
- **WHEN** the player flies again the same day, or flies back to a previous world
- **THEN** no resources are refilled and per-pet allowances are unchanged
