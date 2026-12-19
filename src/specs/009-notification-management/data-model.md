# Phase 1 Data Model: Notification Management

## Notification

Canonical recipient-visible notification record.

| Field | Type | Rules |
|---|---|---|
| `notificationId` | bigint identity | Unique primary key |
| `recipientUserId` | text | Existing user, required |
| `activityId` | text, nullable | Existing activity relation |
| `announcementId` | bigint, nullable | Existing announcement relation |
| `appealId` | bigint, nullable | Existing appeal relation |
| `eventKey` | text, nullable | Stable deduplication key for repeat/retry processing |
| `targetType` | text, nullable | Closed planned values: `activity`, `registration`, `waiting_list`, `request`, `appeal`, `participation_verification`, `announcement` |
| `targetId` | text, nullable | Stable identifier of the related status/context |
| `type` | text | Non-empty notification type code |
| `message` | text | Non-empty recipient-visible text |
| `createdAt` | timestamptz | Set at creation |
| `readAt` | timestamptz, nullable | Set only when recipient opens the notification |

**Rules**
- `recipientUserId` must equal the authenticated inbox owner for reads and read-state changes.
- `readAt` must be null or greater than or equal to `createdAt`.
- `(recipientUserId, eventKey)` is unique when `eventKey` is not null.
- Unread means `readAt IS NULL`.
- Email delivery is optional for a notification but, when applicable, has exactly one row per `(notificationId, channel)` and currently uses only `channel = 'email'`.

**Existing lifecycle**
- `pending` inbox record: created with `readAt = NULL`.
- `read`: set `readAt` once the recipient opens or accepts the notification context.
- `stale target`: notification remains readable, but the detail link must return a safe unavailable state.

## NotificationDelivery

One email delivery state per notification.

| Field | Type | Rules |
|---|---|---|
| `deliveryId` | bigint identity | Unique |
| `notificationId` | bigint | Required existing notification |
| `channel` | text | Currently `email` only |
| `status` | enum text | `pending`, `retrying`, `sent`, `exhausted` |
| `attemptCount` | integer | Non-negative |
| `lastError` | text, nullable | Required for `exhausted` |
| `sentAt` | timestamptz, nullable | Set only when status is `sent` |

**Rules**
- `(notificationId, channel)` is unique.
- Retry updates the existing row; it must never create a second notification or delivery row.
- Email outcome never changes the source business record or in-app read state.

## Relationships

- User 1 → many Notifications.
- Notification 1 → zero or one Delivery per email channel.
- Notification 0/1 → Activity.
- Notification 0/1 → ActivityAnnouncement.
- Notification 0/1 → Appeal.
- Notification 0/1 → generic target through `targetType` and `targetId`.

## Migration

Add `src/db/migrations/008_notification_management.sql`:
- add nullable `event_key`, `target_type`, `target_id`;
- add a unique partial index on `(recipient_user_id, event_key)` for non-null event keys;
- add indexes for recipient unread ordering and stale-target lookups.
- register migration in `schema_migrations` using the same transaction pattern as existing migrations.

Do not edit `src/db/schema.sql`, seed files or named-teammate database files.
