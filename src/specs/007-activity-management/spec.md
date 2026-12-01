# Feature Specification: Activity Management (Activities, Announcements, Activity Reports)

**Feature Branch**: `feat/activity-management` (not created yet; see Delivery Notes)

**Created**: 2026-12-01

**Status**: Draft (clarified 2026-12-01, scope amended by D-012, in implementation)

**Use cases**: UC-18 (Manage activities), UC-19 (Publish activity announcements), UC-20 (View activity statistics and reports)

**Business rules**: BR-ACT-01 to BR-ACT-06, BR-ACT-11 to BR-ACT-19, BR-ACT-23, BR-REG-19, BR-NOT-01, BR-ADM-10

**Input**: Full-stack functional group for the Activity Manager: manage activities in their organizational unit, publish announcements to an activity's registrants and followers, and view statistics and reports for their activities and department. Contract: `docs/api/openapi.yaml` v1.4.0. Role: **manager only**.

## Overview

Activity Managers get one working area, running against the real server and database, to:

1. create, edit, publish and move activities through their lifecycle (UC-18);
2. announce changes and information to the people attached to an activity (UC-19);
3. see statistics and reports for one activity or for their whole department (UC-20).

This is a complete functional group: screens, server behavior, data changes, contract changes and tests. The server is the only authorization boundary; screen-level role checks only show, hide or redirect (constitution IV). Administrators keep their existing admin screens and are not changed.

**Reuse, do not rebuild**: the shared CSV/XLSX parsers and the `ImportWizard` screen for activity import (UC-18 A11), through separate manager routes that leave the admin import code unchanged apart from one guard (D-015); the activity, schedule, registration, attendance, participation, announcement, notification and audit tables already in `src/db/schema.sql`; the admin reports layout for charts and tables; the existing permission code `activity.manage`; the shared UI (`Dialog`, `ConfirmDialog`, `FormField`, `Select`, `DataTable`, state views).

**Out of scope**: registration and participation review flows (other groups: reuse their endpoints, do not reimplement); AI features; configuration of categories and criteria (read only here, owned by the admin group); student-facing activity discovery, registration and activity detail pages (owned by other groups, see Overlaps) apart from the single read in API-GAP-ACT-07. Also out of this release: editing a published announcement and its version history (UC-19 A7); manual override of the cancellation deadline (UC-18 A17).

**Amended scope (D-012)**: activity import from CSV/XLSX (UC-18 A11) and report export as CSV and PDF (UC-20 A6/A7) are **in** this release; they replace the earlier D-002 and D-003 decisions.

**Story dependencies**: US1 stands alone. US2 needs an existing published activity (from US1 or seed data). US3 reads existing registrations, attendance and participation, so it can be built and tested on seed data without US1 or US2.

## Clarifications

### Session 2026-12-01

- Q: What happens to the cancellation deadline when the schedule changes (UC-18 A17)? → A: Any schedule change, including a start-only change, recalculates the cancellation deadline per BR-REG-19 and notifies affected registrants. Manual override of the deadline is not supported in this release (out of scope). (D-001)
- Q: Is report export in this release (UC-20 A6/A7)? → A: Yes (amended by D-012, replaces D-002). Both CSV and PDF, for each report area (activities, registrations, training-scores). CSV: same query and filters as the screen, UTF-8 with BOM, English header names. PDF: server-generated, with title, filters, generated time, tables and totals, from the same query. Export never changes data and is refused with an error, never stale data, when the query fails. (D-012)
- Q: Does activity import (CSV/XLSX) reuse the admin import engine in this release (UC-18 A11)? → A: Yes for the file parsers and the review screen (amended by D-012, replaces D-003), but separated by D-015: the manager import has its own `/manager/imports` resource, routes, controller, service and repository, and the admin import code gains no `activities` resource. The admin import routes refuse any manager import session with 403 `FORBIDDEN`. Each valid row goes through the same rules as a manual create; invalid rows are rejected with reasons; valid rows are applied together in one transaction with one audit entry per row. (D-012, D-015)
- Q: Can a published announcement be edited (UC-19 A7)? → A: No. Announcements are created and published only; no edit, no version history (out of scope). (D-004)
- Q: How is a manager scoped? → A: Activity writes (create, edit, publish, lifecycle, announcements) require the manager to be linked to the activity through `ActivityManage`. Department report reads require an active `OrganizationMember` membership in the department. A manager in the department but not in `ActivityManage` for an activity, and a manager with neither link, are both refused that activity's writes; both are test fixtures. (D-005)
- Q: Which permission guards manager reports? → A: A new code `activity.reports.view`, added by migration and granted to the manager role only. `reports.view` is not reused. It is part of the access matrix and noted as a DB change in the PR. (D-006)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create, publish and run activities (Priority: P1)

