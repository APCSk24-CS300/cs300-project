# Feature Specification: Activity Management (Activities, Announcements, Activity Reports)

**Feature Branch**: `feat/activity-management` (not created yet; see Delivery Notes)

**Created**: 2026-12-01

**Status**: Draft (clarified 2026-12-01, scope amended by D-012, in implementation; amended 2026-12-02 by D-046 to D-061: rich content, attachments, scope hierarchy, see Change Log)

**Use cases**: UC-18 (Manage activities), UC-19 (Publish activity announcements), UC-20 (View activity statistics and reports)

**Business rules**: BR-ACT-01 to BR-ACT-06, BR-ACT-11 to BR-ACT-19, BR-ACT-23, BR-REG-19, BR-NOT-01, BR-ADM-10

**Input**: Full-stack functional group for the Activity Manager: manage activities in their organizational unit, publish announcements to an activity's registrants and followers, and view statistics and reports for their activities and department. Contract: `docs/api/openapi.yaml` v1.4.0. Role: **manager only**. (contract version superseded, see Amendment 2026-12-02)

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-02 | Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback: activity descriptions and announcements become structured rich text with an allowlist, managers attach PDF and image files that eligible students can download, and manager scope follows the organization hierarchy (club, faculty, office). | D-046 to D-061 (D-055 supersedes D-005) | spec.md (Change Log; Overview out-of-scope list; Clarifications session 2026-12-02; FR-002, FR-003 rewritten; FR-007, FR-008, FR-009, FR-021 to FR-027 added; FR-010, FR-011, FR-030, FR-031, FR-050 changed; Edge Cases; Key Entities; SC-003 changed, SC-012 to SC-014 added; Assumptions; DB, Config and Environment Changes; API Gaps ACT-08 to ACT-10; Delivery Notes); plan.md (Change Log; Summary; Technical Context dependencies; Constitution Check re-run; overlap table; contract tasks C-25 to C-33); data-model.md (release-1 additions); contracts/manager-api.md (operations for contract 1.6.0); checklists/requirements.md (notes); decisions.md (D-046 to D-061, D-005 marked superseded); pr-notes.md (DB, volume, env, dependencies, overlaps) | tasks.md NOT changed (no /speckit-tasks run). New work for the next /speckit-tasks: migration additions, contract 1.6.0 (C-25 to C-33), rich-content validator and editor, attachment pipeline, scope rework (replaces the D-005 checks already built in Phases 2 to 6), admin assignment screen, new fixtures. Gaps ACT-08, ACT-09, ACT-10 added as planned operations. T070 stays open and must be re-run after this work. | 1f1f94d |
| 2026-12-02 | Open points closed, rework phase and release-1 task list: product owner confirmed the office override, split the inline-image cap from the file cap, confirmed the student download statuses and the hierarchy limit, and required the D-055 rework as its own phase first. | D-062 to D-070 | spec.md (Change Log; FR-009, FR-024; Edge Cases; SC-013); plan.md (Change Log; amendment: audit marker, inline cap, bundle budget confirmed, contract correction); decisions.md (D-062 to D-070; D-050, D-051, D-052, D-057 headings marked); data-model.md (caps, audit marker); contracts/manager-api.md (caps); pr-notes.md (known limit, correction of the faculty_unit finding); tasks.md (Change Log, cut order, Phases 8 to 13, T078 to T135) | Tasks T078 to T135 added (58): Phase 8 rework T078 to T094 (never cut), Phase 9 scope on screen and admin memberships T095 to T102, Phase 10 rich content T103 to T114, Phase 11 attachments T115 to T128, Phase 12 import and export under the new rules T129 to T130, Phase 13 polish T131 to T135. T001 to T077 unchanged; T070 still open and repeated by T094 and T132. The faculty_unit contract fix is task T090 (needs code, so not done in this docs commit). | 0b1ad73 |
| 2026-12-02 | Analyze fix C1: Contract task T083a added before T084: rewrite the scope wording of the manager operation descriptions in openapi.yaml to the organization-tree rule and the office override, in the same 1.6.0 bump as T090. | D-071 | tasks.md (T083a, T090); plan.md (Amendment, contract tasks); decisions.md (D-071) | New task T083a; T090 reuses the 1.6.0 bump | 63eab54 |
| 2026-12-02 | Analyze fix C2: Task T079a added: file one design-doc issue for OrganizationMember.scope_level, Organization.parent_organization_id, ActivityAttachment and the rich-text JSONB columns. | D-072 | tasks.md (T079a); pr-notes.md (issue link placeholder); decisions.md (D-072) | New task T079a | 63eab54 |
| 2026-12-02 | Analyze fix I1: Inline images are served to students under the activity visibility rule and stay out of the downloadable list. | D-073 | spec.md (FR-026, Edge Cases); tasks.md (T119); data-model.md; contracts/manager-api.md (row 30); decisions.md (D-073, D-052 and D-064 headings marked) | T119 changed (two new test cases) | 63eab54 |
| 2026-12-02 | Analyze fix U1: Files and images are fetched through api-client with the bearer token and shown through blob URLs revoked on unmount. | D-074 | plan.md (Amendment, client); tasks.md (T111, T125, T126); decisions.md (D-074) | T111, T125, T126 changed; new blob-URL render test in T126 | 63eab54 |
| 2026-12-02 | Analyze fix U2: Seed parent-mapping table added with the club and department parents marked [NEEDS INPUT]; T078 blocked until it is complete; spec assumption revised. | D-075 | data-model.md (Seed organization parents); spec.md (Assumptions); tasks.md (T078, Dependencies); decisions.md (D-075) | T078 BLOCKED [NEEDS INPUT] | 63eab54 |
| 2026-12-02 | Analyze fix U3: StarterKit runs with Link, Underline, CodeBlock, Blockquote and Strike disabled and the Link extension registered once. | D-076 | tasks.md (T110); plan.md (Amendment, dependencies); decisions.md (D-076, D-046 heading marked) | T110 changed | 63eab54 |
| 2026-12-02 | Analyze fix U4: Attachments change only on Draft, Published and Ongoing activities; Completed and Cancelled are read-only; no notices for file changes in release 1. | D-077 | spec.md (FR-024, FR-025, Edge Cases); tasks.md (T118); data-model.md; contracts/manager-api.md; decisions.md (D-077) | T118 changed (one test per state) | 63eab54 |
| 2026-12-02 | Analyze fix U5: Overlap row for the student-page owner (landing and registration group); release 1 delivers the API and an exported component only. | D-078 | plan.md (overlap table); pr-notes.md; decisions.md (D-078) | No task change | 63eab54 |
| 2026-12-02 | Analyze fix U6: Deleting an inline image used by a published description or announcement is refused with 409 ATTACHMENT_IN_USE. | D-079 | spec.md (FR-025, Edge Cases); tasks.md (T118); data-model.md; contracts/manager-api.md; decisions.md (D-079) | T118 changed (new test) | 63eab54 |
| 2026-12-02 | Analyze fix I2: Correction of the D-062 test references to T082 and T083 (meaning unchanged). | D-080 (corrects D-062) | decisions.md (Change Log correction row, D-080) | None | 63eab54 |
| 2026-12-02 | Analyze fix I3: T089 wording: lookup shape unchanged until T095/T098. | - | tasks.md (T089) | T089 wording only | 63eab54 |
| 2026-12-02 | Analyze fix I4: Superseded markers on the old scope and contract-version lines. | - | plan.md (Summary item 3, Constitution Check row IV); spec.md (Input line) | None | 63eab54 |
| 2026-12-02 | Analyze fix D1: The "Total new operations: 23" line of the contract plan marked superseded. | - | contracts/manager-api.md | None | 63eab54 |
| 2026-12-02 | Analyze fix A1: summary.label format defined in T095. | D-081 | tasks.md (T095); decisions.md (D-081) | T095 changed | 63eab54 |
| 2026-12-02 | Analyze fix P1: Plan notes that T094 and T132 need the user present. | - | plan.md (Amendment) | None | 63eab54 |
| 2026-12-02 | Analyze re-run fix N1: Contract task T115 now also documents 409 `ATTACHMENT_IN_USE`, 409 `INVALID_STATE` on upload and delete, and inline images on the student download. | D-073, D-077, D-079 | tasks.md (T115) | T115 changed | 399e69f |
| 2026-12-02 | Analyze re-run fix N2: Implementation tasks carry the attachment rules: T122 (status rule, in-use refusal, inline images for students), T123 (inline images out of `files`), T125 (MSW handlers mirror the rules). | D-073, D-077, D-079 | tasks.md (T122, T123, T125) | T122, T123, T125 changed | 399e69f |
| 2026-12-02 | Analyze re-run fix N4: Rich-document vectors include an image that references a deleted attachment (refused on save). | D-079 | tasks.md (T105) | T105 changed | 399e69f |
| 2026-12-02 | Analyze re-run fix N5: Checklist note records the open [NEEDS INPUT] marker of D-075 in the spec assumptions. | D-075 | checklists/requirements.md (Notes) | None | 399e69f |
| 2026-12-02 | Final analyze fix U2: Provisional parent mapping (from the pending spreadsheet activity-parent-mapping.xlsx) written into the table; T078 unblocked; follow-up task T136 added. | D-082 | data-model.md (Seed organization parents); spec.md (Assumptions); tasks.md (T078, T136, Dependencies); pr-notes.md; decisions.md (D-082, D-075 heading marked) | T078 unblocked; T136 added (post-merge) | 08a94e9 |
| 2026-12-02 | Final analyze fix A2: The "Organization managers" admin screen shows each organization's parent as read-only. | D-083 | spec.md (FR-008); plan.md (overlap row); tasks.md (T095, T101); contracts/manager-api.md; decisions.md (D-083) | T095, T101 changed | 08a94e9 |
| 2026-12-02 | Refined rich-text editor and previews: underline, strikethrough, eight text colours, heading 1 and horizontal rule allowed; description and page previews; read-only HTML source; the first image saves a draft. | D-091 to D-095 | spec.md (Change Log; Edge Cases; FR-021 changed; FR-028, FR-029 added); decisions.md; plan.md; tasks.md; samples/rich-doc-cases.json | T137 to T146 added and done; browser checks join the walk-through | 95518eb |
| 2026-12-02 | Text alignment in the editor: paragraphs and headings may be aligned left, center, right or justified. | D-096 | spec.md (Change Log; FR-021 changed); decisions.md; plan.md; tasks.md; samples/rich-doc-cases.json | T147 to T150 | 78c68f2 |
| 2026-12-02 | Inline images keep their shape and can be aligned. | D-097 | spec.md (Change Log; FR-021 changed); decisions.md; plan.md; tasks.md; samples/rich-doc-cases.json | T151 to T153 | 1ee6c74 |
| 2026-12-03 | Amendment, shipped on `feat/permission-model`: parent-scope changes are marked in the audit trail and shown in a new History tab; notifying the child organization is deferred. | D-099 to D-104 | spec.md (Change Log; FR-056 to FR-059; API Gaps note); plan.md; tasks.md (Phase 15, T154 to T161); decisions.md; pr-notes.md; contract 1.7.0 | New tasks T154 to T161; one new read operation; no migration | commit "feat(manager): show cross-scope activity edit history" |

