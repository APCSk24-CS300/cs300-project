# Phase 0 Research: Notification Management

## Decision: Reuse existing notification tables

**Decision**: Keep `Notification` and `NotificationDelivery` as the canonical persistence model and add only UC-17-specific fields needed for generic targets and idempotency.

**Rationale**: Both tables already exist, seed data uses them, and announcement notices already queue notification plus pending email delivery. Reusing them avoids divergent notification stores.

**Alternatives considered**:
- Create separate inbox tables: rejected because it duplicates recipient/read/delivery state already modeled.
- Put UC-17 entirely in client state: rejected because notifications must survive reloads and remain server-authorized.

## Decision: Paginated inbox with explicit read endpoint

**Decision**: Add `GET /notifications` for the own inbox and `PATCH /notifications/{notificationId}/read` to mark one item read. Add a delivery retry endpoint for pending/retrying/exhausted email delivery.

**Rationale**: This maps the UC-17 receive, open and read flows while keeping mutations authorized and retry behavior idempotent.

**Alternatives considered**:
- Mark read while loading the inbox: rejected because it would remove unread state before the recipient actually opens a notification.
- Mark-all-read: not required by UC-17 and would add scope not requested.

## Decision: Generic notification target

**Decision**: Add nullable `target_type` and `target_id` fields and use `event_key` for idempotent deduplication. Existing `activity_id`, `announcement_id` and `appeal_id` remain valid convenience relations.

**Rationale**: UC-17 covers registration, waiting-list, request, verification and reminder events that do not all fit existing foreign-key columns.

**Alternatives considered**:
- Add a foreign key for every source entity: rejected because it creates tight coupling to unrelated functional groups.
- Keep only free-text message and activity ID: rejected because stale-link authorization and retry deduplication need a stable target key.

## Decision: Separate in-app and external email failures

**Decision**: Notification creation commits with the source business event and creates a pending email row only as an independent delivery intent. Email retry updates one existing `NotificationDelivery` row and never rolls back the notification or source event.

**Rationale**: Matches UC-17 A3/A4 and NFR-REL-04.

**Alternatives considered**:
- Synchronous email dispatch inside business transactions: rejected because external latency and failure can block or partially affect source events.
- Delete the email intent after failure: rejected because exhausted/retry state must remain auditable.

**Resolved delivery semantics**: Send email for registration, promotion, activity, announcement, request, reminder and verification-duty event classes; keep the in-app row independently available. Use 3 maximum attempts, transition pending/retrying to sent or exhausted, and expose retry only for an owned notification with an unsent delivery row.

## Decision: Vietnam time presentation

**Decision**: Store timestamps as `TIMESTAMPTZ`; API responses serialize ISO 8601 UTC offsets, and the client formats them for Asia/Ho_Chi_Minh using `dd/MM/yyyy` and 24-hour time.

**Rationale**: Preserves a timezone-safe database value and consistent existing user-facing formatting.

**Alternatives considered**:
- Store local text timestamps: rejected because timezone conversion and date calculations become unreliable.

## Decision: Batch delivery and retry

**Decision**: Source features queue recipients in one batch and insert distinct notifications/delivery intents transactionally where supported. Retry jobs process existing pending/retrying rows rather than re-creating notifications.

**Rationale**: Prevents duplicate recipient records, supports 1,000-recipient waves, and decouples external email availability.

**Alternatives considered**:
- One email or database call per recipient: rejected as unnecessarily slow for large waves.
