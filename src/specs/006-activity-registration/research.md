# Research: Activity Registration

## R1 — Where do activities come from while Activity Management (UC-18) is missing?

- **Decision**: real mode reads the seeded `Activity`, `ActivitySchedule`, `ActivityEligibility`, `ActivityManage` rows; mock mode uses deterministic MSW fixtures (`src/client/src/mocks/db/registration-store.ts`).
- **Rationale**: `seed_entities.sql` already inserts 100 activities with one session each, faculty eligibility and the seeded manager's assignments, so no backend mock is needed.
- **Alternative rejected**: a backend mock activity source behind a flag — duplicates data the database already has.

## R2 — Serializing capacity under concurrency

- **Decision**: lock the activity row (`FOR UPDATE`) at the start of every registration write; read committed isolation.
- **Rationale**: one lock per activity serializes seat counting, duplicates and FIFO promotion without retry loops (`SERIALIZABLE` would need retry handling on 40001). Activities are independent, so contention is limited to one activity.
- **Alternatives rejected**: `SERIALIZABLE` + retry (more code paths); a counter column (needs triggers to stay correct).

## R3 — Waiting-list order

- **Decision**: a dedicated sequence `registration_queue_seq` fills `Registration.queue_sequence` (already `UNIQUE`); position = rank among the activity's waiting rows.
- **Rationale**: arrival order is strict and gap-tolerant; leaving the list deletes the row and the ranks of others shift without rewriting them (BR-REG-13).

## R4 — Leaving a waiting list

- **Decision**: delete the waitlisted row (its `RegistrationSession` rows cascade).
- **Rationale**: BR-REG-20 says leaving "simply removes the entry without creating a Cancelled status"; a waitlisted row has no attendance, participation or appeal rows referencing it.

## R5 — Cancellation deadline without Activity Management

- **Decision**: new nullable `Activity.cancellation_deadline`; when null, 72 h before the first session (BR-REG-19); when the activity has no session, its registration close time. Manager cancellations are allowed until the last session ends.
- **Rationale**: matches the default rule and keeps existing rows valid.

## R6 — Schedule-conflict warning protocol

- **Decision**: 409 `SCHEDULE_CONFLICT` with one detail per overlap; the client resubmits with `acknowledgeConflicts: true`.
- **Rationale**: BR-REG-14 requires a warning before finalizing and lets the student proceed; a separate "preview" endpoint would duplicate every other check.

## R7 — Error envelope

- **Decision**: backend `ServiceResponse` with `payload.data.details[{ field, code, message }]` (as the hub, API-GAP-HUB-01).
- **Rationale**: the client's `ApiError` already keeps `details[].code`, so feature code can branch on registration codes without touching `api-client.ts`.

## R8 — Unlimited capacity and year eligibility

- **Decision**: out of scope (recorded as gaps). `Activity.capacity` is `NOT NULL CHECK (capacity > 0)` and there is no year-eligibility column; changing either belongs to the schema owner and Activity Management.