## Overview

Activity Managers get one working area, running against the real server and database, to:

1. create, edit, publish and move activities through their lifecycle (UC-18);
2. announce changes and information to the people attached to an activity (UC-19);
3. see statistics and reports for one activity or for an organization in their scope (UC-20).

This is a complete functional group: screens, server behavior, data changes, contract changes and tests. The server is the only authorization boundary; screen-level role checks only show, hide or redirect (constitution IV). Administrators keep their existing admin screens and are not changed.

**Reuse, do not rebuild**: the shared CSV/XLSX parsers and the `ImportWizard` screen for activity import (UC-18 A11), through separate manager routes that leave the admin import code unchanged apart from one guard (D-015); the activity, schedule, registration, attendance, participation, announcement, notification and audit tables already in `src/db/schema.sql`; the admin reports layout for charts and tables; the existing permission code `activity.manage`; the shared UI (`Dialog`, `ConfirmDialog`, `FormField`, `Select`, `DataTable`, state views).

**Out of scope**: registration and participation review flows (other groups: reuse their endpoints, do not reimplement); AI features; configuration of categories and criteria (read only here, owned by the admin group); student-facing activity discovery, registration and activity detail pages (owned by other groups, see Overlaps) apart from the single read in API-GAP-ACT-07. Also out of this release: editing a published announcement and its version history (UC-19 A7); manual override of the cancellation deadline (UC-18 A17). Deferred after release 1 (D-046, D-050, D-056): video or embed content, tables and custom blocks in rich text; attachment versioning and replacing a file; an approval workflow between club, faculty and office; editing the organization hierarchy on screen.

