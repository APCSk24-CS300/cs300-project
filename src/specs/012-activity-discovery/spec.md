# Feature Specification: Activity Discovery

**Feature Branch**: `feat/activity-discovery`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Create end-to-end functional group Activity Discovery, with use cases UC-04 and UC-05 as main references. Base this functional group on existing code and design and do not change them; only build on top of it. Avoid conflict with Activity Registration by preserving its browse/detail integration boundary and reusing its registration detail and Register panel."

**Sources and boundaries**: `docs/requirements/use-case-specifications.md` (UC-04, UC-05), `docs/requirements/vision-document.md` (NFR-LOC-03/04, NFR-PER-02, NFR-USA-01/06), `docs/analysis-and-design/business-rules.md` (BR-ACT-02/05/07–12/15/17/18/23), the existing activity and notification records, existing student pages, Khoi's suggestion, and the Activity Registration branch's shared detail contract. Registration actions and UC-17 notification presentation remain owned by their functional groups.

## Clarifications

### Session 2026-12-01

- Q: Which existing interface should guide the Activity Discovery screens? → A: Use the existing pages and shared UI components, with the Activity Registration list and detail views as the direct reference; consult that branch's code when needed.
- Q: Which source defines the complete UC-04 and UC-05 behavior? → A: `docs/requirements/use-case-specifications.md`; include both actors, the specified filters and details, diacritic-insensitive search, and follower updates through UC-17.
- Q: Should activity pages opened from the homepage be viewable without signing in, or require sign-in? → A: Anyone can view activity details.

### Session 2026-12-02

- Q: If a previously published activity is cancelled, should its detail page remain publicly readable while excluding it from catalog registration and Follow actions? → A: Keep its public details readable, prohibit new registrations and follows, and allow existing followers to unfollow.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find activities (Priority: P1) — UC-04

An authenticated Student or Activity Manager opens Activities and sees currently visible activities. They search and combine filters for faculty, date, location, specialized topic, training-score criterion, and registration status before opening an activity. A limited activity shows its capacity; an unlimited activity is labelled accordingly.

**Why this priority**: Discovery is the entry point to understanding and participating in campus activities.

**Independent Test**: As either actor, find a visible activity using combined filters and a Vietnamese search term entered without diacritics; verify hidden or cancelled records never appear as registrable.

**Acceptance Scenarios**:

1. **Given** visible activities exist, **When** a Student or Activity Manager opens Activities, **Then** the catalog shows each activity's capacity, registration deadline, score value when applicable, and current status.
2. **Given** search and filters for faculty, date, location, specialized topic, score criterion, or registration status, **When** the user applies them, **Then** only matching visible activities remain and the active filters are visible.
3. **Given** the applied search and filters match no activities, **When** results load, **Then** a clear empty state appears and the student can clear filters.
4. **Given** an activity is unpublished, unknown, or cancelled before publication, **When** a visitor requests it through catalog or detail, **Then** it is not exposed. A previously published activity cancelled later remains readable on its detail page but is not registrable.
5. **Given** a student moves from the activity catalog to a detail page, **When** both screens appear, **Then** their page structure, activity cards, controls, and status presentation follow the established student and Activity Registration views.
6. **Given** an activity title or organizer contains Vietnamese diacritics, **When** the user searches without them, **Then** the activity still matches.
7. **Given** a date or filter value is invalid, **When** the user applies it, **Then** validation feedback identifies that filter and previously valid filters remain applied.

---

### User Story 2 - Review activity details (Priority: P1) — UC-04

A visitor opens activity detail to review description, one or two activity semesters and the scoring semester, schedules and their access mode, physical location or online link, faculty and enrollment-year eligibility, limited or unlimited capacity, registration and cancellation deadlines, waiting-list availability, activity status, score criteria, minimum sessions for score credit, and published announcements. Students and Activity Managers can view these details without signing in; registration and Follow actions remain available only to eligible signed-in users. For students, the existing Activity Registration panel remains in the shared detail experience.

**Why this priority**: Students need enough context to decide whether an activity is relevant before registering or following it.

**Independent Test**: Open a published activity and verify all available descriptive, schedule, eligibility, semester, score, and registration information is presented; verify the registration panel remains available through its existing behavior.

**Acceptance Scenarios**:

