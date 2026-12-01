# Decisions: Activity Management (007)

Each entry records a decision, who made it and why. Entries D-001 to D-006 are the final answers given for the five open clarifications and the permission and scope-cut confirmations (session 2026-12-01). They are not to be asked again.

## D-001 Schedule changes and the cancellation deadline (UC-18 A17)

- **Decision**: Any schedule change, including a change of the start time only, recalculates the cancellation deadline per BR-REG-19 and notifies affected registrants. Manual override of the cancellation deadline is not supported in this release.
- **Effect**: FR-018 rewritten; FR-011 shows the deadline as calculated and not editable; no override field in any API gap; listed as out of scope.
- **Source**: product owner, 2026-12-01.

## D-002 PDF export of reports is out of this release (UC-20 A6/A7) (SUPERSEDED by D-012)

- **Decision**: No report export. Recorded as API-GAP-ACT-08 with no tasks. The reports screen has no export control.
- **Effect**: FR-052 rewritten; moved to out of scope.
- **Source**: product owner, 2026-12-01.

## D-003 Activity import is out of this release (UC-18 A11) (SUPERSEDED by D-012)

- **Decision**: No CSV/XLSX import of activities. Recorded as API-GAP-ACT-09 with no tasks. The admin import engine is not reused for activities in this release.
- **Effect**: FR-014 withdrawn (number kept); import edge case removed; moved to out of scope.
- **Source**: product owner, 2026-12-01.

## D-004 Published announcements cannot be edited (UC-19 A7)

- **Decision**: Announcements are created and published only. No edit, no withdrawal, no version history. Out of scope.
- **Effect**: FR-032 rewritten; no status or edit-history columns for announcements.
- **Source**: product owner, 2026-12-01.

## D-005 Manager scope

- **Decision**:
  - Activity writes (create, edit, publish, lifecycle, capacity confirmation, announcements) require the manager to be linked to the activity through `ActivityManage`.
  - Department report reads require an active `OrganizationMember` membership in the department.
  - Test fixtures: a second manager who is in the department but not in `ActivityManage` for a given activity, and a third who has neither. Both must be refused the activity's writes.
- **Effect**: FR-002, FR-003, FR-050 and FR-053 updated. The plan must say how a newly created activity gets its `ActivityManage` row and organization, and the seed data (which links the demo manager to every seeded activity) needs the extra fixture managers.
- **Source**: product owner, 2026-12-01.

## D-006 New permission `activity.reports.view`

- **Decision**: Add the code `activity.reports.view` by migration and grant it to the manager role only. `reports.view` is not reused, because it is administrator-only and opens the system-wide admin reports. Add it to the access matrix and note it in `pr-notes.md` as a DB change.
- **Effect**: FR-004, FR-053 and the DB section updated.
- **Source**: product owner, 2026-12-01.

## Plan decisions (2026-12-01, judgment calls, open to team review)

## D-007 One student read operation

- **Decision**: add only `GET /activities/{activityId}` (visible statuses, eligible students, announcements embedded, 404 otherwise). List, landing and registration stay with their owners.
- **Why**: the smallest surface that makes "a draft is never visible to students" and BR-ACT-15 testable. If the owning teammate merges the same path first, ours is dropped.
- **Check after merge**: the activities list, detail and `GET /activities/landing` work.

## D-008 Notices are created after the business change commits

- **Decision**: the activity edit or announcement and its audit entry commit first; notifications and pending email rows are created in a second transaction. A failure there is reported in the response and can be retried; it never undoes the change.
- **Why**: UC-19 A6 and FR-017/FR-033. This differs from the `schema.sql` comment (notification commits with the event), which describes registration events.

## D-009 Capacity reduction when the waiting list is disabled

- **Decision**: BR-ACT-13 moves the excess to the waiting list "if enabled" and says nothing else. When it is disabled, the excess most recently confirmed registrations become `cancelled` and are notified, so confirmed never exceeds capacity.
- **Why**: the only reading that keeps NFR-SCA-PHY-03. Needs team confirmation; not a spec or business-rule edit.

## Scope change (2026-12-01, product owner)

D-010 and D-011 are not used (numbers skipped on purpose, so the identifiers in the request stay valid).

