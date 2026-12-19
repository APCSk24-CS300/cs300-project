# Feature Specification: Activity Registration

**Feature Branch**: `feat/activity-registration`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Activity Registration (UC-10 to UC-14, Core priority): students register for activities, cancel registrations, track their registration status and join waiting lists; Activity Managers inspect and manage registrations of their activities. Capacity limits, registration deadlines, duplicate prevention and role checks."

**Sources**: `docs/requirements/use-case-specifications.md` (UC-10..UC-14), `docs/requirements/use-case-model.md` (§4 Activity Registration Management, UC-13 `extend` UC-10), `docs/analysis-and-design/business-rules.md` (BR-REG-01..26, BR-ACT-02/05/07/13/14, BR-ACC-03), `docs/analysis-and-design/activity_register/activity_register_feat_spec.md`, `src/db/schema.sql` (`Activity`, `ActivitySchedule`, `ActivityEligibility`, `ActivityManage`, `Registration`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Register for an activity (Priority: P1) — UC-10

A signed-in student opens the list of activities that are open for registration, opens one, reads its schedule, eligibility, capacity, registration window and cancellation deadline, selects sessions when the activity has more than one, and confirms. The system checks everything and records a **Confirmed** registration immediately, without Manager approval.

**Why this priority**: Registration is the core of the feature; every other story depends on registrations existing.

**Independent Test**: Sign in as a student, open an open activity with free seats, register, and see the Confirmed status on the activity page.

**Acceptance Scenarios**:

1. **Given** a published activity whose registration window is open, which has free seats and for which the student is eligible, **When** the student confirms registration, **Then** a Confirmed registration is recorded, the free-seat count drops by one and the page shows "Confirmed".
2. **Given** the registration window has not opened or has closed, or the activity is not published, **When** the student tries to register, **Then** nothing is recorded and the system explains that registration is closed (A2).
3. **Given** the activity is limited to faculties that do not include the student's faculty, **When** the student tries to register, **Then** nothing is recorded and the restriction is explained (A3).
4. **Given** the student already has a Confirmed or Waitlisted entry for the activity, **When** they try again, **Then** no duplicate is created and the existing state is shown (A4).
5. **Given** the activity is full, **When** the student tries to register, **Then** nothing is recorded; if the activity has exactly one session and its waiting list is enabled, the student is offered **Join Waiting List** (A5 → US4), otherwise the activity is shown as full.
6. **Given** one of the student's Confirmed activities overlaps a selected session, **When** the student confirms, **Then** the system warns about the conflict and the student may continue or cancel (A6); continuing records the registration.
7. **Given** two students compete for the last seat, **When** both confirm at the same time, **Then** exactly one is Confirmed and the other is told the activity is full (A7, A8).
8. **Given** an activity with several sessions, **When** the student selects none, **Then** the attempt is rejected and at least one selection is required (A11); **When** they select fewer than the minimum required for training-score credit, **Then** they are warned but may still register (A12).
9. **Given** a selected session does not belong to the activity (A13) or has reached its own capacity (A14), **When** the student confirms, **Then** the attempt is rejected and the available sessions are shown.

---

### User Story 2 - Track registration status (Priority: P1) — UC-12

The student opens **My Registrations** and sees every activity they registered for or are waiting for, with the latest status, the selected sessions, the cancellation deadline, the waiting-list position and the actions available now.

**Why this priority**: Students must be able to see the result of registering and what they can still do (BR-REG-16).

**Independent Test**: With one Confirmed and one Waitlisted registration seeded, open My Registrations and check both are listed with their status, position and deadline.

**Acceptance Scenarios**:

1. **Given** the student has registrations, **When** they open My Registrations, **Then** each activity is listed once per attempt with its current status (Confirmed, Waitlisted, Cancelled; legacy Pending approval and Rejected rows are shown read-only).
2. **Given** the student has no registrations, **When** they open the page, **Then** an empty state offers a link to the open activities (A1).
3. **Given** retrieval fails, **When** the page loads, **Then** a retryable error is shown (A4).
4. **Given** a registration belongs to another student, **When** its details are requested, **Then** access is denied (A5).
5. **Given** a Waitlisted entry was promoted, **When** the page is refreshed, **Then** it shows Confirmed (A3).

---

### User Story 3 - Cancel a registration (Priority: P2) — UC-11

From My Registrations the student cancels a Confirmed registration before the cancellation deadline after confirming in a dialog. The seat is released and, when the activity has an enabled waiting list, the first eligible waiting student is promoted automatically.

**Why this priority**: Needed to release seats and keep the waiting list moving; depends on US1/US2.

**Independent Test**: Cancel a Confirmed registration before its deadline; the status becomes Cancelled and the free-seat count increases (or the first waiting student becomes Confirmed).

**Acceptance Scenarios**:

1. **Given** a Confirmed registration before its cancellation deadline, **When** the student confirms cancellation, **Then** it becomes Cancelled and the seat is released.
2. **Given** the student dismisses the confirmation dialog, **Then** nothing changes (A1).
3. **Given** the cancellation deadline has passed or the status is not cancellable, **Then** the system explains why and keeps the registration (A2).
4. **Given** the registration was already cancelled by another action, **Then** the current status is shown (A3).
5. **Given** another student's registration, **Then** cancellation is denied (A4).
6. **Given** the activity has an enabled waiting list with entries, **When** a seat is released, **Then** the earliest eligible waiting entry (strict FIFO) becomes Confirmed, receives a notification, and no entry is promoted twice (A7, BR-REG-07/08).
7. **Given** nobody is waiting, **Then** the released seat stays available (A6).

---

### User Story 4 - Join or leave a waiting list (Priority: P2) — UC-13

When a single-session activity with an enabled waiting list is full, the student may join its FIFO waiting list and later leave it.

**Why this priority**: Extends registration for popular activities (NFR-REL-02); only applies to some activities.

**Independent Test**: Fill a single-session, waitlist-enabled activity; a further student joins the list and sees "Waitlisted, position 1"; leaving removes the entry.

**Acceptance Scenarios**:

1. **Given** a full, single-session activity whose waiting list is enabled, **When** the student chooses Join Waiting List, **Then** a Waitlisted entry with the next FIFO position is recorded.
2. **Given** the waiting list is disabled or the activity has several sessions, **Then** Join Waiting List is not offered and a direct request is rejected (A9, BR-REG-26).
3. **Given** a seat is actually free when the student asks to join, **Then** the student is Confirmed instead of waitlisted (A5).
4. **Given** the student is already registered or waiting, **Then** the existing state is shown without a duplicate (A4).
5. **Given** a Waitlisted entry, **When** the student leaves the list, **Then** the entry is removed without creating a Cancelled registration and without changing other entries' order (A7, BR-REG-13/20).

---

### User Story 5 - Manage activity registrations (Priority: P3) — UC-14

An Activity Manager opens Registration Management, selects one of the activities they are assigned to, sees Confirmed / Waitlisted / Cancelled registrations with counts and capacity, filters by status, faculty and enrollment year, searches by name, email or student ID, and may cancel a registration with a reason, which is audited.

**Why this priority**: Staff oversight; students can register without it.

**Independent Test**: Sign in as a manager assigned to an activity with registrations, filter the list, cancel one with a reason and see counts update and an audit entry recorded.

**Acceptance Scenarios**:

1. **Given** a manager assigned to activities, **When** they open Registration Management, **Then** only their activities are listed with Confirmed / Waitlisted counts and capacity.
2. **Given** a selected activity, **When** the list loads, **Then** registrations, counts and capacity are shown, and the waiting list is shown in FIFO order (A9: it can be inspected but not reordered).
3. **Given** filters for status, faculty, enrollment year and a search text, **When** applied, **Then** only matching registrations are listed; **Given** none exist, **Then** an empty state is shown (A1).
4. **Given** a manager not assigned to the activity, **When** they open or change its registrations, **Then** access is denied (A6, BR-ACC-03).
5. **Given** a Confirmed or Waitlisted registration, **When** the manager cancels it with a reason, **Then** it is cancelled (a Waitlisted entry is removed), an audit record with before/after values is written, the student is notified, and the released seat is offered to the waiting list (A10).
6. **Given** the registration changed concurrently, **Then** the manager sees the current state and no stale overwrite happens (A4).

---

### Edge Cases

- Registration window boundaries: registration is open when `opensAt ≤ now < closesAt`.
- Activity status: only `published` activities are registrable and listed; `draft` and `cancelled` activities are hidden (BR-ACT-07); `ongoing`/`completed` are shown in My Registrations but not registrable.
- Capacity is always a positive limit in the current schema (`Activity.capacity > 0`); unlimited capacity (BR-ACT-05) is not representable yet (recorded as a gap).
- Session capacity is optional; when set, confirmed selections of that session must not exceed it (BR-REG-24).
- Cancellation deadline: the activity's configured deadline, otherwise 72 hours before its first session starts (BR-REG-19).
- A previously cancelled student may register again; earlier attempts are kept (`attempt_number`, BR-REG-03).
- Waitlist promotion re-validates eligibility; ineligible entries are skipped without losing their position (BR-REG-08).
- Malformed ids, unknown activities and unknown registrations answer "not found" without revealing other data.
- Database or network failure: nothing partial is stored; the UI shows a retryable error (UC-10 A9, UC-11 A5).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST list published activities whose registration window is open or upcoming to students, with free seats, waiting-list availability and the student's own current registration (if any).
- **FR-002**: The system MUST show an activity's detail: description, eligibility notes, eligible faculties, sessions (time, location, capacity, confirmed count), capacity, confirmed and waiting counts, registration window, cancellation deadline and minimum sessions for score credit.
- **FR-003**: Only users holding `registration.create` (students) MAY register, cancel, join or leave a waiting list, or read their registrations (BR-REG-01).
- **FR-004**: The system MUST reject registration outside the window, for non-published activities, for ineligible students and for full activities (BR-REG-02).
- **FR-005**: The system MUST NOT create a second active (Confirmed, Waitlisted or Pending) entry for the same student and activity, including under concurrent requests (BR-REG-03).
- **FR-006**: The system MUST NOT confirm a registration that would exceed activity or session capacity, including under concurrent requests (BR-REG-05, BR-REG-24).
- **FR-007**: For activities with more than one session, the student MUST select at least one session of that activity; selections below the minimum for score credit MUST produce a warning, not a rejection (BR-REG-09, BR-REG-21). Single-session activities associate their session automatically.
- **FR-008**: Overlap between selected sessions and the sessions of the student's other Confirmed registrations MUST produce a warning the student must acknowledge before the registration is recorded (BR-REG-14).
- **FR-009**: Registrations MUST be confirmed automatically, without Manager approval (UC-10 step 6).
- **FR-010**: Waiting lists MUST only be offered for single-session activities whose Manager enabled them, and only when the activity is full (BR-REG-18, BR-REG-26).
- **FR-011**: Waiting-list entries MUST be ordered strictly FIFO by arrival and promoted without skipping or double promotion; promotion MUST re-check eligibility (BR-REG-07, BR-REG-08).
- **FR-012**: Students MUST be able to cancel their own Confirmed registration only before the cancellation deadline (default 72 hours before the first session, BR-REG-11, BR-REG-19).
- **FR-013**: Cancelling a Confirmed registration MUST release its seat and promote the next eligible waiting entry in the same transaction (BR-REG-12, BR-REG-15).
- **FR-014**: Leaving a waiting list MUST remove the entry without creating a Cancelled registration (BR-REG-13, BR-REG-20).
- **FR-015**: Students MUST only see their own registrations; requests for another student's registration MUST be denied (UC-12 A5, UC-11 A4).
- **FR-016**: Managers holding `registration.review` MUST only list and change registrations of activities they are assigned to (`ActivityManage`, BR-ACC-03).
- **FR-017**: Managers MUST be able to filter registrations by status, faculty and enrollment year and search by name, email or student ID (UC-14 step 3).
- **FR-018**: A manager cancellation MUST require a reason, be recorded in the audit log with before/after values, notify the student and process the waiting list (BR-REG-25, UC-14 A10).
- **FR-019**: Managers MUST NOT be able to reorder or bypass the waiting list (BR-REG-10).
- **FR-020**: Promotions and manager cancellations MUST create a notification for the affected student in the same transaction (schema note on `Notification`).
- **FR-021**: Every error MUST use the backend `ServiceResponse` envelope with a stable machine code in `payload.data.details[].code` (see contracts/registration-api.md).
- **FR-022**: The frontend MUST work in mock mode (MSW handlers) and real mode (backend through `/api/backend`) with configuration only (`NEXT_PUBLIC_API_MODE`).

### Key Entities

- **Activity** (existing): title, capacity, registration window, status; extended with `waitlist_enabled`, `cancellation_deadline`, `min_sessions_required`.
- **ActivitySchedule** (existing, "session"): start, end, location; extended with optional `capacity`.
- **Registration** (existing): student, activity, attempt number, status (`confirmed`, `waitlisted`, `cancelled`; legacy `pending_approval`, `rejected`), timestamps, `queue_sequence` for FIFO.
- **RegistrationSession** (new): the sessions a registration selected.
- **ActivityManage**, **ActivityEligibility**, **Student**, **AuditLog**, **Notification**, **NotificationDelivery** (existing).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student can go from the open-activities list to a Confirmed registration in at most 3 interactions (open activity, Register, confirm).
- **SC-002**: Under 20 concurrent registration attempts for the last seat, exactly 1 is Confirmed and 0 activities exceed capacity (verified by an automated concurrency test).
- **SC-003**: 100% of duplicate attempts (same student, same activity, active entry) are rejected with `ALREADY_REGISTERED`.
- **SC-004**: After a cancellation on a full activity with waiting entries, the first eligible entry is Confirmed in the same request, and no entry is promoted twice (automated test).
- **SC-005**: Every student and manager screen renders loading, empty, error and success states (component tests).
- **SC-006**: 0 registrations of another student or another manager's activity are readable or changeable (automated authorization tests).

## Assumptions

- Activity Management (UC-18) is not built yet: activities, sessions, managers and eligibility come from the seeded database (`src/db/seed*.sql`) in real mode and from deterministic mock fixtures in mock mode. Waiting-list, cancellation-deadline, minimum-session and session-capacity settings are new columns with safe defaults (disabled / derived / null).
- Authentication exists (`/api/v1/auth/*`, JWT `sub`) and MSW mock auth exists; this feature uses `sub` as the student or manager id and the existing `registration.create` / `registration.review` permissions.
- Eligibility is checked by faculty only (`ActivityEligibility`); year-based eligibility (BR-ACT-02) has no column yet and is out of scope.
- `Activity.approval_required` is ignored: UC-10 confirms automatically. Legacy `pending_approval`/`rejected` rows are displayed but cannot be created.
- Personal calendar updates (UC-15) and email dispatch (UC-17) are out of scope; this feature only writes the `Notification` row and a pending `NotificationDelivery` intent.
- Manager edits other than cancellation (moving sessions, UC-14 A2/A11) and the capacity-reduction priority group (BR-ACT-13, UC-13 A10) belong to Activity Management and are out of scope.
- Times are stored as `TIMESTAMPTZ` and shown in Asia/Ho_Chi_Minh.
