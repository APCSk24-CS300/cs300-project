# Feature Specification: Notification Management

**Feature Branch**: `009-notification-management`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "Cho tinh nang Notification Management, chi lam theo UC-17 trong docs/management/requirements/use-case-specification.md"

**Source**: `docs/requirements/use-case-specifications.md` (UC-17), `docs/requirements/vision-document.md` (NFR-COM-05, NFR-REL-04, NFR-SCA-PHY-05, NFR-SEC-04)

**Scope boundary**: This specification covers only UC-17: receiving, presenting, reading and delivering activity notifications. It does not change the business actions that trigger notifications, announcement publication, request processing, registration, waiting-list promotion or participation verification.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Receive relevant notifications (Priority: P1) - UC-17

A signed-in Student or Activity Manager is notified only for events that affect them. The system presents a relevant in-app message and attempts email delivery for applicable events, while keeping unrelated private notifications out of their view.

**Why this priority**: Timely, relevant notification delivery is the core value of UC-17.

**Independent Test**: Trigger confirmed registration, waitlisted promotion, activity change, pre-activity reminder, request update or manager duty event; verify only the intended recipient receives the in-app notification and email attempt.

**Acceptance Scenarios**:

1. **Given** a relevant event occurs for a student or manager, **When** recipient rules identify one or more authorized recipients, **Then** the system creates an in-app notification for each intended recipient and attempts email delivery.
2. **Given** a confirmed activity is three days or less before it starts, **When** the reminder event runs, **Then** each Confirmed student receives the applicable reminder.
3. **Given** a request is assigned, updated, resubmitted or withdrawn, **When** the event occurs, **Then** the assigned authorized manager receives it.
4. **Given** a manager is responsible for participation verification, **When** the completion deadline approaches or expires, **Then** the manager receives a reminder or overdue notification as applicable.
5. **Given** an event affects no subscribed or affected recipient, **When** it is processed, **Then** no unrelated in-app notification is created.

### User Story 2 - Open notifications and related status (Priority: P1) - UC-17

A recipient opens the Notifications panel, reviews unread and read items, opens a notification and is taken to the related activity or status, and the viewed item is marked read.

**Why this priority**: Recipients must be able to find and act on the message.

**Independent Test**: Create unread notifications, open the panel, open one and verify the linked context opens and the item becomes read.

**Acceptance Scenarios**:

1. **Given** a signed-in recipient has notifications, **When** the Notifications panel opens, **Then** notifications are ordered by most recent first and show whether each is unread or read.
2. **Given** a recipient opens a notification with a valid related activity or status, **When** it is displayed, **Then** the panel shows the message and opens the corresponding authorized context.
3. **Given** a notification is opened, **When** the view is successful, **Then** the notification is marked read.
4. **Given** a recipient does not open a notification, **When** notification state is checked later, **Then** it remains unread.
5. **Given** a recipient has no notifications, **When** the panel opens, **Then** a meaningful empty state is displayed.

### User Story 3 - Handle unavailable links and delivery failures (Priority: P2) - UC-17

When an external email channel or destination context is unavailable, the system keeps in-app notifications usable and preserves the original business transaction.

**Why this priority**: Notification failure must not corrupt registrations, decisions or other already committed events.

**Independent Test**: Simulate email-service failure and an unavailable activity link; verify in-app creation and original business transactions remain intact.

**Acceptance Scenarios**:

1. **Given** email delivery is unavailable, **When** an in-app notification is created, **Then** the in-app notification remains available and email failure is reported or scheduled for retry independently.
2. **Given** in-app notification creation fails, **When** the source business event has committed, **Then** the source transaction is not reversed and the notification failure can be reported or retried.
3. **Given** a notification link points to an activity no longer visible to the recipient, **When** the recipient opens it, **Then** the system shows a safe unavailable state instead of private or deleted activity details.
4. **Given** a recipient opens the panel and retrieval fails, **When** the error is shown, **Then** the user receives a retryable message and no notification is incorrectly marked read.

## Edge Cases