**Amended scope (D-012)**: activity import from CSV/XLSX (UC-18 A11) and report export as CSV and PDF (UC-20 A6/A7) are **in** this release; they replace the earlier D-002 and D-003 decisions.

**Story dependencies**: US1 stands alone. US2 needs an existing published activity (from US1 or seed data). US3 reads existing registrations, attendance and participation, so it can be built and tested on seed data without US1 or US2.

## Clarifications

### Session 2026-12-01

- Q: What happens to the cancellation deadline when the schedule changes (UC-18 A17)? → A: Any schedule change, including a start-only change, recalculates the cancellation deadline per BR-REG-19 and notifies affected registrants. Manual override of the deadline is not supported in this release (out of scope). (D-001)
- Q: Is report export in this release (UC-20 A6/A7)? → A: Yes (amended by D-012, replaces D-002). Both CSV and PDF, for each report area (activities, registrations, training-scores). CSV: same query and filters as the screen, UTF-8 with BOM, English header names. PDF: server-generated, with title, filters, generated time, tables and totals, from the same query. Export never changes data and is refused with an error, never stale data, when the query fails. (D-012)
- Q: Does activity import (CSV/XLSX) reuse the admin import engine in this release (UC-18 A11)? → A: Yes for the file parsers and the review screen (amended by D-012, replaces D-003), but separated by D-015: the manager import has its own `/manager/imports` resource, routes, controller, service and repository, and the admin import code gains no `activities` resource. The admin import routes refuse any manager import session with 403 `FORBIDDEN`. Each valid row goes through the same rules as a manual create; invalid rows are rejected with reasons; valid rows are applied together in one transaction with one audit entry per row. (D-012, D-015)
- Q: Can a published announcement be edited (UC-19 A7)? → A: No. Announcements are created and published only; no edit, no version history (out of scope). (D-004)
- Q: How is a manager scoped? → A: Activity writes (create, edit, publish, lifecycle, announcements) require the manager to be linked to the activity through `ActivityManage`. Department report reads require an active `OrganizationMember` membership in the department. A manager in the department but not in `ActivityManage` for an activity, and a manager with neither link, are both refused that activity's writes; both are test fixtures. (D-005; superseded on 2026-12-02 by D-055, see the next session)
- Q: Which permission guards manager reports? → A: A new code `activity.reports.view`, added by migration and granted to the manager role only. `reports.view` is not reused. It is part of the access matrix and noted as a DB change in the PR. (D-006)

