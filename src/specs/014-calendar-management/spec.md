# Feature Specification: Calendar Management

**Feature Branch**: `008-calendar-management`

**Created**: 2026-12-03

**Status**: Draft

**Input**: UC-15 - View personal activity calendar; UC-16 - Export activity calendar.

**Source**: `docs/requirements/use-case-specifications.md`, sections UC-15 and UC-16 only. The requested `docs/management/requirements/use-case-specification.md` path was not found in the repository; the use-case source is `docs/requirements/use-case-specifications.md`.

## Clarifications

### Session 2026-12-03

- Q: Which registrations should appear in the exported `.ics` file? → A: Confirmed-only
- Q: What should happen when the student has no Confirmed entries to export? → A: Generate a valid empty calendar
- Q: Which registrations should participate in conflict detection? → A: Confirmed-only
- Q: Should permitted followed activities appear in the student calendar? → A: Show with followed status
- Q: When a student selects a calendar entry, how should its schedule details be presented? → A: Open a detail panel or dialog showing the activity, status, session time, and location or online access.
- Q: Which followed activities should qualify as calendar entries? → A: Any activity the student currently follows with an available schedule, whether or not the student has a registration; exclude cancelled or unavailable schedules.
- Q: How should the 2-second target for 1,000 eligible sessions be measured? → A: For calendar read and export, require p95 end-to-end response time of at most 2 seconds with 1,000 eligible sessions and 10 concurrent requests in a production-like test environment.
- Q: Which time-zone format should the exported `.ics` file use for event start and end times? → A: Encode `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix, preserving the instants from the Vietnam-time schedule.

## Scope

Implement only the student's personal activity calendar and its optional iCalendar export. The calendar reads the current student's authorized activity schedule, displays current registration status, makes detected overlaps visible, and allows an `.ics` download. UC-16 extends UC-15.

This feature does not create, change, cancel, or manage activities, sessions, follows, registrations, or waiting-list entries. It does not send reminders, modify an external calendar, or include manager/administrator calendar screens.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - View my activity calendar (Priority: P1) - UC-15

As an authenticated student, I want to view the schedules related to my own registrations and activities I currently follow so I can inspect upcoming activities and identify overlapping times.

**Why this priority**: UC-15 is the core Calendar Management use case. UC-16 is an optional extension of this view.

**Independent Test**: Sign in as a student with confirmed, waitlisted, followed, and cancelled activity records. Open My Calendar and verify that only eligible current entries are shown, each scheduled session remains distinct, statuses and schedule details are visible, and overlaps are flagged without changing registrations.

**Acceptance Scenarios**:

1. **Given** an authenticated student with eligible schedule records, **When** they open My Calendar, **Then** the system shows only records belonging to that student's authorized calendar data.
2. **Given** a confirmed registration with selected sessions or a flexible participation window, **When** the calendar loads, **Then** each scheduled session or applicable window is shown with its actual start and end times and available campus/room or online access information.
3. **Given** an activity the student currently follows with an available schedule, whether or not the student has a registration, or a waitlisted registration, **When** the calendar loads, **Then** it is shown with its current status and a waitlisted entry is not presented as confirmed.
4. **Given** a cancelled registration or an unavailable entry, **When** the calendar loads, **Then** that entry is excluded.
5. **Given** two Confirmed schedules overlap, **When** the calendar is rendered, **Then** the system flags the conflict and does not cancel or alter either registration.
6. **Given** the student has no eligible entries, **When** My Calendar loads, **Then** an empty calendar state is shown.
7. **Given** the student changes the calendar period or view, **When** the selection is applied, **Then** the calendar updates to that period or view.
8. **Given** a session spans multiple dates, **When** it is displayed, **Then** its actual start/end range is preserved and separate sessions are not merged into one continuous event.
9. **Given** calendar data fails to load or an entry is no longer available, **When** the student opens or inspects the calendar, **Then** a clear error or unavailable state is shown with retry where appropriate.
10. **Given** the student selects a calendar entry, **When** its details are requested, **Then** a detail panel or dialog shows the activity, current status, session time, and available location or online access information.

### User Story 2 - Export my activity calendar (Priority: P2) - UC-16

As an authenticated student viewing My Calendar, I want to download eligible current activity schedules as an iCalendar file so I can import them into a calendar application.

**Why this priority**: Export is an optional extension of the personal calendar and must use the latest authorized schedule data.

**Independent Test**: From My Calendar, export a student calendar containing multiple selected sessions. Verify that a valid `.ics` file downloads with distinct events, current schedule and location/access details, and applicable time-zone information; verify no external calendar is modified.

**Acceptance Scenarios**:

1. **Given** the student is viewing their own calendar, **When** they select Export Calendar, **Then** the system gathers current exportable sessions or participation windows from that student's authorized calendar records.
2. **Given** separate sessions are exportable, **When** the file is generated, **Then** each session has a distinct iCalendar event with current start/end times, location or online access details, and applicable time-zone information.
3. **Given** some entries were cancelled or changed after the calendar was first displayed, **When** export is requested, **Then** the export uses current eligible records rather than stale dates.
4. **Given** export generation fails, **When** the operation completes, **Then** no corrupt or partial file is presented and the student receives retry guidance.
5. **Given** the browser blocks the download, **When** the block is detected or reported, **Then** the student receives guidance or another download action.
6. **Given** the student cancels before export, **When** the action is cancelled, **Then** no file is created.
7. **Given** there are no eligible Confirmed entries, **When** export is requested, **Then** the system generates and downloads a valid empty `.ics` calendar.
8. **Given** a calendar export completes, **When** the file is downloaded, **Then** no external calendar system is modified directly.

### Edge Cases

- An unauthenticated user cannot access calendar data or export it.
- A student cannot read another student's registrations or schedules by supplying an identifier.
- Waitlisted entries remain labelled as waitlisted and are not represented as confirmed.
- Cancelled, unavailable, or stale schedule entries are excluded from the relevant view/export.
- A schedule that crosses midnight or multiple dates retains its actual range.
- Calendar display uses `dd/MM/yyyy`, 24-hour time, and Vietnam time (UTC+7), per NFR-LOC-04.
- iCalendar output MUST encode `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix, preserving the instants from the Vietnam-time schedule.
- No eligible Confirmed entries generate a valid empty `.ics` calendar.
- Any activity currently followed by the student with an available schedule is shown with a Followed status, whether or not the student has a registration; cancelled or unavailable schedules are excluded, and Followed entries are excluded from export and conflict detection.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide a personal activity calendar to authenticated students only (UC-15; NFR-SEC-04).
- **FR-002**: The system MUST derive the calendar owner from the authenticated identity and MUST NOT accept an untrusted target-student identifier to select calendar records.
- **FR-003**: The calendar MUST include the student's eligible Confirmed registrations and their selected sessions or flexible participation windows, Waitlisted registrations, and any activity the student currently follows that has an available schedule, whether or not the student has a registration. Waitlisted and Followed entries MUST have explicit non-Confirmed statuses; cancelled or unavailable schedules MUST be excluded (UC-15).
- **FR-004**: The calendar MUST show each scheduled session as a separate entry with its actual start/end times, available campus/room or online access information, and current registration status. Selecting an entry MUST open a detail panel or dialog showing the activity, current status, session time, and available location or online access information.
- **FR-005**: The calendar MUST flag detected scheduling overlaps among Confirmed entries and MUST NOT include Waitlisted or followed entries in conflict detection or silently cancel or modify registrations.
- **FR-006**: The student MUST be able to change calendar period or view. Sessions spanning multiple dates MUST retain their actual range; separate sessions MUST NOT be merged (UC-15 A6-A7).
- **FR-007**: The calendar MUST present loading, empty, success, and retryable error/unavailable states as appropriate (UC-15 A1, A5).
- **FR-008**: Calendar dates and times MUST follow NFR-LOC-04: `dd/MM/yyyy`, 24-hour time, Vietnam time (UTC+7).
- **FR-009**: The student MUST be able to request an `.ics` export from the calendar containing current, authorized, eligible Confirmed selected sessions or participation windows; Waitlisted and followed entries MUST NOT be exported (UC-16; NFR-COM-03).
- **FR-010**: Export MUST contain distinct events for separate sessions and preserve current start/end times, location or online access details, and encode `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix.
- **FR-011**: Export MUST use current eligible data, must not provide a corrupt/partial file on generation failure, and must not modify an external calendar (UC-16).
- **FR-012**: The system MUST provide clear export failure and browser-download-block guidance. When no eligible Confirmed entries exist, the system MUST generate a valid empty `.ics` calendar.
- **FR-013**: Calendar viewing and export MUST NOT mutate activity, registration, session, or follow records.

### Screens and API

- **Screen**: My Calendar; visible only to the Student role. The exact route is not set by UC-15/16.
- **Calendar data and export operations**: No dedicated calendar endpoint was found in the current OpenAPI contract. Endpoint paths, response shapes, and download/error behavior are API gaps and MUST be specified in `docs/api/openapi.yaml` before implementing server or client calls.
- Existing `GET /registrations/me` and `GET /activities/me/followed` operations may be reused where their current response data is sufficient; do not assume they fully satisfy the calendar contract without verifying schedules, status, authorization, and freshness.
- No manager or administrator calendar endpoint or screen is in scope.

### Key Entities

- **Activity schedule/session**: An activity's actual scheduled interval and available location/access information.
- **Registration calendar entry**: A student's registration and selected session(s), with its current status.
- **Followed activity calendar entry**: Any activity currently followed by the student with an available schedule, whether or not the student has a registration.
- **Calendar event**: A read-only view/export representation derived from authorized source records; the use case does not require a separate persisted calendar entity.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Automated authorization tests show 100% of unauthenticated and cross-student calendar read/export requests are denied without exposing another student's records.
- **SC-002**: Each eligible session/window is rendered separately with its current status and schedule details; cancelled/unavailable entries do not appear.
- **SC-003**: All detected overlaps in the test fixtures are visibly flagged, and viewing the calendar changes no registration data.
- **SC-004**: Calendar display date/time values follow the required Vietnam-time format and preserve multi-date intervals.
- **SC-005**: Exported `.ics` files parse as valid iCalendar and contain one current event per eligible session/window, with UTC `DTSTART`/`DTEND` timestamps preserving the Vietnam-time schedule instants and including location/access details.
- **SC-006**: Loading, empty, error/retry, export failure, and browser-blocked download states have focused automated coverage.
- **SC-007**: With 1,000 eligible sessions and 10 concurrent requests in a production-like test environment, the 95th-percentile end-to-end response time for both calendar read and export is at most 2 seconds, measured until the complete response body is received.

## Assumptions

- UC-15 and UC-16 are the complete feature scope; this spec does not add reminders or external calendar integration.
- Existing registration and activity-discovery operations are reused only where their current contracts provide the required current schedule data.
- The database already contains activity schedules, registrations, and followed-activity relationships. Whether selected-session/flexible-window data is fully represented in the active schema and runtime responses must be verified during planning.
- No new persistent Calendar entity is assumed. Any schema gap must be documented and reviewed before proposing a migration.
- Empty export is defined as a valid empty `.ics` calendar. Waitlisted and Followed entries are display-only and are excluded from export and conflict detection. A Followed entry is any activity the student currently follows with an available schedule, whether or not the student has a registration.

## API Gaps

- Define the authenticated calendar read and `.ics` export contracts, including paths, schemas, statuses, error envelope, time-zone representation, and download headers, in OpenAPI before implementation.
- Verify whether current registration/follow endpoints expose all data UC-15/16 require; add only contract-backed fields/operations if they do not.
- UC-16 empty export is resolved: generate a valid empty `.ics` calendar.