## D-012 Activity import and CSV/PDF report export are in this release (replaces D-002 and D-003)

- **Decision**:
  - Import of activities (UC-18 A11) is **in**, reusing the admin `ImportSession` engine with a new `activities` resource. Each valid row goes through the `ManagerActivityService` rules. Invalid rows are rejected with reasons. Valid rows apply atomically, with one audit row per row.
  - Export (UC-20 A6/A7) is **in**, in both formats, per report area (activities, registrations, training-scores). CSV uses the same query and filters as the screen, UTF-8 with a byte order mark, English header names. PDF is generated by the server with a title, the filters, the generated time, tables and totals, from the same query. Endpoint `GET /manager/reports/{area}/export?format=csv|pdf`, no-store, `Content-Disposition: attachment`, same permission and scope checks, no data changes. A query failure is an error, never a stale file.
  - Still out: editing a published announcement (D-004) and manual override of the cancellation deadline (D-001).
- **Effect**: API gaps 02, 05, 08 and 09 are in scope again and become contract tasks (not implemented yet). FR-014 restored, FR-052, FR-054 and FR-055 added, scenarios, edge cases, SC-010 and SC-011 added. One new runtime dependency (`pdfkit`) and one font file (Noto Sans, SIL OFL 1.1). Reports are split into the three areas so each can be exported.
- **Source**: product owner, 2026-12-01.

## D-013 One import row is one activity with one session

- **Decision**: a row has the activity fields and one session (start, end, access mode, location, link). Rows never publish; imported activities are drafts. Activities with several sessions are finished by editing the draft.
- **Why**: a row then maps to one audit entry and one validation outcome, as D-012 requires. Multi-session files would need grouping keys and partial-group errors, which the request does not ask for. Open to change if the team wants grouped rows.

## D-014 Import and export live on manager routes, not on the admin routes

- **Decision**: `/manager/imports` (create, read, confirm, cancel, template) and `/manager/reports/{area}/export`. The shared engine is reused through its service and repository; the admin routes keep refusing the `activities` resource, so administrators and their screens are unchanged. A session may only be read or confirmed by the manager who created it.
- **Why**: separate access chains and allowlist prefix, and the admin contract already says activity imports "belong to the manager contracts".

## Analysis remediation (2026-12-01, product owner; final decisions)

D-013 and D-014 already exist (import row shape; manager routes), so these decisions continue from D-015.

## D-015 Manager import is separate from the admin import code (amends D-012 and D-014)

- **Decision**: the manager import has its own resource, routes (`/manager/imports`, `/manager/imports/{importId}`), `ManagerImportRoute`, controller, service and repository. `activities` is NOT added to the admin `ImportResource` or `IMPORT_PERMISSION`. A defensive guard in `AdminImportController.ts` makes every `/admin/imports/*` operation refuse a session whose resource is `activities` with 403 `FORBIDDEN` (not 404). Tests: an administrator is refused on GET, confirm and DELETE of an activities session through `/admin/imports/*`; a different manager (M2) is refused on `/manager/imports/*` for M1's session; the owner can read, confirm and cancel.
- **Why**: the analysis found that the admin controller checks permission by the session's resource only and has no creator check, so mapping `activities` to `activity.manage` would let any manager read or confirm another manager's session.
- **Effect**: plan overlap table names the one admin file edited (`src/server/src/controllers/AdminImportController.ts`, the guard only); tasks T004, T044, T046, T047 rewritten; the contract does not change `ImportResource`.

## D-016 Capacity reduction with the waiting list off (confirms D-009)

- **Decision**: when the waiting list is off and capacity drops below the confirmed count, the excess registrants are cancelled and notified. With the waiting list on, they move to the front of the waiting list and are notified.
- **Effect**: FR-016 and US1 scenario 7 state it; T025 tests both cases.

## D-017 Eligibility is by enrollment year

- **Decision**: eligibility by enrollment year (for example 2024), not year of study. Import column `eligibleEnrollmentYears`; UI label "Enrollment year"; contract field `enrollmentYears[]`.
- **Effect**: FR-011, data-model, research R4 and R16, T040 and T045 updated.