### Session 2026-12-02

- Q: In what form are the activity description and announcement messages written and stored? → A: As a structured rich-text document (Tiptap JSON, D-046) with an allowlist of paragraphs, headings of levels 2 and 3, bold, italic, bullet and numbered lists, links and images; anything else is refused as a whole and nothing is stored. Links must be https (D-047). Images are the activity's own uploaded attachments, never external URLs (D-048). Manager and student views use the same read-only renderer; no raw HTML is ever inserted. Video, embeds, tables and custom blocks are deferred.
- Q: Can a manager attach files to an activity, and can students open them? → A: Yes. PDF, PNG, JPEG and WEBP only, at most 10 MB per file and 10 per activity, type checked from the file content (D-050, D-051). Delete is soft and audited. A student downloads a file only when the activity is visible to students and the student is eligible, as for the detail page (D-052). Images used inside the text are attachments marked inline and listed apart from the downloadable files. Versioning and replacing a file are deferred.
- Q: How is a manager scoped now? → A: By the organization hierarchy (D-053 to D-055, supersedes D-005): a CLUB manager covers the club; a FACULTY manager covers the faculty, its departments and its clubs; the OFFICE (Student Affairs Office) covers everything. The server derives scope from the database on every request. Reads need the activity's owning organization in scope; writes also need the `ActivityManage` link, except that the office may edit any activity directly with an audit row (D-057). The administrator assigns managers to organizations with a scope level (D-058, overlap with UC-29). The manager sees the scope on the list page and chooses the owning organization from it on create (D-059).
- Q: Does a faculty manager need the office to approve a club activity? → A: No in release 1. Publishing is done by the owning scope; an approval workflow is deferred (D-056).
- Q: Can an office manager edit a club activity directly? → A: Yes, with an audit row that records the office basis (D-057).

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
11. **Given** an activity or organization outside the manager's scope (FR-002), **Then** the server returns 403 (or 404 where the contract hides existence) for every read and write.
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

A manager opens **Activity Reports**, chooses a scope (one of their activities, or an organization in their scope), a period and one of three report areas (activities, registrations, training-scores), and sees total activities, registrations split into Confirmed, Waitlisted and Cancelled, attendance, verified participation, and the training-score distribution, in tables and charts with totals and breakdowns. For each area they can download the same figures as a CSV or a PDF file (UC-20 steps 5 and 6).

**Why this priority**: Read-only and independent of the other stories, so it comes last, but it is required by UC-20 and the acceptance criteria.

**Independent Test**: On the seed data, compare every figure for one activity and for the department with direct SQL counts, and check the response time.

**Acceptance Scenarios**:

1. **Given** an organization in scope with activities, **When** the manager picks that organization and a period, **Then** totals and breakdowns match the SQL counts, Confirmed, Waitlisted and Cancelled are never added together, and unverified participation is excluded from awarded-score statistics.
2. **Given** one activity as scope, **Then** the same measures are shown for that activity only.
3. **Given** an end date before the start date, **Then** the screen asks for a correction and does not call the server.
4. **Given** no activities or no data in the period, **Then** zeros and an empty state are shown, never an estimate.
5. **Given** the aggregation fails, **Then** an error with retry is shown and no earlier values stay on screen.
6. **Given** an activity or organization outside the manager's scope, **Then** access is denied (403/404).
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
- Import row for an organization outside the manager's scope, an unknown category or semester, or a missing required value: rejected with the reason per row.
- Two managers import the same file, or the same file is confirmed twice: the second confirmation is refused because the session is already confirmed; activities are never duplicated by a repeated confirm.
- A cell that starts with `=`, `+`, `-` or `@` in a CSV export is written as text so a spreadsheet does not run it.
- Vietnamese names, titles and filters appear correctly in both the CSV and the PDF.

- Rich text with a script tag, an unknown node, a heading of level 4, a colour outside the palette, an http or javascript link, or an external image is refused as a whole; the typed text stays in the form (FR-021 to FR-023).
- An upload renamed from `.exe` to `.pdf`, a file over 10 MB, an 11th downloadable file, a 21st inline image, or a declared type that disagrees with the content is refused with the reason (FR-024).
- An upload or delete on a Completed or Cancelled activity is refused (FR-025). Deleting an inline image that a published description or an announcement uses is refused (FR-025).
- An eligible student opens a published activity whose description has an inline image: the image shows, and it is not in the downloadable list (FR-026, FR-027).
- A student asks for an attachment of a draft, of an activity they are not eligible for, or a deleted attachment: 404, nothing revealed (FR-026).
- A club manager opens an activity of another club, or a faculty manager one of another faculty: refused and audited (FR-003). A faculty manager reads a club activity of their faculty but cannot edit it without an `ActivityManage` link; the office can (FR-002, FR-009).
- A manager whose membership was ended loses the scope on the very next request (FR-002).