A manager opens **Manage Activities** and sees the activities of their unit. They create a draft with all the UC-18 fields, save it, fix any rejected fields without losing what they typed, publish it when it is ready, and later move it through Ongoing and Completed, or cancel it. When they edit a published activity, change its capacity or reschedule it, affected registrants are told.

**Why this priority**: Without activities there is nothing to announce or report. It is the core of UC-18 and the largest slice.

**Independent Test**: Sign in as a manager, create a draft, break one rule, see the error with all fields kept, fix it, publish, then move it to Ongoing and Completed. A student account must not see the activity while it is a draft and must see it once published (through whatever student read exists, see Overlaps).

**Acceptance Scenarios**:

1. **Given** a manager of unit X, **When** they open Manage Activities, **Then** they see only activities of unit X with status, dates and capacity, with loading, empty and error states.
2. **Given** a valid form, **When** the manager saves, **Then** a Draft is stored in their unit, is not visible to students, and an audit entry records who, when, before and after.
3. **Given** a draft with a blank required field, an invalid date range, a registration period that does not precede its close, or a cancellation deadline after the end time, **When** the manager saves or publishes, **Then** the server refuses, every field keeps its value, and each error is shown next to its field.
4. **Given** a draft spanning more than two semesters, non-consecutive semesters, or a scoring semester outside the activity's semesters, **When** the manager publishes, **Then** publication is refused and the draft is unchanged.
5. **Given** an activity with several sessions, **When** the manager enables a waiting list, **Then** the server rejects it. **Given** a minimum attended sessions value outside 1 to the session count, **Then** it is rejected, and it is revalidated when sessions are added or removed.
6. **Given** unlimited capacity is chosen, **When** the manager saves without a number, **Then** it is accepted, and any separately configured session capacity is still enforced.
7. **Given** a published activity with 40 confirmed registrants, **When** the manager sets capacity to 30, **Then** the screen warns and requires explicit confirmation, and on confirmation the 10 most recently registered confirmed participants are moved to the front of the waiting list and notified when the waiting list is enabled (BR-ACT-13); when the waiting list is off, those 10 registrations are cancelled and the registrants are notified (D-016).
8. **Given** a published activity with registrants, **When** the manager changes its schedule or location, **Then** the change is saved, the cancellation deadline is recalculated per BR-REG-19, and a notice is queued for each registrant and follower.
9. **Given** a lifecycle change not allowed by BR-ACT-06 (for example Draft to Ongoing), **Then** it is refused with the allowed next states.
10. **Given** two managers editing the same activity, **When** the second saves stale data, **Then** the save is refused, the latest state is shown, and nothing is overwritten.
11. **Given** an activity or unit that belongs to another department, **Then** the server returns 403 (or 404 where the contract hides existence) for every read and write.
12. **Given** a CSV or XLSX file of activities (UC-18 A11), **When** the manager uploads it, **Then** every row is validated with the same rules as a manual create, and the manager reviews valid and rejected rows (with the reason for each) before confirming.
13. **Given** a reviewed file with valid and invalid rows, **When** the manager confirms, **Then** only the valid rows are created, as drafts in organizations where the manager is a member, all together or not at all, each with an audit entry; rejected rows are not created.
14. **Given** a file with a row for an organization the manager does not belong to, **Then** that row is rejected with a reason and nothing is created for it.

---

### User Story 2 - Publish announcements for an activity (Priority: P2)

A manager opens one of their activities, chooses **Announcements** and **New Announcement**, enters a title and a message, and publishes. The announcement appears on the activity detail page and each registrant and follower gets a notification.

**Why this priority**: It builds on an existing activity and is smaller than US1, but it is the main way managers reach students.

**Independent Test**: Publish an announcement on a seeded published activity as its manager, read it back, and check that notification rows exist per recipient. Make notification creation fail and check the announcement stays published.

**Acceptance Scenarios**:

