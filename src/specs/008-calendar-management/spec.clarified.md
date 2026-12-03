# Feature Specification: Calendar Management

**Feature Branch**: `008-calendar-management`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "cho tính năng Calendar Management chỉ làm theo UC-15, UC-16 trong file docs/management/requirements/use-case-specification.md"

## Clarifications

### Session 2026-12-03

- Q: Which registrations should appear in the exported `.ics` file? → A: Confirmed-only
- Q: What should happen when the student has no Confirmed entries to export? → A: Generate a valid empty calendar
- Q: Which registrations should participate in conflict detection? → A: Confirmed-only
- Q: Should permitted followed activities appear in the student calendar? → A: Show with followed status

## User Scenarios & Testing *(mandatory)*

### User Story 1 - View My Personal Activity Calendar (Priority: P1)

A student opens My Calendar to review all authorized, registration-related activities and sessions. The view displays selected sessions and flexible participation windows with their actual dates, times, location or online access information, and registration status. It also identifies overlapping entries so the student can recognize scheduling conflicts before or after registration.

**Why this priority**: Viewing the student's complete personal schedule is the primary calendar outcome in UC-15 and is the prerequisite for exporting it in UC-16.

**Independent Test**: Authenticate as a student with Confirmed, Waitlisted, followed, and Cancelled registrations, open My Calendar, and verify that eligible entries are shown separately, Cancelled entries are excluded, Waitlisted and followed entries are clearly flagged, and conflicts among Confirmed entries are identified.

**Acceptance Scenarios**:

1. **Given** a student is authenticated and has Confirmed registrations, **When** the student opens My Calendar, **Then** each selected session or flexible participation window is shown as a separate entry with its start time, end time, activity title, status, and available location or access information.
2. **Given** the student has no registered activities or eligible calendar entries, **When** the student opens My Calendar, **Then** the system presents a meaningful empty calendar state.
3. **Given** two eligible entries overlap in time, **When** the calendar is rendered, **Then** the system shows an overlap or conflict warning for both entries without changing registration records.
4. **Given** a student selects a calendar entry, **When** the entry details open, **Then** the system shows the current schedule and available location or online access details.
5. **Given** a student changes the displayed calendar period or view, **When** the view is updated, **Then** entries relevant to that period are shown without losing status or conflict information.
6. **Given** a session has multiple dates or spans across dates, **When** the calendar is rendered, **Then** the system uses the true start and end range and does not merge it into a separate continuous activity entry.

---

### User Story 2 - Export My Personal Activity Calendar (Priority: P1)

From My Calendar, a student selects Export Calendar to receive an iCalendar (.ics) file containing the latest eligible selected sessions and flexible participation windows. The file contains distinct entries for distinct sessions and preserves current dates, times, locations or online access details, and applicable timezone. External calendar systems are not modified directly.

**Why this priority**: UC-16 provides the main portable calendar outcome and extends UC-15.

**Independent Test**: Open My Calendar as a student with eligible entries, select Export Calendar, and verify that a valid `.ics` download contains the latest eligible entries and does not include cancelled or unavailable entries.

**Acceptance Scenarios**:

1. **Given** the student is in My Calendar and has eligible entries, **When** the student selects Export Calendar, **Then** the browser receives a valid `.ics` file and the student sees an export success result.
2. **Given** separate sessions belong to the same activity, **When** the file is generated, **Then** the file contains one distinct event for each session rather than merging sessions.
3. **Given** an entry was cancelled or rescheduled after the calendar was loaded, **When** the export is requested, **Then** the file is generated from the latest authorized schedule and excluded or updated entries are handled as current.
4. **Given** the student has no eligible Confirmed export entries, **When** export is requested, **Then** the system generates and downloads a valid empty `.ics` calendar.
5. **Given** export generation fails or the browser blocks the download, **When** the failure is reported, **Then** the student receives clear retry guidance and no corrupt file is offered.

---

### Edge Cases