## Requirements *(mandatory)*

### Functional Requirements

**Access and scope (all stories)**

- **FR-001**: Every operation of this feature MUST be allowed only for accounts with the `manager` role and the required permission; the server MUST check in this order: method, token, account active, permission, content type (middleware), organization or activity scope (service), validation, state.
- **FR-002**: Scope MUST follow the organization hierarchy (D-055): a manager holds one or more active memberships, each with a scope level that matches the organization (club, faculty, office). A CLUB membership covers that club; a FACULTY membership covers the faculty and every organization below it (its departments and clubs); an OFFICE membership covers every organization. The server MUST derive the scope from the database on every request, never from the client. Reading an activity or its reports MUST require its owning organization to be in scope. Activity writes (create, edit, publish, lifecycle change, capacity confirmation, announcements, attachments) MUST also require an `ActivityManage` link, except for an OFFICE manager (FR-009). Creating an activity MUST place it in an organization in the creator's scope and link the creator in `ActivityManage`. Report reads for an organization MUST require that organization in scope.
- **FR-003**: A request for an activity outside the manager's scope, or a write without the required link, MUST return 403 (or 404 where the contract hides existence) and MUST be audited. Test fixtures MUST include: a manager in the activity's organization but not in `ActivityManage` (refused writes, allowed reads); a manager with no membership in scope (refused reads and writes); a club manager, a faculty manager whose faculty contains that club, and an office manager, each allowed in scope and refused outside it, for reads and writes.
- **FR-004**: Administrators and students MUST NOT be able to use manager operations; activity operations require `activity.manage` and report operations require `activity.reports.view`, and both are listed in the access matrix; the UI MAY hide them but is not a boundary.
- **FR-005**: Every screen MUST implement loading, empty and error states, handle 401 (re-authenticate) and 403 (forbidden state), and pass the automated accessibility check.
- **FR-006**: Every mutation MUST show a pending state, block double submit, and show success or error.
- **FR-007**: The manager MUST see the scope: the activity list shows a line such as "Managing: Faculty of IT (includes 3 clubs)", and the create form shows the owning organization as a choice limited to organizations in scope (D-059).
- **FR-008**: An administrator MUST be able to assign a manager account to an organization with a scope level matching the organization type, list the assignments of an organization, see each organization's parent (read only, D-083), and end an assignment; ended assignments stay as history and grant no scope (D-058, UC-29 overlap). No other administrator screen changes.
- **FR-009**: There is no approval step between club, faculty and office in this release: a manager with write access to the owning organization publishes (D-056). An OFFICE manager MAY edit any activity directly; the audit entry MUST mark such a write as an office override (D-057, D-062).

**UC-18 Manage activities**