1. **Given** a managed, available activity, **When** the manager submits a title and a message, **Then** the announcement is published, listed newest first under the activity, and one notification is queued per Confirmed or Waitlisted registrant and per follower (each person once).
2. **Given** a blank title or message, **Then** field errors are shown and the typed text is preserved; nothing is published.
3. **Given** an activity that is unavailable, or in a status that forbids announcements, **Then** the server refuses and explains why.
4. **Given** the notification step fails, **Then** the announcement stays published and the screen reports the delivery problem separately with a retry (UC-19 A6, UC-17 A4).
5. **Given** a manager of another unit, **Then** publishing is refused (BR-ACT-11) and the attempt is audited.
6. **Given** the save fails, **Then** nothing is published and the manager can retry with the text kept.

---

### User Story 3 - See statistics and reports (Priority: P3)

A manager opens **Activity Reports**, chooses a scope (one of their activities, or their department), a period and one of three report areas (activities, registrations, training-scores), and sees total activities, registrations split into Confirmed, Waitlisted and Cancelled, attendance, verified participation, and the training-score distribution, in tables and charts with totals and breakdowns. For each area they can download the same figures as a CSV or a PDF file (UC-20 steps 5 and 6).

**Why this priority**: Read-only and independent of the other stories, so it comes last, but it is required by UC-20 and the acceptance criteria.

**Independent Test**: On the seed data, compare every figure for one activity and for the department with direct SQL counts, and check the response time.

**Acceptance Scenarios**:

1. **Given** a department with activities, **When** the manager picks "My department" and a period, **Then** totals and breakdowns match the SQL counts, Confirmed, Waitlisted and Cancelled are never added together, and unverified participation is excluded from awarded-score statistics.
2. **Given** one activity as scope, **Then** the same measures are shown for that activity only.
3. **Given** an end date before the start date, **Then** the screen asks for a correction and does not call the server.
4. **Given** no activities or no data in the period, **Then** zeros and an empty state are shown, never an estimate.
5. **Given** the aggregation fails, **Then** an error with retry is shown and no earlier values stay on screen.
6. **Given** an activity or department of another unit, **Then** access is denied (403/404).
7. **Given** the seed data, **Then** a report answers in under 3 seconds.
8. **Given** a report on screen, **When** the manager chooses CSV, **Then** a UTF-8 file with a byte order mark and English column names downloads, and its figures equal the screen for the same scope, period and area.
9. **Given** a report on screen, **When** the manager chooses PDF, **Then** a document with the title, the filters, the time it was generated, the tables and the totals downloads, with figures equal to the screen.
10. **Given** the query fails or the download is blocked, **Then** an error with retry is shown, no file with stale or partial data is produced, and no record changes (UC-20 A7).

---

### Edge Cases

- Draft fields are kept on every error, including server-side errors and a lost connection.
- Unlimited capacity with a numeric value typed is treated as unlimited and the number is dropped, with a visible note.
- A session removed so that the minimum attended sessions exceeds the session count: the requirement is revalidated and the manager must correct it before saving.
- Editing a Completed or Cancelled activity (terminal states, BR-ACT-06): refused.
- Capacity reduction that is applied while someone registers: the outcome is decided by the server in one transaction (BR-ADM-10); the screen shows the final state.
- Two announcements submitted twice by a double click: one is published (submit is disabled while pending).
- A disabled manager account or a revoked `activity.manage` permission with a still-valid token: refused by the server on the next call.
- Student year eligibility with no matching student: the activity still publishes; eligibility only filters visibility.
- A schedule change that moves only the start time: the cancellation deadline is recalculated and registrants are notified, like any other schedule change.
- An attempt to set the cancellation deadline by hand: not supported; the deadline is calculated by the server and shown read-only.
- A report period that crosses semesters: the period filter, not the semester, decides what is counted.
- Import with invalid rows (UC-18 A11): invalid rows are listed with reasons and are not created; the valid rows can still be confirmed.
- Import file that is empty, too large, has an unknown column set, or is not CSV or XLSX: refused with a clear message and nothing stored beyond the review session.
- Import row for another department's organization, an unknown category or semester, or a missing required value: rejected with the reason per row.
- Two managers import the same file, or the same file is confirmed twice: the second confirmation is refused because the session is already confirmed; activities are never duplicated by a repeated confirm.
- A cell that starts with `=`, `+`, `-` or `@` in a CSV export is written as text so a spreadsheet does not run it.
- Vietnamese names, titles and filters appear correctly in both the CSV and the PDF.

## Requirements *(mandatory)*

### Functional Requirements

**Access and scope (all stories)**