## D-018 Notifications: type codes and Vietnamese text

- **Decision**: a notification table in `data-model.md` lists type code, template, language and recipients for schedule change, cancellation, capacity move (two outcomes) and announcement. Student-facing text is Vietnamese. Tests assert type codes.
- **Note**: the existing seed notification copy is English; this decision does not change the seed. Reusing the existing code `activity_announcement` for announcements.

## D-019 Locking rule for capacity changes and registrations

- **Decision**: capacity changes and registrations take `SELECT ... FOR UPDATE` on the activity row inside one transaction. This feature implements and tests its side (repository test asserting the SQL, a manual two-session scenario in `activity_schema_test.sql`). The registration code is another group's: T072 reads it and reports; it is not edited here.

## D-020 Push gates

- **Decision**: T013 (migration run twice plus the SQL test) and T070 (real-mode run) must pass before any push. A blocked result is not accepted. An exception requires the user's explicit written decision recorded here; there is none yet, so nothing is pushed.

## D-021 Shared test fixtures

- **Decision**: `SPEC/samples/rule-cases.json` (rules, transitions, deadline cases, import expectations) and `SPEC/samples/import-vectors.csv` are read by both the server and the client test suites.

## D-022 Report indexes in the migration

- **Decision**: the two report indexes (`Registration(activity_id, status)` and `Attendance(activity_id, status)`) are added to `activity_schema.sql` in T009, not conditionally in T061.

## D-023 Check order stated once

- **Decision**: method, token, account, permission, content type (middleware), scope (service), validation, state. Conventions, T034, the contract file, the plan and FR-001 now say the same.

## D-024 Gap table merged and sorted

- **Decision**: API-GAP-ACT-02 covers import including review and confirm (old 09 merged in); API-GAP-ACT-05 covers CSV and PDF export (old 08 merged in). The table is in numeric order. D-012's references to 08 and 09 read as 05 and 02.

## D-025 Student read path pattern