- **FR-010**: Managers MUST see a list of the activities of their unit with title, status, dates, registrations against capacity, filterable by status, with pagination.
- **FR-011**: Managers MUST be able to create and edit a draft with: the owning organization (chosen from the manager's scope, FR-007), a rich-text description (FR-021), category, specialized topic (A, B or Neither), one or two consecutive semesters, a scoring semester, eligibility by enrollment year (for example 2024, not year of study) and faculty, registration period, the calculated cancellation deadline (shown, not editable), waiting-list availability, limited or unlimited capacity, and sessions (start, end, online/offline/hybrid, location and/or link, optional session capacity) plus the minimum attended sessions (BR-ACT-14, 18, 19).
- **FR-012**: The server MUST validate: start before end for each session; registration opening before closing; positive limited capacity; at most two consecutive semesters; scoring semester within the activity's semesters; waiting list only for a single-session activity; minimum attended sessions between 1 and the session count; online sessions with a link, offline with a location, hybrid with both. On any failure it MUST keep the stored data unchanged and return field-level errors.
- **FR-013**: Publishing MUST check that all fields required by BR-ACT-02 are present and valid; on failure the activity stays a Draft and the reasons are listed. A published activity MUST become visible to eligible students only; a draft MUST never be.
- **FR-014**: Managers MUST be able to import activities from a CSV or XLSX file (UC-18 A11, NFR-COM-04) in two steps: upload and validate, then review and confirm. Every row MUST pass the same rules as a manual create (FR-011, FR-012) and the scope rules (FR-002); invalid rows MUST be rejected with a reason per row; valid rows MUST be created as drafts together in one transaction with one audit entry per row (FR-020). Import never publishes. The administrator import screens keep working unchanged (UC-29, UC-30).
- **FR-015**: Lifecycle changes MUST follow BR-ACT-06 exactly: Draft to Published to Ongoing to Completed, and Cancelled from Draft, Published or Ongoing; Completed and Cancelled are terminal.
- **FR-016**: Reducing capacity below the confirmed count MUST require explicit confirmation from the manager. On confirmation, the excess confirmed participants (the most recently registered first) MUST be moved to the front of the waiting list and notified when the waiting list is enabled (BR-ACT-13); when the waiting list is off, they MUST be cancelled and notified (D-016), so confirmed never exceeds capacity.
- **FR-017**: A change to the schedule or location, a cancellation, or a capacity reduction of a published or ongoing activity MUST queue notices (the types in the data-model notification table), and MUST be saved even if queuing a notice fails (reported separately). Moving an activity to Ongoing or Completed, and raising its capacity, send no notice (D-028).
- **FR-018**: When the schedule changes (start, end, or both), the cancellation deadline MUST be recalculated per BR-REG-19 (default 72 hours before the start, never after the end) and affected registrants MUST be notified. The deadline is calculated by the server; managers cannot set or override it in this release.
- **FR-019**: Concurrent edits MUST be detected; a stale save MUST be refused and the latest state shown.
- **FR-020**: Every activity create, edit, publish, lifecycle change and capacity confirmation MUST write an audit entry with who, what, when, and the before and after values.

**Rich content and attachments (UC-18, UC-19)**

- **FR-021**: The activity description and the announcement message MUST be stored as a structured rich-text document limited to paragraphs, headings of levels 1 to 3, bold, italic, underline, strikethrough, a text colour from a fixed palette of eight, bullet and numbered lists, links, images, horizontal rules and line breaks, with an optional alignment (left, center, right or justify) on paragraphs and headings outside lists, and left, center or right on images, which keep their own shape and are never enlarged (format in D-046, D-091, D-092, D-096, D-097). A document with anything else MUST be refused as a whole with the position named; nothing is stored partially or silently cleaned. A plain-text copy is kept for notices, search and import.
- **FR-022**: Links MUST use https; any other scheme (http, javascript, data, relative) MUST be refused. Links open in a new tab without giving the target page access to the opener (D-047).
- **FR-023**: Images in rich text MUST reference an attachment of the same activity; external image addresses MUST be refused. Manager and student views MUST render the document with the same read-only renderer and MUST NOT insert raw HTML. An image whose attachment was deleted shows a placeholder (D-048).
- **FR-024**: While the activity is Draft, Published or Ongoing (D-077), a manager with write access MUST be able to upload attachments to it: PDF, PNG, JPEG or WEBP only, at most 10 MB each; at most 10 downloadable files and, counted separately, 20 inline images per activity (D-063). The type MUST be decided from the file content and agree with the declared type; the file name extension is not trusted. A refused file names the reason (type, size, count).
- **FR-025**: Attachments MUST be stored outside any publicly served location. Deleting an attachment MUST be a soft delete; upload and delete MUST write audit entries; a deleted attachment is never served (D-051). Attachments of Completed and Cancelled activities are read-only, and file changes send no notices in this release (D-077). Deleting an inline image used by the description of a Published, Ongoing or Completed activity, or by an announcement, MUST be refused and say where it is used (D-079).
- **FR-026**: A student MUST be able to download an attachment only when the activity is visible to students and the student is eligible (the same rule as the detail page, D-052); otherwise the answer MUST not reveal that the file or a draft exists. The file MUST be sent as a download with its original name, the browser told not to guess its type, and not cached by shared caches. Managers in scope can open attachments in any status. Inline images are served to students under the same rule, so they show in the student view, but are not listed as downloadable files (D-073).
- **FR-027**: Images used inside rich text MUST be marked inline and listed apart from the downloadable files on the manager and student pages.
- **FR-028**: The description editor MUST be one component with one toolbar offering only what FR-021 accepts, show the state of the selection, work with the keyboard, and keep the typed text when a paste is stripped or a link is refused. On the create form the first image MUST save a draft (D-094).
- **FR-029**: A manager MUST be able to preview the unsaved description, the whole activity page as a student would read it, and the read-only HTML source, without anything being saved, sent or audited (D-093, D-095).
- **FR-056** (amendment of 2026-12-03, ships on `feat/permission-model`): Every audit row of a manager's change to an activity (create, import, edit, publish, lifecycle move, confirmed capacity reduction, announcement, attachment upload and delete) MUST record the actor's organization and the owning organization. When the owning organization is below the actor's own organization, the row MUST also carry `actorScope` `faculty` or `office` (D-099).
- **FR-057**: The manager's activity page MUST have a History tab that lists every recorded change, newest first, with who made it, from which organization, when, and the values of the changed fields before and after. A change made from a parent scope MUST show a badge "Edited by <organization>"; a change from the activity's own scope MUST NOT (D-100).
- **FR-058**: A manager whose scope contains the owning organization, a club manager included, MUST be able to read the whole history of the activity, parent-scope changes included. Outside the scope the activity and its history MUST answer 404 (D-100).
- **FR-059** (deferred): Notifying the child organization of a parent-scope change is NOT part of this feature; it is deferred to the next functional group (D-101).

**UC-19 Announcements**

- **FR-030**: Managers MUST be able to list, create and publish an announcement (title and a rich-text message, FR-021) for an activity they manage.
- **FR-031**: Publishing MUST validate title and message, ownership (BR-ACT-11) and that the activity is available; a published announcement MUST appear on the activity detail page (BR-ACT-15).
- **FR-032**: Announcements are create-and-list only. Editing, withdrawing and version history of a published announcement are out of scope for this release (UC-19 A7).
- **FR-033**: Publishing MUST queue one in-app notification per affected registrant and follower; email delivery is attempted separately; a failure of notification or email MUST NOT undo the announcement and MUST be reported with a retry (UC-19 A6).
- **FR-034**: Every announcement MUST write an audit entry.

**UC-20 Reports**

- **FR-050**: Managers MUST be able to choose a scope (one activity in their scope, or an organization in their scope, FR-002), a period and a report area (activities: totals and status breakdown; registrations: registrations, attendance and verified participation; training-scores: distribution), and see, across the areas: total activities; registrations by Confirmed, Waitlisted and Cancelled (never summed); attendance; verified participation; and the training-score distribution (verified awards only), as tables and charts with totals and breakdowns.
- **FR-051**: Figures MUST come from the current authorized data only; no data MUST show zero and an empty state; an invalid period MUST be refused before the request; a failed aggregation MUST show an error with retry and no stale values.
- **FR-052**: Managers MUST be able to export each report area (activities, registrations, training-scores) as CSV (UC-20 A6): the same query, scope, period and filters as the screen, UTF-8 with a byte order mark, English header names, cells that could be read as formulas written as text.
- **FR-054**: Managers MUST be able to export each report area as PDF (UC-20 A6): generated by the server from the same query, with a title, the filters, the time it was generated, the tables and the totals, and Vietnamese text shown correctly. A failed or blocked download (UC-20 A7) shows an error with retry.
- **FR-055**: Every export MUST use the same permission and scope checks as the screen, MUST NOT be cached, MUST be sent as an attachment, MUST NOT change any record, and MUST return an error instead of a file when the query fails; stale or partial data MUST never be exported (UC-20 A7).
- **FR-053**: Report requests are read-only, require `activity.reports.view`, are restricted to the manager's scope (FR-002), and MUST answer in under 3 seconds on the seed data (NFR-PER-01).

### Key Entities

- **Activity**: an event owned by one organizational unit, with a lifecycle status, one or two consecutive semesters, a scoring semester, a topic, capacity (limited or unlimited), registration and cancellation periods, a waiting-list setting, eligibility (enrollment years, faculties) and a minimum attended sessions value.
- **Session (activity schedule)**: one scheduled slot of an activity with start, end, access mode, location and/or link, and optional capacity.
- **Announcement**: a title and message published by a manager for one activity, shown on the activity detail page.
- **Notification / delivery**: an in-app message per recipient with a separate email delivery state, so a delivery failure never changes the announcement or the activity.
- **Audit entry**: who, what, when, before and after for each change.
- **Activity report**: computed, read-only figures for one activity or an organization in scope over a period, by area.
- **Import session**: the review step of an activity import (rows, per-row results, status), stored as a manager import session of its own, separate from the admin import sessions.
- **Rich document**: the structured text of a description or an announcement message (allowed elements only), with a plain-text copy.
- **Attachment**: a file uploaded to one activity (name, type, size, inline or downloadable, who and when, soft-deleted or not); inline images of rich documents are attachments.
- **Organization hierarchy and membership scope**: organizations of type club, faculty, department or Student Affairs Office with an optional parent; a manager's membership carries a scope level that decides which organizations the manager covers.
- **Exported report**: a CSV or PDF file produced on request from the same figures; never stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A manager can create, save and publish a valid activity in under 5 minutes, without help.
- **SC-002**: 100% of invalid drafts are refused with the offending field named and every typed value kept; 0 invalid activities become visible to students.
- **SC-003**: 100% of requests for data outside the manager's scope are refused, in every operation of the access matrix, including the club, faculty and office fixtures.
- **SC-004**: Every figure on the reports screen equals the direct SQL count on the seed data, for one activity and for an organization (the seeded department).
- **SC-005**: Reports answer in under 3 seconds on the seed data.
- **SC-006**: A published announcement is visible on its activity detail page within 5 seconds and creates exactly one notification per recipient; a forced notification failure leaves the announcement published.
- **SC-007**: Every activity change and announcement has an audit entry with who, what, when, before and after.
- **SC-008**: Every screen has loading, empty and error states, 401 and 403 handling, and 0 accessibility violations in automated checks.
- **SC-009**: Switching between mock and real mode needs configuration only; the manual run of UC-18, UC-19 and UC-20 against the Docker database passes.
- **SC-010**: An import of 100 valid activity rows is reviewed and confirmed in under 3 minutes of manager time; every invalid row is listed with its reason; 0 invalid rows are created.
- **SC-011**: For each report area, the CSV and PDF figures equal the screen for the same scope and period, and a file downloads in under 5 seconds on the seed data; a failed query never produces a file.
- **SC-012**: 100% of rich-text documents with an element, link or image outside the allowlist are refused with nothing stored; 0 raw HTML insertions exist in the client code.
- **SC-013**: 100% of disallowed uploads (wrong content type, over 10 MB, over 10 downloadable files or 20 inline images) are refused; 0 attachments of drafts or of activities a student is not eligible for can be downloaded by a student.
- **SC-014**: For each fixture (club, faculty, office manager), every in-scope read and allowed write succeeds and every out-of-scope one is refused and audited.

## Assumptions

- The three roles stay `student`, `manager`, `administrator`; one role per account.
- The admin audit log table and viewer exist and are reused; this feature writes new entries only.
- A manager is a user with the `manager` role who holds `activity.manage` (writes) or `activity.reports.view` (reports); scoping follows the Clarifications.
- Dates and times are shown in Vietnam time and stored with time zone.
- Categories, semesters, faculties and scoring criteria are read through existing or new read-only lookups; the manager never edits them.
- Existing student-facing registration, follow and notification-reading features are reused unchanged.
- Every club and department has a parent organization: either a faculty or directly the Student Affairs Office; faculties are under the office. The migration sets the parents of the seeded organizations from the table in data-model.md, which is PROVISIONAL until the product owner confirms the spreadsheet (D-082).
- One import row describes one activity with one session; activities with several sessions are completed by editing the draft after import (D-013).

## DB, Config and Environment Changes (to confirm in the plan)

The current schema cannot hold UC-18 as written. A migration `activity_schema.sql` (additive, idempotent, run order in `src/db/README.md`) is required for at least:

- `Activity`: second semester, scoring semester, specialized topic, cancellation deadline, waiting-list flag, minimum attended sessions, a version for concurrent edits, and nullable capacity for unlimited (today `capacity` is `NOT NULL` and positive).
- `ActivitySchedule`: access mode (online/offline/hybrid), access link, optional session capacity (today only `location` exists and it is required).
- `ActivityEligibleYear` (new table): eligible enrollment years; `ActivityEligibility` (faculties) is unchanged.
- Announcements: no status or edit-history columns are needed (no editing in this release).
- Imports: the existing import session table's resource check is widened in the database so manager import sessions can be stored; the admin application code does not use the new value and refuses such sessions.
- Permissions: the new code `activity.reports.view` is added by migration and granted to the manager role only (not students or administrators). `reports.view` is administrator-only and opens the system-wide admin reports, so it is not reused. The change is noted in `pr-notes.md` as a DB change.
- Rich content (D-046): `Activity.description_doc` and `ActivityAnnouncement.body_doc` (JSONB); the existing TEXT columns keep a plain-text copy.
- Attachments (D-051): new table `ActivityAttachment` (with `is_inline` and soft delete).
- Scope hierarchy (D-053, D-054): `Organization.parent_organization_id` (nullable, self reference) and `OrganizationMember.scope_level` (club, faculty, office), back-filled for existing manager memberships; parents of seeded organizations set by the migration.

New env vars: `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (added 2026-12-02, D-050). New server dependency: one PDF library and one embedded Unicode font file (see the plan); no server dependency for attachments or rich content. New client dependencies: the Tiptap editor packages (D-049, see the plan). Docker or Compose changes: the new migration in `docker-init`, the font under the server image's assets, and (added 2026-12-02) a named volume for attachment files (D-050).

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
| API-GAP-ACT-08 | UC-18, UC-19 | Rich content: `descriptionDoc` and `bodyDoc` on activity and announcement operations. **Planned operation in contract 1.6.0** (D-046, D-060), no longer an open gap |
| API-GAP-ACT-09 | UC-18 | Attachments: manager list, upload, read, delete; student download. **Planned operations in contract 1.6.0** (D-050 to D-052, D-060), no longer an open gap |
| API-GAP-ACT-10 | UC-18, UC-20, UC-29 | Scope hierarchy: scope fields on `GET /manager/organizations`; implement the existing admin membership operations with a scope level. **Planned in contract 1.6.0** (D-053 to D-059), no longer an open gap |
| API-GAP-ACT-11 | FR-057, FR-058 | Read of an activity's change history. **Planned operation in contract 1.7.0**: `GET /manager/activities/{activityId}/history` (D-100) |

## Delivery Notes (for the PR description and team demo)

- **Branch**: not created by this step. Per the request, start it from the latest `dev` once the system-admin PR is merged, or from `feat/system-admin` if it is not; say which in `pr-notes.md`.
- **DB**: new migration and a new permission code (affects every teammate's Docker database).
- **Overlaps to verify after merge**: the activities list and detail pages and `GET /activities/landing` (which returns 404 today) belong to the landing/registration work; the "published is visible to eligible students" and "announcement appears on the detail page" checks depend on them. Navigation already lists "Activity Management" for managers as coming soon. The admin reports layout is reused, not changed; the admin import code is changed only by one guard (D-015). The registration group's endpoints are reused for waiting-list moves and notices.
- **Overlaps added 2026-12-02**: the admin group's organization membership operations and a new "Organization managers" admin screen (UC-29, D-058); the `Organization` and `OrganizationMember` tables gain columns (D-053, D-054); the AI view keeps reading the plain-text description (D-046); a new Docker volume and env var for attachment files (D-050).
- **Known gap carried over**: disabled accounts with a valid token can still reach some non-admin routes (KG-01 from the system-admin work); manager operations here re-check the account on every call.