- **FR-001**: Every operation of this feature MUST be allowed only for accounts with the `manager` role and the required permission; the server MUST check in this order: method, token, account active, permission, content type (middleware), organization or activity scope (service), validation, state.
- **FR-002**: Activity writes (create, edit, publish, lifecycle change, capacity confirmation, announcements) MUST be allowed only when the manager is linked to the activity through `ActivityManage`; a manager of the same department without that link is refused. Creating an activity places it in an organization where the creator has an active `OrganizationMember` membership and links the creator in `ActivityManage`. Department report reads MUST require an active `OrganizationMember` membership in that department.
- **FR-003**: A request for an activity the manager is not linked to, or for another department's data, MUST return 403 (or 404 where the contract hides existence) and MUST be audited. Test fixtures MUST include a second manager in the department but not in `ActivityManage` for the activity, and a third manager with neither link; both MUST be refused the activity's writes.
- **FR-004**: Administrators and students MUST NOT be able to use manager operations; activity operations require `activity.manage` and report operations require `activity.reports.view`, and both are listed in the access matrix; the UI MAY hide them but is not a boundary.
- **FR-005**: Every screen MUST implement loading, empty and error states, handle 401 (re-authenticate) and 403 (forbidden state), and pass the automated accessibility check.
- **FR-006**: Every mutation MUST show a pending state, block double submit, and show success or error.

**UC-18 Manage activities**

- **FR-010**: Managers MUST see a list of the activities of their unit with title, status, dates, registrations against capacity, filterable by status, with pagination.
- **FR-011**: Managers MUST be able to create and edit a draft with: description, category, specialized topic (A, B or Neither), one or two consecutive semesters, a scoring semester, eligibility by enrollment year (for example 2024, not year of study) and faculty, registration period, the calculated cancellation deadline (shown, not editable), waiting-list availability, limited or unlimited capacity, and sessions (start, end, online/offline/hybrid, location and/or link, optional session capacity) plus the minimum attended sessions (BR-ACT-14, 18, 19).
- **FR-012**: The server MUST validate: start before end for each session; registration opening before closing; positive limited capacity; at most two consecutive semesters; scoring semester within the activity's semesters; waiting list only for a single-session activity; minimum attended sessions between 1 and the session count; online sessions with a link, offline with a location, hybrid with both. On any failure it MUST keep the stored data unchanged and return field-level errors.
- **FR-013**: Publishing MUST check that all fields required by BR-ACT-02 are present and valid; on failure the activity stays a Draft and the reasons are listed. A published activity MUST become visible to eligible students only; a draft MUST never be.
- **FR-014**: Managers MUST be able to import activities from a CSV or XLSX file (UC-18 A11, NFR-COM-04) in two steps: upload and validate, then review and confirm. Every row MUST pass the same rules as a manual create (FR-011, FR-012) and the scope rules (FR-002); invalid rows MUST be rejected with a reason per row; valid rows MUST be created as drafts together in one transaction with one audit entry per row (FR-020). Import never publishes. The administrator import screens keep working unchanged (UC-29, UC-30).
- **FR-015**: Lifecycle changes MUST follow BR-ACT-06 exactly: Draft to Published to Ongoing to Completed, and Cancelled from Draft, Published or Ongoing; Completed and Cancelled are terminal.
- **FR-016**: Reducing capacity below the confirmed count MUST require explicit confirmation from the manager. On confirmation, the excess confirmed participants (the most recently registered first) MUST be moved to the front of the waiting list and notified when the waiting list is enabled (BR-ACT-13); when the waiting list is off, they MUST be cancelled and notified (D-016), so confirmed never exceeds capacity.
- **FR-017**: A change to the schedule or location, a cancellation, or a capacity reduction of a published or ongoing activity MUST queue notices (the types in the data-model notification table), and MUST be saved even if queuing a notice fails (reported separately). Moving an activity to Ongoing or Completed, and raising its capacity, send no notice (D-028).
- **FR-018**: When the schedule changes (start, end, or both), the cancellation deadline MUST be recalculated per BR-REG-19 (default 72 hours before the start, never after the end) and affected registrants MUST be notified. The deadline is calculated by the server; managers cannot set or override it in this release.
- **FR-019**: Concurrent edits MUST be detected; a stale save MUST be refused and the latest state shown.
- **FR-020**: Every activity create, edit, publish, lifecycle change and capacity confirmation MUST write an audit entry with who, what, when, and the before and after values.

**UC-19 Announcements**