- The student has only Waitlisted registrations: show them with an explicit Waitlisted status and do not treat them as Confirmed.
- The student follows activities: show permitted followed entries with an explicit Followed status and exclude them from export and conflict detection.
- Waitlisted entries MUST NOT create or participate in conflict warnings; conflict detection applies only to Confirmed entries.
- The student has only Cancelled registrations or cancelled sessions: show no eligible entry and present the empty calendar state.
- A registration or session is rescheduled, relocated, or cancelled while the calendar is open: refresh the entry to show its current state and recompute conflict status.
- The schedule data cannot be loaded or an entry is no longer available: show a clear error or unavailable state with retry or navigation.
- Flexible participation windows and scheduled sessions must remain distinguishable and must not be flattened into a continuous event.
- Export data changes or becomes unavailable during export generation: do not return a stale or partial file.
- A browser blocks the download: provide a new download action or actionable guidance.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST allow an authenticated student to open a personal activity calendar view.
- **FR-002**: The calendar MUST include Confirmed registrations and associated selected sessions or flexible participation windows.
- **FR-003**: The calendar MUST include permitted followed activities and MAY include Waitlisted activities, but MUST display both with statuses that clearly distinguish them from Confirmed entries.
- **FR-004**: The calendar MUST exclude Cancelled registrations and unavailable entries.
- **FR-004A**: Calendar export MUST include only Confirmed registrations and their selected sessions or flexible participation windows; Waitlisted and followed entries MUST NOT be exported.
- **FR-005**: Each calendar entry MUST show the activity title, actual start and end times, registration status, and applicable location or online access information.
- **FR-006**: Selecting a calendar entry MUST show current details for that schedule, including schedule updates or cancellation or relocation status.
- **FR-007**: The system MUST detect and display scheduling conflicts for overlapping Confirmed entries without modifying registration records; Waitlisted entries MUST NOT participate in conflict detection.
- **FR-008**: The student MUST be able to change calendar period or view, and the result MUST update the displayed eligible entries.
- **FR-009**: Sessions spanning multiple dates MUST be represented using their true start and end range and MUST remain distinct from other sessions.
- **FR-010**: The system MUST provide an export action on the personal calendar for an authenticated student.
- **FR-011**: Export MUST generate an iCalendar (.ics) file containing the latest eligible Confirmed selected sessions and flexible participation windows authorized for the student, or a valid empty calendar when no eligible entries exist.
- **FR-012**: Export MUST create a distinct event for each session or participation window and preserve timezone, start/end times, title, location or online access details.
- **FR-013**: Export MUST exclude stale, cancelled, and unavailable entries and MUST not modify an external calendar directly.
- **FR-014**: The system MUST prevent a completed export from offering corrupted or partial file content if generation fails.
- **FR-015**: The system MUST provide retry or recovery guidance for calendar loading failures, export generation failures, and browser-blocked downloads.
- **FR-016**: A user with an unauthorized role MUST NOT access another student's calendar or export data.

### Key Entities *(include if feature involves data)*

- **Calendar Entry**: A user-facing schedule item derived from an authorized registration. Includes activity, status, session or participation window, start/end time, location or online access, and conflict state.
- **Selected Session**: A separately scheduled activity session selected or applicable to a student's registration. Includes unique identity, start/end time, location or access details, and status.
- **Flexible Participation Window**: An eligible participation period whose real window is specified by start/end time and may include physical location or online access information.
- **Registration**: The student's relationship to an activity. Relevant states are Confirmed, Waitlisted, and Cancelled.
- **Export File**: A downloadable iCalendar document representing the latest eligible calendar entries for the student.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 95% of tested authenticated students can open My Calendar and distinguish Confirmed, Waitlisted, and permitted followed entries on the first attempt.
- **SC-002**: 100% of tested overlapping eligible entries are identified as conflicts without any registration status being changed.
- **SC-003**: 100% of tested cancelled or unavailable entries are excluded from a freshly loaded calendar and fresh export.
- **SC-004**: 95% of tested export attempts result in a valid downloadable `.ics` file containing the current eligible sessions within one minute.
- **SC-005**: Every export event uses the correct title, start/end time, timezone, and available location or access detail for the tested session.
- **SC-006**: Loading, empty, error, and download-blocked states are understandable and provide a relevant retry or navigation action in 100% of required test scenarios.

## Assumptions

- The feature is student-facing and applies only to the authenticated student's authorized records.
- Confirmed registrations are eligible calendar and export entries; Waitlisted registrations are visible as non-confirmed calendar entries when permitted but are excluded from export; permitted followed activities are shown with a Followed status but are excluded from export and conflict detection.
- The existing `/registrations/me` operation is the current source for registration status and selected session schedule information, but it must be rechecked for complete flexible participation window and online access fields during planning.
- Calendar periods and views use the student's applicable timezone and locale.
- The existing browser session and bearer-authentication behavior is reused.
- UC-16 extends UC-15 and uses the latest schedule data at export time; it does not create or modify external calendar subscriptions.

## Role and Screen States

- **Role visibility**: Student can view and export; Activity Managers and University Administrators are not granted this personal calendar view by UC-15 or UC-16.
- **Loading**: A visible indicator is shown while registration and schedule data is pending.
- **Empty**: The screen explains that no eligible registrations or sessions are available and provides a relevant navigation action.
- **Error**: The screen presents a retryable, user-readable load or unavailable-entry state without exposing another student's data or corrupt information.
- **Mutation states**: Export is a read/download operation. It must show a pending state, prevent duplicate download requests, and show success or retryable error feedback.

## Traceability

- **Use cases**: UC-15 View personal activity calendar; UC-16 Export activity calendar.
- **Business rules**: BR-REG-17, BR-CAL-01, BR-CAL-02, BR-CAL-03, BR-CAL-04, BR-ADM-06.
- **Endpoints used**: Existing `GET /registrations/me` is the current registration and selected-session data source.
- **API gaps**: The current OpenAPI contract has no dedicated personal calendar read operation or `.ics` export operation. Any dedicated calendar/export operation, export response contract, and flexible participation window fields must be recorded and added before implementation. No mock or invented calendar data may substitute for missing real contract-backed data.

## Scope

### In Scope

- Student personal calendar view for UC-15.
- Schedule conflict indication.
- Calendar period or view changes.
- Entry details and updated/cancelled schedule states.
- iCalendar `.ics` export for UC-16.

### Out of Scope

- Direct integration or synchronization with Google Calendar or other external calendar services.
- Activity registration or cancellation actions.
- Activity management or administrator calendar views.
- Waiting-list management.
- Notification delivery.
- Changes to use cases outside UC-15 and UC-16.