1. **Given** a published activity with schedules and eligibility information, **When** its detail is opened, **Then** those details are shown with registration state and capacity information.
2. **Given** an activity has score information, **When** its detail is opened, **Then** the applicable score information is shown; when it has none, no misleading score is shown.
3. **Given** an activity is not open for registration, **When** its detail is opened, **Then** its discovery information remains readable and registration controls accurately reflect that state.
4. **Given** the detail cannot be loaded, **When** the request fails, **Then** the page offers a retry and does not show stale details as current.
5. **Given** registration controls are available, **When** a student opens the shared detail page, **Then** Discovery information appears alongside the existing registration panel in its established responsive layout.
6. **Given** published announcements exist, **When** an actor opens activity detail, **Then** all published announcements for that activity are shown in publication order.
7. **Given** a visitor follows an activity link from the homepage, **When** the visitor opens its detail page without signing in, **Then** the public activity information remains readable and student-only actions are not shown.
8. **Given** a previously published activity is cancelled, **When** a visitor opens its detail page, **Then** its final status and public details remain readable, registration and new Follow are unavailable, and an existing follower can still Unfollow.

---

### User Story 3 - Follow an activity (Priority: P2) — UC-05

A signed-in student follows an accessible activity that has not closed without registering, sees whether it is followed, and can unfollow it. The followed state is retained across visits and makes the student a recipient of relevant later activity updates through UC-17.

**Why this priority**: Following lets students keep track of activities of interest without registering.

**Independent Test**: Follow a published activity, reload its detail and catalog, verify the followed state persists, then unfollow and verify it is removed.

**Acceptance Scenarios**:

1. **Given** a student is viewing a published activity they do not follow, **When** they choose Follow, **Then** the activity is saved to their followed activities and the interface shows its followed state.
2. **Given** a student follows an activity, **When** they choose Unfollow, **Then** it is removed from their followed activities and the interface reflects the change.
3. **Given** a follow request is repeated, **When** the student follows an already followed activity, **Then** only one follow is retained and the request completes safely.
4. **Given** a visitor is not authorized as a student, **When** they attempt to follow an activity, **Then** the action is denied and no follow is stored.
5. **Given** follow storage is unavailable, **When** the student follows or unfollows, **Then** the current persisted state is preserved and a retryable error is shown.
6. **Given** an activity is closed or no longer accessible, **When** a student tries to follow it, **Then** no follow is created and the current state is explained.
7. **Given** a student follows without registering, **When** the action completes, **Then** no registration or seat reservation is created; relevant later activity updates include that student through UC-17.

### Edge Cases

- Search terms with leading/trailing whitespace or no matching results.
- Activities with no schedule, no eligibility restrictions, no score record, or multiple sessions.
- Registration window not yet open, closed, or activity full; discovery details remain readable while registration actions reflect the registration feature's state.
- Simultaneous/repeated follow and unfollow requests for the same student and activity.
- An activity becomes unpublished or is deleted between catalog and detail requests; a previously published activity is cancelled and remains readable without registration or Follow actions.
- Catalog, detail, or follow retrieval fails because of a transient network or service error.
- Session expiry during a follow action preserves the previous followed state and asks the student to sign in again.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide authenticated Students and Activity Managers a catalog of currently visible activities; hidden and cancelled activities MUST NOT appear as registrable.
- **FR-002**: Catalog cards MUST show title, organizer, schedule/location summary, limited capacity or an unlimited indicator, registration deadline, score value when applicable, and current registration/activity status.
- **FR-003**: Users MUST be able to combine search with faculty, date, location, specialized topic, training-score criterion, and registration-status filters, see active filters, clear all filters, and receive field-specific feedback for invalid values without losing valid selections.
- **FR-004**: The system MUST provide anyone a detail view with description, one or two activity semesters and the scoring semester, full schedules and access modes, physical location or online link, faculty and enrollment-year eligibility, limited or unlimited capacity, registration and cancellation deadlines, waiting-list availability, activity status, score information and minimum sessions for score credit when applicable, and all published announcements.
- **FR-005**: The activity detail MUST expose the existing Activity Registration detail and registration controls as a single coherent experience for eligible signed-in students, preserving registration actions and semantics.
- **FR-006**: An authorized student MUST be able to follow an accessible activity that has not closed and unfollow an activity they follow; an inaccessible or closed activity MUST NOT gain a new follow.
- **FR-007**: The system MUST persist each student's followed state, expose it on catalog and detail views, and prevent duplicate follows for one student and activity.
- **FR-008**: The system MUST restrict follow actions and followed-activity data to the owning student.
- **FR-009**: An activity that is unknown, unpublished, or cancelled before publication MUST NOT expose detail through discovery. An activity that was published before cancellation MUST remain publicly readable in detail, MUST NOT be registrable or newly followed, and MUST allow an existing follower to unfollow.
- **FR-010**: Catalog and detail views MUST provide understandable loading, empty, error, and retry behavior.
- **FR-011**: Search, filters, and follow actions MUST remain usable with keyboard and assistive technology and on narrow screens.
- **FR-012**: Discovery catalog and detail screens MUST extend the established student page design and Activity Registration list/detail presentation, including their hierarchy, spacing, controls, status treatment, and responsive layout.
- **FR-013**: Following MUST NOT create a registration or reserve capacity; relevant future activity changes, announcements, and approaching deadlines MUST include followers in UC-17 notification recipient selection.
- **FR-014**: Activity search MUST match Vietnamese text even when the search term omits diacritics.
- **FR-015**: Dates and times in Discovery MUST use Vietnam time, `dd/MM/yyyy` dates, and 24-hour time.