- **FR-030**: Managers MUST be able to list, create and publish an announcement (title and message) for an activity they manage.
- **FR-031**: Publishing MUST validate title and message, ownership (BR-ACT-11) and that the activity is available; a published announcement MUST appear on the activity detail page (BR-ACT-15).
- **FR-032**: Announcements are create-and-list only. Editing, withdrawing and version history of a published announcement are out of scope for this release (UC-19 A7).
- **FR-033**: Publishing MUST queue one in-app notification per affected registrant and follower; email delivery is attempted separately; a failure of notification or email MUST NOT undo the announcement and MUST be reported with a retry (UC-19 A6).
- **FR-034**: Every announcement MUST write an audit entry.

**UC-20 Reports**

- **FR-050**: Managers MUST be able to choose a scope (one of their activities linked through `ActivityManage`, or their department), a period and a report area (activities: totals and status breakdown; registrations: registrations, attendance and verified participation; training-scores: distribution), and see, across the areas: total activities; registrations by Confirmed, Waitlisted and Cancelled (never summed); attendance; verified participation; and the training-score distribution (verified awards only), as tables and charts with totals and breakdowns.
- **FR-051**: Figures MUST come from the current authorized data only; no data MUST show zero and an empty state; an invalid period MUST be refused before the request; a failed aggregation MUST show an error with retry and no stale values.
- **FR-052**: Managers MUST be able to export each report area (activities, registrations, training-scores) as CSV (UC-20 A6): the same query, scope, period and filters as the screen, UTF-8 with a byte order mark, English header names, cells that could be read as formulas written as text.
- **FR-054**: Managers MUST be able to export each report area as PDF (UC-20 A6): generated by the server from the same query, with a title, the filters, the time it was generated, the tables and the totals, and Vietnamese text shown correctly. A failed or blocked download (UC-20 A7) shows an error with retry.
- **FR-055**: Every export MUST use the same permission and scope checks as the screen, MUST NOT be cached, MUST be sent as an attachment, MUST NOT change any record, and MUST return an error instead of a file when the query fails; stale or partial data MUST never be exported (UC-20 A7).
- **FR-053**: Report requests are read-only, require `activity.reports.view`, are restricted to the manager's activities and department, and MUST answer in under 3 seconds on the seed data (NFR-PER-01).

### Key Entities

- **Activity**: an event owned by one organizational unit, with a lifecycle status, one or two consecutive semesters, a scoring semester, a topic, capacity (limited or unlimited), registration and cancellation periods, a waiting-list setting, eligibility (enrollment years, faculties) and a minimum attended sessions value.
- **Session (activity schedule)**: one scheduled slot of an activity with start, end, access mode, location and/or link, and optional capacity.
- **Announcement**: a title and message published by a manager for one activity, shown on the activity detail page.
- **Notification / delivery**: an in-app message per recipient with a separate email delivery state, so a delivery failure never changes the announcement or the activity.
- **Audit entry**: who, what, when, before and after for each change.
- **Activity report**: computed, read-only figures for one activity or a department over a period, by area.
- **Import session**: the review step of an activity import (rows, per-row results, status), stored as a manager import session of its own, separate from the admin import sessions.
- **Exported report**: a CSV or PDF file produced on request from the same figures; never stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A manager can create, save and publish a valid activity in under 5 minutes, without help.
- **SC-002**: 100% of invalid drafts are refused with the offending field named and every typed value kept; 0 invalid activities become visible to students.
- **SC-003**: 100% of requests for another unit's data are refused, in every operation of the access matrix.
- **SC-004**: Every figure on the reports screen equals the direct SQL count on the seed data, for one activity and for the department.
- **SC-005**: Reports answer in under 3 seconds on the seed data.
- **SC-006**: A published announcement is visible on its activity detail page within 5 seconds and creates exactly one notification per recipient; a forced notification failure leaves the announcement published.
- **SC-007**: Every activity change and announcement has an audit entry with who, what, when, before and after.
- **SC-008**: Every screen has loading, empty and error states, 401 and 403 handling, and 0 accessibility violations in automated checks.
- **SC-009**: Switching between mock and real mode needs configuration only; the manual run of UC-18, UC-19 and UC-20 against the Docker database passes.
- **SC-010**: An import of 100 valid activity rows is reviewed and confirmed in under 3 minutes of manager time; every invalid row is listed with its reason; 0 invalid rows are created.
- **SC-011**: For each report area, the CSV and PDF figures equal the screen for the same scope and period, and a file downloads in under 5 seconds on the seed data; a failed query never produces a file.

## Assumptions

