# UC-17 Notification API Contract

UC-17 endpoints are part of the `/api/v1` contract:

- `GET /api/v1/notifications`
- `GET /api/v1/notifications/unread-count`
- `PATCH /api/v1/notifications/{notificationId}/read`
- `POST /api/v1/notifications/{notificationId}/delivery/retry`

This feature contract must be mirrored in `docs/api/openapi.yaml` before implementation.

## GET /notifications

List the authenticated recipient's notifications.

**Query**
- `page` integer, default `1`
- `limit` integer, default `20`, bounded
- `unreadOnly` boolean, default `false`

**Success**
- `{ success: true, data: { items: Notification[], pagination: Pagination, unreadCount: number } }`
- newest notifications first
- cross-recipient items are never returned

**Errors**
- `401 UNAUTHORIZED`
- `403 FORBIDDEN` for unsupported role or disabled account

## GET /notifications/unread-count

Return the authenticated recipient's unread count.

**Success**
- `{ success: true, data: { unreadCount: number } }`

## PATCH /notifications/{notificationId}/read

Mark one owned notification as read after the recipient opens it.

**Success**
- `{ success: true, data: Notification }`
- repeat calls are idempotent

**Errors**
- `404 NOT_FOUND` for a missing notification or notification owned by another recipient
- `401 UNAUTHORIZED`

## POST /notifications/{notificationId}/delivery/retry

Retry an existing email delivery row for an owned notification.

**Success**
- `{ success: true, data: NotificationDelivery }`
- no second notification or delivery row is created

**Errors**
- `404 NOT_FOUND` for missing notification or cross-recipient access
- `409 DELIVERY_ALREADY_SENT` if the channel is already sent
- `409 EMAIL_RETRY_LIMIT_REACHED` if the configured retry limit is exhausted

## Notification schema

Required response fields:
- `notificationId`
- `recipientUserId`
- `type`
- `message`
- `createdAt`
- `readAt`
- nullable `activityId`
- nullable `announcementId`
- nullable `appealId`
- nullable `targetType`
- nullable `targetId`
- delivery summary for email

Never expose another recipient's name, email or notification list.