- The recipient list must exclude users with no registration, follow, request ownership or authorized Manager assignment for the event.
- A three-day pre-activity reminder is created once when the activity enters the 72-hour window; it is not repeated by subsequent reminder jobs.
- A Waitlisted student who is promoted must receive the promotion notice even though they are no longer Waitlisted.
- An activity change or announcement must reach affected Confirmed or Waitlisted registrants and active followers, while excluding unrelated students.
- A user following and registered for the same activity must receive at most one notification for a single event.
- Email delivery failure must not mark the in-app notification unread; in-app content remains readable.
- Opening the Notifications panel must not reveal another recipient's private notifications.
- A notification link may become stale after activity cancellation, deletion or access changes.
- Delivery retries must be idempotent so a successfully delivered or already-created notification is not duplicated.
- Reminder timing must use the applicable Vietnam time and complete before the reminder window ends.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST identify notification recipients from registration status, active follows, request ownership, Manager assignment and authorized activity scope.
- **FR-002**: The system MUST create an in-app notification for each intended recipient for confirmed registration, waitlisted promotion, activity change, announcement, three-day or less pre-activity reminder, request submission or decision, Manager assignment or update, participation verification deadline or overdue status.
- **FR-003**: The system MUST NOT create private notifications for unrelated users.
- **FR-004**: Students MUST only read and change read state for their own notifications.
- **FR-005**: Activity Managers MUST only see Manager notifications that belong to their assigned scope.
- **FR-006**: The Notifications panel MUST distinguish unread notifications from read notifications and show the most recent notifications first.
- **FR-007**: Opening a notification MUST provide the related activity or status context and mark only that notification as read.
- **FR-008**: The system MUST keep an unread notification unread until its recipient opens it.
- **FR-009**: The system MUST attempt email delivery through the External Email Service for confirmed registration, waitlisted promotion, activity change or cancellation, published announcement, pre-activity reminder, request submission/decision, Manager request assignment/update and participation-verification deadline/overdue events.
- **FR-010**: Email delivery failure MUST NOT roll back or alter the business event that triggered the notification.
- **FR-011**: The system MUST report or retry email delivery failure independently from in-app notification availability. A pending email intent starts in `pending`, becomes `retrying` after a failed attempt, allows at most 3 attempts, becomes `sent` after success, and becomes `exhausted` only after all attempts fail or the external delivery deadline expires.
- **FR-012**: In-app notification creation failure MUST NOT corrupt or roll back the related committed business transaction and MUST be reportable or retryable.
- **FR-013**: If a notification link is no longer visible or the recipient lacks access, the system MUST show a safe unavailable state.
- **FR-014**: A recipient MUST see an explicit empty state when they have no notifications.
- **FR-015**: Notification retries and repeated event processing MUST prevent duplicate in-app notifications or duplicate recipient deliveries.
- **FR-016**: Notification data and delivery status MUST preserve an auditable event key, recipient identity, channel, creation timestamp, attempt timestamp, delivery outcome and latest error code/message where applicable; audit content MUST NOT expose another recipient's private notification data.
- **FR-017**: The Notifications panel MUST provide loading, empty, error and success states.
- **FR-018**: Notification controls and the panel MUST be usable with keyboard and assistive technology on narrow screens.
- **FR-019**: Notification dates and times MUST be shown in Vietnam time using a clear date and 24-hour time format.
- **FR-020**: Every notification screen MUST use the established shared layout, copy and state components.

### Role Visibility

| Role | UC-17 visibility |
|---|---|
| Student | Own in-app notifications, own read/unread state and authorized related activity/status links |
| Activity Manager | Own assigned or scope-authorized in-app notifications and duty-related links |
| University Administrator | No direct UC-17 inbox access beyond information already authorized by another role; no cross-student notification viewing |

### Key Entities

- **Notification**: A message delivered to a recipient, with event type, title/message, related activity or status, read state and creation time.
- **Notification Recipient**: The specific Student or Activity Manager selected for an event.
- **Notification Delivery**: Email or in-app delivery attempt with status, timestamps and retry/failure outcome.
- **External Email Service**: A supporting external channel for email delivery only; it is not part of the myHCMUS system boundary.
- **Related Activity / Status**: The authorized context a notification links to.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of representative trigger events create exactly one in-app notification for each distinct authorized recipient.
- **SC-002**: In an automated 1,000-recipient notification-wave test, at least 950 distinct intended recipients receive exactly one in-app notification, and no recipient outside the wave receives a notification.
- **SC-003**: 100% of simulated email-service failures leave the source business transaction unchanged and preserve the in-app notification.
- **SC-004**: 100% of stale or unauthorized notification links show a safe unavailable state instead of private details.
- **SC-005**: 100% of repeat or retry event processing produces no duplicate recipient notification.
- **SC-006**: At least 95% of representative recipients can open the Notifications panel, identify unread items and open their linked context on the first attempt.
- **SC-007**: Loading, empty, error and success states are present and covered by tests in the Notifications panel.

## Assumptions

- UC-17 is based on the authoritative use-case specification in `docs/requirements/use-case-specifications.md`.
- The account, registration, follow, request and Manager-assignment records needed to identify recipients already exist or are produced by their owning use cases.
- The External Email Service is unavailable by default in some environments and does not participate in business transaction commits.
- Notification delivery is best-effort for email; in-app notification availability is retained independently.
- Business actions that generate notifications remain owned by their own use cases. UC-17 consumes those events and manages notification delivery and presentation.
- The user has an authenticated account and is authorized through server-side role and scope checks.

## API Gaps

- UC-17 requires `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/{notificationId}/read` and `POST /notifications/{notificationId}/delivery/retry` in `docs/api/openapi.yaml`.
- UC-17 requires `Notification` and `NotificationDelivery` response schemas and paginated notification inbox responses in `docs/api/openapi.yaml`.
- The existing announcement notification retry endpoint is an activity-announcement source action and does not satisfy the complete UC-17 inbox, read-state or recipient-owned delivery retry contract.