- The three roles stay `student`, `manager`, `administrator`; one role per account.
- The admin audit log table and viewer exist and are reused; this feature writes new entries only.
- A manager is a user with the `manager` role who holds `activity.manage` (writes) or `activity.reports.view` (reports); scoping follows the Clarifications.
- Dates and times are shown in Vietnam time and stored with time zone.
- Categories, semesters, faculties and scoring criteria are read through existing or new read-only lookups; the manager never edits them.
- Existing student-facing registration, follow and notification-reading features are reused unchanged.
- One import row describes one activity with one session; activities with several sessions are completed by editing the draft after import (D-013).

## DB, Config and Environment Changes (to confirm in the plan)

The current schema cannot hold UC-18 as written. A migration `activity_schema.sql` (additive, idempotent, run order in `src/db/README.md`) is required for at least:

- `Activity`: second semester, scoring semester, specialized topic, cancellation deadline, waiting-list flag, minimum attended sessions, a version for concurrent edits, and nullable capacity for unlimited (today `capacity` is `NOT NULL` and positive).
- `ActivitySchedule`: access mode (online/offline/hybrid), access link, optional session capacity (today only `location` exists and it is required).
- `ActivityEligibleYear` (new table): eligible enrollment years; `ActivityEligibility` (faculties) is unchanged.
- Announcements: no status or edit-history columns are needed (no editing in this release).
- Imports: the existing import session table's resource check is widened in the database so manager import sessions can be stored; the admin application code does not use the new value and refuses such sessions.
- Permissions: the new code `activity.reports.view` is added by migration and granted to the manager role only (not students or administrators). `reports.view` is administrator-only and opens the system-wide admin reports, so it is not reused. The change is noted in `pr-notes.md` as a DB change.

New env vars: none. New server dependency: one PDF library and one embedded Unicode font file (see the plan). Docker or Compose changes: the new migration in `docker-init`, and the font under the server image's assets (no compose change).

## API Gaps

The contract (v1.4.0) has **no** operation for any of this feature: no manager activity list, create, edit, publish or lifecycle; no announcements; no manager reports; no read lookups for a manager's scope. It also has no student-facing activity list or detail. Every gap below becomes a contract-first task in this feature (version bump, `openapi-changes.md`); the contract tasks are listed in the plan and are not implemented yet. After D-012 gaps 02 and 05 are in scope again (the old gaps 08 and 09 were merged into 05 and 02, and the table is in numeric order):

| Gap | Needed by | Note |
|-----|-----------|------|
| API-GAP-ACT-01 | UC-18 | Manager activity list, create, read, update, publish, lifecycle, capacity confirmation, with a version/ETag for concurrent edits |
| API-GAP-ACT-02 | UC-18 A11 | Activity import: upload and validate, review, confirm, cancel and a downloadable CSV column template, on the manager's own `/manager/imports` family (D-012, D-015). Merges the earlier gaps 02 and 09 |
| API-GAP-ACT-03 | UC-19 | Announcements list and create, with notification outcome in the response |
| API-GAP-ACT-04 | UC-20 | Manager reports for activity and department, same shape as the admin report responses where possible |
| API-GAP-ACT-05 | UC-20 A6/A7 | Report export: CSV and PDF per report area, same query and filters as the screen (D-012). Merges the earlier gaps 05 and 08 |
| API-GAP-ACT-06 | UC-18 | Read-only lookups for the manager: own unit(s), categories, semesters, faculties |
| API-GAP-ACT-07 | UC-18, UC-19 | Student read of published activities and of announcements on the detail page (owned by the registration/landing group) |

## Delivery Notes (for the PR description and team demo)

- **Branch**: not created by this step. Per the request, start it from the latest `dev` once the system-admin PR is merged, or from `feat/system-admin` if it is not; say which in `pr-notes.md`.
- **DB**: new migration and a new permission code (affects every teammate's Docker database).
- **Overlaps to verify after merge**: the activities list and detail pages and `GET /activities/landing` (which returns 404 today) belong to the landing/registration work; the "published is visible to eligible students" and "announcement appears on the detail page" checks depend on them. Navigation already lists "Activity Management" for managers as coming soon. The admin reports layout is reused, not changed; the admin import code is changed only by one guard (D-015). The registration group's endpoints are reused for waiting-list moves and notices.
- **Known gap carried over**: disabled accounts with a valid token can still reach some non-admin routes (KG-01 from the system-admin work); manager operations here re-check the account on every call.