- **Decision**: the client allowlist for the student read matches `activities/<id>` with `<id>` of the form `^(?!landing$)[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, so it never matches `activities/landing`. (The instruction that set this was cut off after "restrict the id segment to the id"; I read it as the activity id format. Say if you meant something else.)

## D-026 Success-criteria measurements

- **Decision**: SC-001 and SC-010 are timed with a stopwatch in the T070 manual run; SC-006 gets a timing assertion in T053.

## D-027 Smaller fixes

- **Decision**: task references corrected (T018 interfaces written in T030, T046, T055, T061; T033 embeds announcements in T055); "eligibility with no matching student still publishes" added to T025; the reports extraction recorded as an overlap and the existing admin report tests required to stay green (T065, T075); the import confirm button's pending and double-submit cases added to T049; the plan's "5 screens" aligned with the 7 UI-contract rows; the spec's eligibility sentence fixed to name `ActivityEligibleYear`.

## Implementation start (2026-12-01)

## D-028 Which changes send notices (analysis N1)

- **Decision**: notices are sent for a schedule or location change, a cancellation and a capacity reduction (the types in the data-model table) plus announcements. Moving an activity to Ongoing or Completed and raising capacity send none. FR-017 now says so.
- **Why**: the notification table was authoritative and FR-017 listed more events than it defined. Narrowing the requirement avoids inventing text for events nobody asked for.

## D-029 Timing and SQL checks are part of the real-mode gate (analysis N2)

- **Decision**: T069 (timing) and T071 (SQL counts) run inside the T070 session and their results are part of T070's pass criteria, so T070 cannot pass without them.

## D-030 Branch base

- **Decision**: the branch `feat/activity-management` starts from `feat/system-admin`. After a fresh fetch (2026-12-01) `origin/dev` does not contain the admin routes or specs, so the system-admin PR is not merged.

## D-031 Front of the waiting list uses numbers below the table-wide minimum

- **Decision**: `Registration.queue_sequence` is `UNIQUE` over the whole table, so a displaced registrant is placed in front of an activity's queue with `(SELECT COALESCE(MIN(queue_sequence), 1) FROM "Registration") - n`, where `n` counts 1, 2, ... in order of original registration (the earliest-registered displaced person gets the smallest number and is first). No renumbering of other rows is ever needed. This replaces the "renumber the queue" wording in research R7.

## D-033 Drafts may be saved incomplete (database)

- **Decision**: the contract and spec say a draft needs only a title and an organization, but `Activity.category_id`, `semester_id`, `registration_opens_at` and `registration_closes_at` were `NOT NULL`. The migration drops those four `NOT NULL`s and adds `activity_complete_unless_draft_check`: every status other than `draft` and `cancelled` must still have all four. Publishing is also refused by the service with the reasons (422), so the check is the database's last line of defence.
- **Why**: without it a draft with a blank field could not be stored, which contradicts UC-18 A3/A5/A6 and the edge case "blank or invalid draft fields preserved". Rows other groups read (published, ongoing, completed) are exactly as complete as before.
- **Risk**: another group's code that reads drafts and assumes a category exists. Students never see drafts; T072 checks the read queries.

## D-034 `activities/landing` stays allowed

- **Decision**: the client allowlist keeps the existing exact entry for `activities/landing`; the new `activities/<id>` pattern simply never matches the word `landing` (D-025). The tasks said "landing refused"; the existing entry is another group's and is not removed.

## Implementation decisions (Phases 3 and 4)

## D-035 Manager category and semester lookups (contract 25 operations)

- **Decision**: the non-admin `GET /activity-categories` and `GET /semesters` are in the contract but this backend does not serve them (only the `/admin/*` variants exist), and adding them would collide with the profile group. Two read-only manager operations are added instead: `GET /manager/categories` (active categories) and `GET /manager/semesters` (newest first, `isCurrent`). The contract now has 25 new operations in 1.5.0.

## D-036 The admin import guard covers sessions only

- **Decision**: `AdminImportController` refuses (403) a session whose resource is `activities` on GET, confirm and DELETE. An upload of `activities` through `/admin/imports` is left as it always was (an unknown resource, 400 `VALIDATION_FAILED`), because the existing administration test expects that and no session exists yet. T044's wording "POST /admin/imports ... refused 403" is read as "refused", which still holds.

## D-037 Import rows are numbered from 1 after the header

- **Decision**: the shared fixtures were changed from "header is row 1" to the admin import's rule (the first data row is row 1), so the two imports number rows alike.

## D-038 Phase 3 and the server half of Phase 4 share one commit

- **Decision**: `app.ts`, the shared types and the world fake mix both phases, and `app.ts` imports the import classes, so splitting the commit would leave a commit that does not build. Phase 3 and the Phase 4 server tasks (T043 to T048) were committed together; the Phase 4 client tasks (T049 to T052) follow in their own commit.

## D-039 Drafts may be incomplete: the manager contract allows nulls (D-033)

- **Decision**: `ManagerActivity` and `ManagerActivitySummary` make the category, semesters and registration period nullable in the contract, matching the database check of D-033.

## D-040 The activity import has its own review screen; the admin `ImportWizard` is not edited

- **Decision**: `ImportWizard` is tied to the administration import (its service, resource labels, row columns and the temporary-password result), so extending it with props would have changed another group's component and its tests. `ActivityImportPage` is a small screen of its own (upload, review, result) built from the same shared UI parts and the same flow. T050 ("edit `ImportWizard`") is therefore done by NOT editing it; the plan's overlap row for `ImportWizard` becomes "not edited".
- **Effect**: one fewer overlap with the system-admin work; the cost is one more screen to keep consistent with the wizard's wording.

## D-041 Phase 5 carries the whole server side of Phase 6

- **Decision**: `app.ts`, the shared world fake and the access matrix hold the announcements and the reports wiring together, and `app.ts` imports the report and export classes, so the server half of Phase 6 (tasks T058 to T062) is committed with Phase 5. The Phase 6 client tasks (T063 to T066) follow in their own commit. Same reason as D-038.

## D-042 The breakdown of the registrations report also carries attendance and verified counts

- **Decision**: each per-activity row has `attended`, `absent` and `verified` besides the three registration counts (optional integers in the contract), because the CSV and PDF of that area show them and must equal the screen. The department and activity scopes both return one row per activity (a single row for one activity), so an export is never empty for a valid activity.

## D-043 The shared database pool gets an error listener (change to shared code)

- **Decision**: `src/server/src/connections/db.ts` registers `pool.on('error', ...)` that logs the message. Found in the real-mode run (T070): stopping the database ended the whole server process, because an idle pooled client that loses its connection emits `error` on the pool and nobody listened. The export-failure check (UC-20 A7: "stop the database and export again") needs a server that survives, and the same crash would hit every group on any database restart. Three lines plus one unit test (`tests/unit/DbConnection.test.ts`); no other behaviour changes. Listed in `pr-notes.md` under changes to shared code. The AI pool (`aiDb.ts`, another group, created lazily) has the same gap and was left alone.

## D-044 Hand consistency pass (T076): requirement to task and test map

The tasks name phases and user stories, not FR numbers, so the map is recorded here.

| Requirement | Where it is built | Where it is tested |
|---|---|---|
| FR-001 to FR-004, SC-003 | access chain and scope in `ManagerActivityService`, `ManagerReportService`, routes | `managerAccessMatrix.test.ts` (every operation, seven callers, route-coverage scan, permission separation) |
| FR-005, FR-006, SC-008 | every client screen (Phases 3 to 6) | component tests: loading, empty, error with retry, 401, 403, axe, pending and no double submit |
| FR-010 to FR-013, FR-015, FR-019 | `ManagerActivityService`, `activityRules.ts`, `ActivityForm`, `LifecycleControls` | `ActivityRules`, `managerActivities`, `ActivityDetailView.test.tsx`, shared `rule-cases.json` |
| FR-014, SC-010 | `ManagerImportService`, `ActivityImportPage` | `ActivityImportValidators`, `managerImports`, `adminImportGuard`, client import tests; the 100-row stopwatch is part of T070 (open) |
| FR-016 to FR-018 | capacity reduction under `FOR UPDATE`, `activityNotices.ts`, deadline recalculation | `managerActivities`, `ManagerActivityRepository` (SQL), client tests, real-mode run (deadline moved 12-18 to 12-20) |
| FR-020, FR-034, SC-007 | audit in the same transaction as the write | `managerActivities`, `managerAnnouncements`, `managerAudit` (no secrets, only changed fields), real-mode audit counts |
| FR-030 to FR-033, SC-006 | `ManagerAnnouncementService`, `AnnouncementsTab` | `managerAnnouncements`, `AnnouncementsTab.test.tsx`, `manager-announcements.test.ts`, real-mode run |
| FR-050 to FR-055, SC-004, SC-005, SC-011 | `ManagerReportService`, `ManagerExportService`, `csvWriter`, `pdfReport`, `ManagerReportsView`, `ExportButtons` | `managerReports`, `managerExport`, `CsvWriter`, `PdfReport`, client report tests, real-mode SQL cross-check and timing |
| SC-001 | create and publish flow | stopwatch in T070 (open) |
| SC-002 | validation on create, edit and publish | `managerActivities`, client "keeps every typed value" tests |
| SC-009 | `NEXT_PUBLIC_API_MODE` only; MSW handlers mirror the server | `backend-path.test.ts` scan, contract-validated handler tests; the manual run is T070 (open for the browser part) |

Operations: the 25 operations of `docs/api/openapi.yaml` 1.5.0 under `/manager` and `GET /activities/{activityId}` are all in the server routes (route-coverage scan), in the MSW handlers (path check) and in the matrix. No gap found.

## D-045 Unsaved-changes warning on the activity form

- **Decision** (user request, 2026-12-02): while the activity form (create or edit) has unsaved changes, leaving the page shows a dialog "Unsaved changes" with **Continue editing** (default, also Escape) and **Cancel changes and leave**. It covers clicks on in-app links, the browser back button and closing or reloading the tab (the browser's own prompt). It is a shared hook `hooks/useUnsavedChangesGuard.ts` plus `components/ui/UnsavedChangesDialog.tsx`, so other forms can adopt it later; only `ActivityForm` uses it now. After a successful save the form is reset, so a save that navigates is never blocked. Buttons and `router.push` calls the page makes itself are not intercepted.
