# Data Model: Activity Registration

Existing tables from `src/db/schema.sql` are reused; `src/db/registration_schema.sql` (new, idempotent, run after `seed.sql`) adds only what UC-10..UC-14 need. No existing column is changed or dropped and existing rows keep their values.

## Reused tables

| Table | Used for |
|---|---|
| `Activity` | title, capacity (`> 0`), `registration_opens_at` / `registration_closes_at`, `status` (`draft`, `published`, `ongoing`, `completed`, `cancelled`) |
| `ActivitySchedule` | the activity's sessions (start, end, location) |
| `ActivityEligibility` | eligible faculties (no rows = every faculty) |
| `ActivityManage` | which managers may see/change an activity's registrations (BR-ACC-03) |
| `Student`, `User`, `Faculty` | eligibility (faculty), manager list columns (name, email, faculty, enrollment year) |
| `Registration` | one row per attempt; `registration_one_active_attempt` (unique on `(activity_id, user_id)` for `pending_approval`/`confirmed`/`waitlisted`) enforces BR-REG-03 |
| `Notification`, `NotificationDelivery` | promotion / manager-cancellation notices and the pending email intent, committed with the change |
| `AuditLog` | manager cancellations (`entity_type = 'Registration'`, before/after JSON) |

## Additions (`registration_schema.sql`)

| Change | Default | Rule |
|---|---|---|
| `Activity.waitlist_enabled BOOLEAN NOT NULL` | `FALSE` | BR-REG-18: off until a Manager enables it |
| `Activity.cancellation_deadline TIMESTAMPTZ NULL` | `NULL` = 72 h before the first session | BR-REG-19 |
| `Activity.min_sessions_required INT NULL` (`>= 1`) | `NULL` = no warning | BR-ACT-14, BR-REG-21 |
| `ActivitySchedule.capacity INT NULL` (`> 0`) | `NULL` = only the activity capacity applies | BR-REG-24 |
| table `RegistrationSession (registration_id, activity_id, schedule_id)` | — | BR-REG-09; composite FKs guarantee a session belongs to the registration's activity; rows cascade when a waiting entry is removed |
| sequence `registration_queue_seq` | starts after the largest existing `queue_sequence` | FIFO arrival order (BR-REG-07); `Registration.queue_sequence` is already globally unique |
| indexes `registration_activity_status`, `registration_user`, `registration_session_schedule` | — | counts per activity, "my registrations", per-session counts |
| backfill | — | existing active registrations get `RegistrationSession` rows for their activity's sessions |

## Registration state machine (BR-REG-20)

```text
(new) ──register, seat free──────────────▶ confirmed ──student cancel (before deadline)──▶ cancelled
  │                                           ▲  └────manager cancel (with reason, audited)──▶ cancelled
  └─register, full, waitlist offered─▶ waitlisted
                                          │  ├── seat released, first eligible in FIFO ──▶ confirmed (notified)
                                          │  └── student leaves / manager removes ──▶ (row deleted, no Cancelled status)
```

`pending_approval` and `rejected` exist in the schema for older data; this feature never creates them and shows them read-only.

## Derived values

- **Confirmed count** = `count(*) WHERE status = 'confirmed'`; free seats = `capacity − confirmed`.
- **Session confirmed count** = confirmed registrations with a `RegistrationSession` row for the session.
- **Queue position** = rank of `queue_sequence` among the activity's `waitlisted` rows (1-based).
- **Cancellation deadline** = `cancellation_deadline`, else first session start − 72 h, else `registration_closes_at`.
- **Registration state** (student view): `upcoming` (now < opens), `closed` (now ≥ closes or not published), `full` (open, no free seat), else `open`.

## Concurrency

Every write runs in one transaction that first locks the activity row (`SELECT … FROM "Activity" WHERE activity_id = $1 FOR UPDATE`). Capacity checks, duplicate checks, inserts, cancellations and FIFO promotion for one activity are therefore serialized (BR-REG-05, BR-REG-15); the unique index is the last line of defence against duplicates. A failed statement rolls the whole transaction back, so no partial registration is left (UC-10 A9).