### Key Entities

- **Activity**: A campus event with descriptive content, category, organization, one or two consecutive semesters, a scoring semester, registration window, lifecycle status, nullable capacity (null means unlimited), and scoring minimum when applicable.
- **Activity Schedule**: A dated time and access mode associated with an activity, with optional physical location, online link, and session capacity.
- **Activity Eligibility**: Faculty restrictions plus a set of eligible enrollment years; an empty year set means all enrollment years.
- **Activity Score**: Score information associated with an activity and applicable scoring policy.
- **Activity Follow**: A student's saved association with an activity, unique per student/activity pair.
- **Activity Announcement**: A published update attached to an activity and visible in its detail.
- **Notification**: A relevant update addressed to a follower through the UC-17 notification flow.
- **Semester and Category**: Reference values used to describe and filter activities.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a representative set of 20 visible activities, Students and Activity Managers can find an activity and open its details in under 60 seconds.
- **SC-002**: Every published activity with schedule data displays its full schedule on its detail page; drafts and activities cancelled before publication appear in 0 catalog or detail responses. Previously published cancelled activities appear in detail, but in 0 registrable or followable results.
- **SC-003**: A follow or unfollow action is reflected on both detail and catalog after reload in 100% of successful requests.
- **SC-004**: Repeated follow requests produce exactly one saved follow per student/activity pair.
- **SC-005**: At least 90% of representative first-time users can search, filter, open details, and follow an activity without assistance.
- **SC-006**: All seven UC-04 filter dimensions and diacritic-insensitive search return the expected records in the acceptance dataset, including invalid-filter feedback and reset behavior.
- **SC-007**: All published announcements for a visible activity appear on its detail page, and 100% of relevant subsequent activity notifications include active followers while excluding students who unfollowed before the event.

## Assumptions

- `docs/requirements/use-case-specifications.md` is the authoritative source for UC-04 and UC-05; the earlier assumption that it was unavailable was incorrect.
- The existing PostgreSQL activity model and `ActivityFollow` relation are authoritative; discovery adds behavior around them and does not redefine existing entities.
- The shared activity persistence model follows Activity Management's `activity_schema.sql`: `capacity` may be null for unlimited, eligible enrollment years use `ActivityEligibleYear`, sessions use `access_mode`/`access_link` and nullable location, and topic values are stored as lowercase `a`/`b`/`neither`. Discovery maps its API representation to these fields and MUST NOT maintain duplicate compatibility columns for the same facts.
- Student authentication and permission checks reuse the application's existing session and role rules.
- For UC-05, a published activity is closed for new follows when its registration closing time has passed; upcoming and open registration windows may be followed, while ongoing, completed, cancelled, and hidden activities may not gain new follows. An existing follow may still be removed.
- Activity announcements and notification records already exist. Discovery displays published announcements and supplies follower recipients to UC-17; notification delivery and inbox UI remain with UC-17.
- Activity Registration owns registration creation, cancellation, waitlists, and student/manager registration views. Discovery owns catalog search/filter and the shared activity detail presentation, and reuses the registration branch's detail contract and Register panel.
- The existing student pages and Activity Registration list/detail views are the visual reference. Discovery extends their shared visual patterns and preserves the Register panel's established placement and behavior.
