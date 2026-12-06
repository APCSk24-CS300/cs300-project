# Decisions: Activity Management (007)

Each entry records a decision, who made it and why. Entries D-001 to D-006 are the final answers given for the five open clarifications and the permission and scope-cut confirmations (session 2026-12-01). They are not to be asked again.

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-02 | Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback. | D-046 to D-061 (D-055 supersedes D-005) | decisions.md (D-046 to D-061 added; D-005 heading marked superseded) | See the spec.md row of the same date | 1f1f94d |
| 2026-12-02 | Open points closed, rework phase and release-1 task list. | D-062 to D-070 | decisions.md (D-062 to D-070 added; D-050, D-051, D-057 marked superseded in part, D-052 marked confirmed) | See the spec.md row of the same title | 0b1ad73 |
| 2026-12-02 | Analyze fixes applied (C1, C2, I1, U1 to U6, I2, I3, I4, D1, A1, P1). | D-071 to D-081 | decisions.md (D-071 to D-081; D-046, D-052, D-064 headings marked) | See the spec.md rows "Analyze fix ..." | 63eab54 |
| 2026-12-02 | Correction: D-062 cites T089 for its audit test; the right references are T082 and T083 (see D-080). The row "Open points closed, rework phase and release-1 task list" is not changed. | D-080 | decisions.md (D-080) | None | 63eab54 |
| 2026-12-02 | Final analyze fixes: provisional parent mapping (D-082) and parent shown on the admin screen (D-083). | D-082, D-083 | decisions.md (D-082, D-083; D-075 heading marked) | See the spec.md rows "Final analyze fix ..." | 08a94e9 |
| 2026-12-03 | Correction: D-062 says the audit marker is in `details.actorScope`; `AuditLog` has no such column, so it is in `after_values.actorScope` (see D-084). The row "Open points closed, rework phase and release-1 task list" is not changed. | D-084 | decisions.md (D-084) | None | 5bf2f23 |
| 2026-12-03 | Numbered migrations: schema changes moved from `activity_schema.sql` and `admin_schema.sql` to `src/db/migrations/`; T104 and T116 will add files 006 and 007 | D-085 | decisions.md (D-085), pr-notes.md, `src/db/README.md` | T104, T116 target new numbered files | ffc5960 |
| 2026-12-03 | Phase 9 notes: contract additions for the membership screen kept inside 1.6.0, scope line wording for no club or no membership | D-086 | decisions.md (D-086), `docs/api/openapi.yaml`, `docs/api/openapi-changes.md` | T095 to T102 done | 8c245ae |
| 2026-12-03 | Phase 10 notes: custom read-only renderer, one request form at a time, `orderedList.start`, request size 256 KB, migration 006 | D-087 | decisions.md (D-087), `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/db/README.md` | T103 to T114 done | f5667a0 |
| 2026-12-03 | Phase 11 notes: migration 007, soft delete keeps the file, check order of an upload, UTF-8 file names, student download reuses the activity read, Files tab | D-088 | decisions.md (D-088), `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/db/README.md`, `src/docker-compose.yml` | T115 to T128 done | c6c75db |
| 2026-12-02 | Phase 12 import and export re-checks: scope tests, PDF read back, real-mode run on a throwaway database | D-089 | decisions.md (D-089), tasks.md, pr-notes.md | T130 done; T129 done except the SC-010 stopwatch | 8a61c1b |
| 2026-12-02 | Release checks: access matrix completed, walk-through steps and sample file, PR description, requirement-to-test map, blocked tasks, timing script restored | D-090 | decisions.md (D-090), tasks.md, pr-notes.md, quickstart.md, samples/import-100-rows.csv, `src/db/README.md` | T131, T133, T134, T135 done; T070, T094, T132 blocked; T136 open | 3eea6cd |
| 2026-12-02 | Refined rich-text editor and previews: single toolbar editor, wider allowlist, previews, HTML source, draft on first image | D-091 to D-095 | decisions.md, spec.md, plan.md, tasks.md, pr-notes.md, quickstart.md, samples/rich-doc-cases.json, `docs/api/openapi.yaml`, `docs/api/openapi-changes.md` | Phase 14 added (T137 to T146) | 95518eb |
| 2026-12-02 | Text alignment in the editor: paragraphs and headings, four values, server allowlist extended | D-096 | decisions.md, spec.md, plan.md, tasks.md, pr-notes.md, quickstart.md, samples/rich-doc-cases.json, `docs/api/openapi.yaml`, `docs/api/openapi-changes.md` | T147 to T150 added and done | 78c68f2 |
| 2026-12-02 | Inline images keep their shape and can be aligned: aspect ratio fix, image alignment, pictures shown in the writing area | D-097 | decisions.md, spec.md, plan.md, tasks.md, pr-notes.md, quickstart.md, samples/rich-doc-cases.json, `docs/api/openapi.yaml`, `docs/api/openapi-changes.md` | T151 to T153 added and done | 1ee6c74 |
| 2026-12-02 | Push before the gates, on the instruction of the developer | D-098 | decisions.md (D-098), pr-notes.md | No task changed | 1ee6c74 |
| 2026-12-03 | Cross-scope edit history | D-099 to D-104 | spec.md (FR-056 to FR-059), plan.md, tasks.md (Phase 15), pr-notes.md | New read operation (contract 1.7.0); D-062 marker value replaced | 63b9e0a |

Decision numbering: the request asked for D-013 onward, but D-013 to D-045 were already used during implementation, so the entries of 2026-12-02 start at D-046. Old entries are never edited; a later entry supersedes them and the old heading is marked.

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

## D-005 Manager scope (SUPERSEDED by D-055)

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

## Rich content, attachments and scope hierarchy (2026-12-02, product owner, final for release 1)

## D-046 Rich content is a Tiptap JSON document stored as JSONB (StarterKit list completed by D-076; allowlist widened by D-091 and D-092)
- **Decision**: the activity description and the announcement message are stored as a Tiptap (ProseMirror) JSON document in a JSONB column, never as HTML or Markdown. The server checks the whole document against an allowlist: nodes `doc`, `paragraph`, `heading` (levels 2 and 3 only), `bulletList`, `orderedList`, `listItem`, `text`, `hardBreak`, `image`; marks `bold`, `italic`, `link`. Any other node, mark, attribute or level is refused with 400 `VALIDATION_FAILED` naming the path, and nothing is stored (no partial document, no silent stripping). The server also writes a plain-text copy into the existing TEXT columns (`Activity.description`, `ActivityAnnouncement.body`) so notifications, search, the CSV import and the AI view (`ai_activity_public_v`, another group) keep working unchanged.
- **Judgment calls inside the decision**: `doc`, `text`, `listItem` and `hardBreak` are not in the request's list, but every document with lists or line breaks needs them. Size limits are 100 KB of JSON and a nesting depth of 10 (my numbers, to bound validation cost). The server validates with its own code and takes no Tiptap dependency.
- **Deferred**: video or embed nodes, tables, custom blocks.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-047 Links are https only
- **Decision**: a `link` mark must carry an absolute `https:` URL; `http:`, `javascript:`, `data:`, relative URLs and any other scheme are refused with `VALIDATION_FAILED`. The client renders every link with `rel="noopener noreferrer"` and `target="_blank"` whatever is stored (stored `rel` and `target` attributes are refused).
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-048 Images come from the activity's attachments; one read-only renderer, no raw HTML
- **Decision**: an `image` node carries only an attachment id of the same activity (attribute `attachmentId`, plus optional `alt`), never a URL; external image URLs are refused. Inline images are uploaded through the attachment pipeline (D-050) with `inline=true`. Manager and student read views both use the Tiptap read-only renderer; `dangerouslySetInnerHTML` is not used anywhere for this content (a test scan checks it). An image whose attachment was deleted renders as an "image removed" placeholder.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-049 New client dependencies: Tiptap 3.35.1 (MIT)
- **Decision**: add `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link` and `@tiptap/extension-image`, all `3.35.1`, licence MIT (checked with `npm view` on 2026-12-02; `@tiptap/react` accepts React 17 to 19, the client uses 19.3.0). Pinned exactly. StarterKit is configured down to the allowlist of D-046 (no code block, blockquote, strike or headings other than 2 and 3).
- **Bundle check**: the editor loads only on the manager form (dynamic import). The first-load JS of the student activity page and of the manager activity page is measured with `next build` before and after; the budget is in plan.md. If the read views go over it, read-only rendering may use `@tiptap/static-renderer` 3.35.1 (MIT), which renders the same JSON to React without the editor. Not measured yet (docs-only step).
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-050 Attachments: types, limits and storage (count rule SUPERSEDED by D-063)
- **Decision**: a manager uploads PDF, PNG, JPEG or WEBP files to an activity; at most 10 MB per file and 10 attachments per activity. The type is decided from the file signature (magic bytes) and must agree with the declared MIME type; the extension is ignored (the original name is kept for display only). Files are stored with the `AvatarFileStorage` pattern: a random UUID file name in a directory outside the web root, set by a new env var `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (default `data/activity-attachments`), directory mode 0700, file mode 0600. A new Docker named volume `activity_attachments` mounted at `/app/data/activity-attachments` is needed, because files in the container are lost on rebuild (the same reason the `avatars` volume exists); recorded in pr-notes.md. Upload is multipart through the existing `busboy` (no new server dependency).
- **Judgment call**: "10 files per activity" counts every non-deleted attachment, inline images included (strict reading). Open question in the report.
- **Deferred**: versioning and replacing a file.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-051 Table `ActivityAttachment` (count rule SUPERSEDED by D-063)
- **Decision**: new table with `attachment_id`, `activity_id`, `file_name`, `mime_type`, `size_bytes`, `storage_key`, `is_inline` (BOOLEAN, added because inline images must be "marked"), `uploaded_by`, `created_at`, `deleted_at`. Delete is a soft delete (`deleted_at` set, file kept on disk) and writes an audit row; upload writes an audit row too. Deleted attachments are never served.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-052 Student download rule (CONFIRMED by D-064; inline images: D-073)
- **Decision**: `GET /activities/{activityId}/attachments/{attachmentId}` returns the file only when the activity is in a student-visible status (Published, Ongoing, Completed: the same set as the student detail read of D-007) and the student is eligible (same rule as the detail read); otherwise 404, so drafts and other activities are not revealed. Headers: `Content-Disposition: attachment` with the original name, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`. The manager has a separate read for any status (needed to show inline images and files on drafts). Detail responses list downloadable files (`is_inline=false`) apart from inline images.
- **Judgment call**: the request says "Published"; I used the detail read's visible statuses so a student who can see an ongoing activity can also open its files. Flagged in the report.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-053 Organization hierarchy reuses `Organization`
- **Finding**: `Organization.type` already holds `club`, `faculty`, `department`, `student_affairs_office`. `Faculty`, `Department` and `Club` are separate lookup tables with no link to `Organization`, so they cannot express the hierarchy and are not used for scope. `Organization` has no parent.
- **Decision**: add `Organization.parent_organization_id BIGINT NULL REFERENCES "Organization"`, with a CHECK against pointing to itself; cycles are refused by the code that sets parents. Mapping of the request's levels: CLUB = `club`; FACULTY = `faculty` with its child `department` and `club` rows; OFFICE = `student_affairs_office`, the root. No new type values. Parents of the seeded organizations are set by the migration (a data update, not a seed rewrite); editing the hierarchy on screen is out of release 1.
- **Finding for the admin group**: the contract enum of `GET /admin/organizations?type=` says `faculty_unit` while the database says `faculty`. Not changed here; recorded in pr-notes.md.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-054 The scope level is stored on the membership
- **Decision**: add `OrganizationMember.scope_level TEXT NULL CHECK (scope_level IN ('club','faculty','office'))`. It must match the organization's type (club gives `club`; faculty or department gives `faculty`; student_affairs_office gives `office`); the server refuses a mismatch. The migration back-fills active memberships of manager accounts from the organization type. A membership without a scope level grants no management scope.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-055 Authorization by scope hierarchy (supersedes D-005)
- **Decision**: on every request the server derives the manager's scope from the database (active memberships with a scope level, then the descendants of FACULTY and OFFICE organizations through a recursive query); nothing comes from the client. Reading an activity or a report needs the owning organization in scope. Writing needs it in scope **and** an `ActivityManage` link, except the OFFICE case of D-057. Out of scope gives 404 for one activity (existence hidden, as today) and 403 for a report on an organization, and is audited. Create may only choose an owning organization in scope; the creator is linked in `ActivityManage`.
- **Effect on built code**: the checks built in Phases 2 to 6 follow D-005 (department membership) and must change. Fixtures M1 to M4 stay; new fixtures: a club manager, a faculty manager whose faculty contains that club, and an office manager, each allowed in scope and refused outside it, for reads and writes.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-056 No approval step in release 1
- **Decision**: a faculty manager does not need the office to approve a club activity; publish is done by a manager with write access to the owning organization. An approval workflow is [DEFER].
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-057 The office may edit any activity directly, audited (audit field SUPERSEDED by D-062)
- **Decision**: a manager with OFFICE scope may read and write any activity, a club's included, without an `ActivityManage` link; the audit row records `scopeBasis: "office"` so these edits can be found. This is the one exception to the "in addition" rule of D-055, because otherwise the answer "yes" would have no effect (nothing links an office manager to an activity it did not create). Flagged in the report for confirmation.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-058 Admin assigns managers with a scope level (overlap with 006, UC-29)
- **Finding**: the contract already has `GET` and `POST /admin/organizations/{organizationId}/members` and `/admin/organizations/{organizationId}/members/{membershipId}` (end), but the server does not implement them and there is no admin screen for them.
- **Decision**: this feature implements those three operations, adds `scopeLevel` to the assign request and to `OrganizationMembership`, adds read-only `parentOrganizationId` to `Organization`, and builds one admin screen, "Organization managers" (list the members of an organization, assign a manager with a scope level, end a membership). Permission `users.manage`, as on the admin user screens. No other admin UI changes. Listed in the plan overlap table and pr-notes.md for the admin group to review.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-059 The manager sees the scope
- **Decision**: `GET /manager/organizations` gains additive fields: every organization in scope (own memberships and their descendants) with `scopeLevel` (own memberships), `parentOrganizationId` and `via` (`membership` or `descendant`), plus a `summary` for the list page header ("Managing: Faculty of IT (includes 3 clubs)"). The create form's owning-organization select uses the same list. No new operation.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-060 Contract 1.6.0
- **Decision**: new operations: manager attachment list, upload, read and delete under `/manager/activities/{activityId}/attachments`, and the student download `GET /activities/{activityId}/attachments/{attachmentId}` (5 operations, 30 in this feature). The three admin membership operations already in the contract become implemented (D-058). Changed: activity create and update take `descriptionDoc`; announcement create takes `bodyDoc`; reads return the document plus the plain-text copy; `ManagerOrganization`, `Organization` and `OrganizationMembership` gain the fields of D-053, D-054 and D-059. The request change breaks 1.5.0, which has not been pushed or merged, so it is a minor bump with a note in `openapi-changes.md`. Gaps ACT-08 (rich content), ACT-09 (attachments) and ACT-10 (scope hierarchy and assignment) are recorded as planned operations, not open gaps.
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## D-061 Change log in every spec file
- **Decision**: spec.md, plan.md, decisions.md (and tasks.md when it changes) keep a Change Log table with the columns Date, Change, Decision IDs, Files touched, Impact on tasks/plan, Commit. Rows are in date order, newest last, and never rewritten; a wrong row gets a correction row. Commit stays "pending" until the commit exists, then a follow-up docs commit fills it (a commit cannot contain its own hash). The requested subject "docs(spec): add rich content, attachments and scope hierarchy (with change log)" is 79 characters, over the 72 limit, so it was shortened to "docs(spec): add rich content, attachments, scope hierarchy + change log" (71).
- **Link**: Change log: 2026-12-02, "Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback".

## Open points closed (2026-12-02, product owner)

## D-062 Office override confirmed, audit marker `actorScope` (supersedes the audit field of D-057)
- **Decision**: confirmed: an office manager may edit any activity without an `ActivityManage` link. The audit row of such a write carries `details.actorScope = "office-override"` (replaces `scopeBasis: "office"` of D-057). A write by an office manager who is linked, or by any other manager, carries no marker. Tested in `managerAudit.test.ts` and the access matrix (T082, T089).
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-063 Separate caps: 10 downloadable files and 20 inline images (supersedes the count rule of D-050 and D-051)
- **Decision**: inline images do not count toward the 10 downloadable files. Caps per activity, non-deleted rows only: 10 with `is_inline = false`, 20 with `is_inline = true`; both checked under a lock on the activity row and answered with 409 `ATTACHMENT_LIMIT` naming which cap. The 10 MB per file limit and the allowed types are unchanged. FR-024, SC-013, data-model.md and contracts/manager-api.md updated; tests in T118.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-064 Student download statuses confirmed (confirms D-052; inline images: D-073)
- **Decision**: a student downloads an attachment only for Published, Ongoing or Completed activities and only when eligible. Cancelled and Draft are hidden (404), matching the student detail read. Tests in T119.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-065 Hierarchy editing is a known limit of release 1
- **Decision**: parent links are set by the migration for the seed data; there is no screen or operation to change them. The administrator changes a manager's scope level only through the membership screen (FR-008); since the level must match the organization type (D-054), that means ending the membership and assigning a new one. Recorded in pr-notes.md as a known limit.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-066 The D-055 rework is its own phase, before any new feature task
- **Decision**: Phase 8 (T078 to T094) reworks the access checks in services and repositories to D-055 (organization tree, `ActivityManage` for writes, office override), updates the access matrix and fixtures (club, faculty, office managers), re-runs the Phase 2 to 6 tests (they must stay green under the new rule) and re-runs the browser walk-through (T070) after the rework. It is one commit boundary; Phases 9 to 13 start only after it.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-067 The `faculty_unit` contract fix needs code; planned as T090 (corrects my earlier finding)
- **Correction**: D-053 called `faculty_unit` a mismatch. It is a deliberate mapping by the system-admin work: `AdminLookupRepository` and `ManagerLookupRepository` translate the database value `faculty` to `faculty_unit`, the server type says so, and the client mock, the generated types and about six tests depend on it.
- **Decision**: the product owner asked to use the database value `faculty` in the contract. Changing only `openapi.yaml` would make the server contract tests fail, and this step is docs only, so the fix is task T090 in the rework phase: the YAML (three enum places), version 1.6.0, a correction row in `openapi-changes.md`, the server maps and types, the fakes and tests, `npm run gen:api`, the client mock and its test, in one commit. It changes a response value of an admin operation (006), so the admin group must be told; listed in pr-notes.md.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-068 Bundle budget confirmed
- **Decision**: at most +60 KB gzip of first-load JS on read-only pages and +250 KB gzip on the manager form routes, measured with `next build` before and after (T114), numbers recorded in pr-notes.md. The client has no student activity page (the student pages belong to another group), so the read-only page measured is the manager activity detail page; the shared `RichTextView` is what a student page would import.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-069 Deadline and cut order
- **Decision**: submit cut-off Friday 2026-12-04 23:59; submission check Saturday 2026-12-05 12:00. If time runs short, cut in this order: (1) PDF export, (2) attachment versioning (already deferred, nothing to remove), (3) the inline-image cap UI (the server cap stays), (4) activity import. Never cut: the Phase 8 rework, scope enforcement, the UC-18 and UC-19 core flows. PDF export and import are already built; cutting them means hiding their entry points, recording a decision and removing them from the walk-through, not deleting code.
- **Not in either list** (my reading, flagged in the report): the rich-content editor, downloadable attachments, the scope line and the admin membership screen are treated as must-do because FR-007, FR-008 and FR-021 to FR-027 require them.
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## D-070 Tasks are appended, not regenerated
- **Decision**: `/speckit-tasks` appended Phases 8 to 13 (T078 to T135) to the existing tasks.md. T001 to T077 and their ticks are kept as history; T070 stays open and is repeated by T094 (after the rework) and T132 (final).
- **Link**: Change log: 2026-12-02, "Open points closed, rework phase and release-1 task list".

## Analyze fixes (2026-12-02, product owner)

## D-071 Contract descriptions follow the organization-tree rule (analyze C1)
- **Decision**: task T083a, before T084, rewrites the descriptions of the manager operations in `docs/api/openapi.yaml` that say "a link through ActivityManage", "a member of its organization" or "organizations where the caller has an active membership" (list, create, update, publish, transitions, announcements, notification retry, the one-activity report scope, `GET /manager/organizations`) to the D-055 rule and the office override (D-062), sets `info.version` to 1.6.0 and adds the 1.6.0 entry to `openapi-changes.md`. T090 adds the `faculty` correction to the same 1.6.0 entry. Contract first (Principle II).
- **Link**: Change log: 2026-12-02, "Analyze fix C1".

## D-072 Design-doc issue for the new schema (analyze C2)
- **Decision**: task T079a files one issue against `docs/analysis-and-design/db/` (read-only, Principles I and VII) covering `OrganizationMember.scope_level`, `Organization.parent_organization_id`, `ActivityAttachment` and the JSONB columns `Activity.description_doc` and `ActivityAnnouncement.body_doc`. The issue link goes into pr-notes.md.
- **Link**: Change log: 2026-12-02, "Analyze fix C2".

## D-073 Inline images are served to students (analyze I1; amends D-052 and D-064 for inline images)
- **Decision**: `GET /activities/{activityId}/attachments/{attachmentId}` also serves inline images, under the same rule as files: activity Published, Ongoing or Completed and the student eligible; otherwise 404. Inline images stay out of the downloadable `files` list of the student read (FR-027). Tests: an inline image loads for an eligible student; the list excludes it.
- **Link**: Change log: 2026-12-02, "Analyze fix I1".

## D-074 Files and images are fetched with the token and shown through blob URLs (analyze U1)
- **Decision**: the client keeps the bearer token in the browser (decision 003), so `<img src>` and plain links cannot reach protected files. Every attachment download and inline image is fetched through `api-client` (token, error mapping), turned into a blob URL with `URL.createObjectURL`, and the URL is revoked with `URL.revokeObjectURL` on unmount or when it changes. A test renders an image in `RichTextView` through a blob URL.
- **Link**: Change log: 2026-12-02, "Analyze fix U1".

## D-075 Seed organization parents [NEEDS INPUT] (SUPERSEDED by D-082, provisional)
- **Decision**: the parent of each seeded organization is fixed in the table "Seed organization parents" of data-model.md (ids 1 to 16 in name order on a fresh seed). Decided: Student Affairs Office has no parent; the Faculty of Mathematics and Computer Science is under the office (D-053). **Open [NEEDS INPUT]**: the parent of Career Services Center and of each of the 13 clubs (the faculty or the office). T078 is blocked until the table is complete; no other task is blocked. The spec assumption now allows a club or department directly under the office.
- **Link**: Change log: 2026-12-02, "Analyze fix U2".

## D-076 StarterKit configuration (analyze U3; completes D-046)
- **Decision**: StarterKit 3.35.1 is used with `link`, `underline`, `codeBlock`, `blockquote` and `strike` disabled (Tiptap 3's StarterKit includes Link and Underline). `@tiptap/extension-link` is registered once, https only. Underline is outside the allowlist of D-046 and stays off.
- **Link**: Change log: 2026-12-02, "Analyze fix U3".

## D-077 Attachment changes by activity status (analyze U4)
- **Decision**: attachments can be uploaded, removed or replaced (replace = remove plus upload; versioning stays deferred) only while the activity is Draft, Published or Ongoing. Completed and Cancelled activities are read-only for attachments: 409 `INVALID_STATE` (the existing code). No notices are sent for file changes in release 1 (D-028 is unchanged). One test per status.
- **Link**: Change log: 2026-12-02, "Analyze fix U4".

## D-078 Student pages belong to the landing and registration group (analyze U5)
- **Decision**: release 1 of this feature delivers the student API (the read with `descriptionDoc`, `files` and announcement `bodyDoc`, and the download) and the exported `RichTextView` component only. Rendering them on the student activity pages is the landing and registration group's work; recorded in the plan overlap table and pr-notes.md.
- **Link**: Change log: 2026-12-02, "Analyze fix U5".

## D-079 An inline image in use cannot be deleted (analyze U6)
- **Decision**: deleting an inline image referenced by the description of a Published, Ongoing or Completed activity, or by any announcement (announcements are published when created and cannot be edited, D-004), is refused with 409 `ATTACHMENT_IN_USE` naming where it is used. An inline image used only by a Draft description can be deleted; a later save that still references it is refused by the rich-document check (unknown or deleted attachment). Tested in T118.
- **Link**: Change log: 2026-12-02, "Analyze fix U6".

## D-080 Correction of the test references in D-062 (analyze I2)
- **Correction**: D-062 says it is tested in "(T082, T089)". The correct references are **T082** (access matrix) and **T083** (audit test). T089 is the lookup repository. The meaning of D-062 is unchanged; its text is not edited.
- **Link**: Change log: 2026-12-02, "Analyze fix I2".

## D-081 Format of the scope summary label (analyze A1)
- **Decision**: `summary.label` on `GET /manager/organizations`: a faculty manager sees "Managing: <faculty name> (includes N clubs)"; a club manager sees "Managing: <club name> (1 club)"; an office manager sees "Managing: all organizations". N counts the clubs in scope; departments are not counted. A manager with several memberships gets the parts joined with "; ".
- **Link**: Change log: 2026-12-02, "Analyze fix A1".

## Final analyze fixes (2026-12-02, product owner)

## D-082 Seed organization parents: PROVISIONAL mapping (supersedes the open input of D-075)
- **Decision**: PROVISIONAL. Source: the product owner's spreadsheet `activity-parent-mapping.xlsx`, whose confirmation is still pending. Parents are set by the migration only in release 1 (D-065). Mapping: under the Faculty of Mathematics and Computer Science: Computer Science Club, Robotics and AI Club. Under the Student Affairs Office: Career Services Center, Student Union, Student Volunteer Network, University Sports Club, International Student Club, Academic Skills Club, Arts and Culture Club, Business and Economics Club, English Speaking Club, Environmental Research Group, Green Campus Club, Photography Club. The faculty is under the office; the office has no parent. T078 is not blocked. Task T136 (post-merge) confirms the mapping and changes the migration if it differs.
- **Link**: Change log: 2026-12-02, "Final analyze fix U2".

## D-083 The admin screen shows each organization's parent (read-only)
- **Decision**: the "Organization managers" screen (D-058) shows the parent of each organization, read-only, so the administrator can check it before assigning a scope level. The contract already carries the read-only `Organization.parentOrganizationId` (T095); the screen resolves the parent's name from the organization list it already loads. No operation edits a parent (D-065).
- **Link**: Change log: 2026-12-02, "Final analyze fix A2".

## Phase 8 implementation notes (2026-12-03)

## D-084 Phase 8 implementation details that differ from the task text (corrects D-062 and D-054 wording; no change of meaning)
- **Audit marker location**: `AuditLog` has no `details` column (id, actor, entity, action, reason, `before_values`, `after_values`, time). D-062 said `details.actorScope`; the marker is stored as `actorScope: "office-override"` inside `after_values` of the audit row (`activity.update`, `activity.publish`, `activity.transition`, `announcement.publish`). Queryable with `after_values->>'actorScope' = 'office-override'`. Nothing else about D-062 changes.
- **Scope resolver**: T084 named new files `ManagerScopeRepository.ts` and `ManagerScope.ts`. The resolver is `scopeFor` (and `descendantsIn`) on the existing `ManagerActivityRepository` and the `ManagerActivityStore` interface, because every manager service already receives that store; one place, no new wiring. `memberOrganizationIds` stays as a thin call to `scopeFor`.
- **`GET /manager/organizations`** lists only active organizations (`is_active = TRUE`) of the scope, as it did before; scope for activities still includes an inactive organization the manager belongs to.
- **Back-fill** of `scope_level` covers active memberships of accounts with the manager role only (D-054); the seed manager, a member of all 16 organizations, becomes an office manager through its office membership.
- **Mock**: the MSW mock mirrors the rule (`scopeOf`, `ORGANIZATION_PARENT` in `mocks/db/manager-activities.ts`; its tree: office 4 > faculty 1 > Old Debate Club 3, office 4 > Chess club 2). No new mock demo accounts for club and office managers were added: tests create them in the mock database. The demo manager `manager1` is a faculty manager.
- **T088 (import)**: the import validator already checks `organizationId` against `memberOrganizationIds`, which is now the scope set, so a row outside the scope is `ORGANIZATION_NOT_ALLOWED`; created drafts link the importer through the shared `createIn`. No separate import test was added in this phase; the existing validator tests cover the code and the real-mode check covers the scope set. A real import across scope is part of T129.
- **Reports**: a department report covers the organization and every organization below it that the scope contains (`descendantsIn`); tests changed accordingly (the faculty report now counts the club activity).
- **Server restart**: the Docker server does not reload on file changes on Windows; after code changes run `docker restart myHCMUS-server` (the real-mode run first answered with the old code until it was restarted).
- **Link**: Change log: 2026-12-03, "Phase 8 notes (correction of D-062 wording)".

## D-085 Schema changes move to numbered migrations (2026-12-03, constitution 2.0.1)
- **Decision**: all schema changes of this feature live in `src/db/migrations/NNN_<feature>.sql`, run by `src/db/migrate.sh` and recorded in `schema_migrations` in the same transaction. The former `admin_schema.sql` and `activity_schema.sql` became migrations 002 and 003 (same effect), the hierarchy and level back-fill became 004, the provisional parent mapping became the data migration 005 (seed files unchanged). Future migrations of this feature: 006 `Activity.description_doc` and `ActivityAnnouncement.body_doc` (T104), 007 `ActivityAttachment` (T116); tasks T104 and T116 name `D/activity_schema.sql` and now mean a new numbered file. The rest of the old file names in this feature's documents are history and are read as migration 003 to 005.
- **Why**: a pushed migration must never be edited, and the shared Supabase database needs an ordered, recorded set of changes.
- **Link**: Change log: 2026-12-03, "Numbered migrations".

## D-086 Phase 9 implementation details that differ from the task text (no change of meaning)
- **Contract stays 1.6.0**: 1.6.0 was never pushed, so C-31 to C-33 went into the existing 1.6.0 entry of `openapi-changes.md`. Two small additions the screen needs: `OrganizationMembership.userFullName` (read only, so members are listed by name) and `409 INVALID_STATE` on ending a membership that already ended; `GET .../members` also documents 400 and 404.
- **Duplicate membership** is `409 DUPLICATE_VALUE` (the code the other admin writes use), not a new code.
- **Scope line when the faculty has no club yet** reads "includes 0 clubs"; with no membership at all the line is "Managing: no organizations" (not in D-081; added so the list never shows an empty line).
- **Owning-organization select** was already limited to the scope list by the Phase 8 lookup; Phase 9 adds the kind to each option label ("IT Club (club)") and the "Managing: ..." line. No new mock lookup handler file was needed: the organization lookup of the manager mock is in `manager-activities.ts` and returns the new fields.
- **Assign dialog**: the manager is found through the existing `GET /admin/users?role=manager&search=` (no new operation); the start is a date (start of that day, Vietnam time); the scope level defaults to the one the organization type takes and the server refuses any other with the message on the field.
- **Link**: Change log: 2026-12-03, "Phase 9 notes".

## D-087 Phase 10 implementation details that differ from the task text (no change of meaning)
- **Read-only renderer**: `RichTextView` is a small React renderer of the nine allowed node types, not the Tiptap read-only renderer or `@tiptap/static-renderer`. The allowlist is tiny, a hand-written renderer needs no dependency, never builds HTML from strings and keeps Tiptap out of every read page; D-048 asked for a Tiptap renderer only to avoid raw HTML, which this also avoids (a test scans the client). The editor (`RichTextEditor`, next/dynamic) is the only Tiptap code.
- **One request form at a time**: a request carries `description` (plain text) or `descriptionDoc`, never both (400 `CONFLICT` on `descriptionDoc`); same for `message` and `bodyDoc`. A plain text alone is stored as paragraphs, so every row reads as a document (`descriptionDoc` falls back to paragraphs of the text); nothing is back-filled by the migration.
- **`orderedList` may carry `attrs.start`** (a whole number from 1), because Tiptap writes it; every other attribute is refused. The client removes what the editor adds by itself (`type: null`, link `target`, `rel`, `class`) before sending (`normalizeEditorDoc`); the server still refuses anything else.
- **Images in Phase 10**: the validator accepts an image only for an id in the activity's inline images (`inlineImageIds` of the store). The attachment table comes in Phase 11 (migration 007), so until then every image is refused with `UNKNOWN_ATTACHMENT` and a new activity can never carry one.
- **Request size**: the JSON body limit of the server is now 256 KB (it was the 100 KB default of `body-parser`), so that a document of up to 100 KB plus the other fields reaches the validator, which refuses a bigger one as 400 `TOO_LARGE` instead of the framework answering 500. This touches every JSON route, not only the manager's.
- **Migration 006** (`006_activity_rich_content.sql`) is a new numbered file (D-085); `activity_schema_test.sql` check 8 covers it. While adding it I found that check 7 of that script (Phase 8) ended up after the `ROLLBACK;` of the script, so it ran outside the transaction; moved the `ROLLBACK;` to the end (check 7 only attempts writes that must fail, so nothing was left behind).
- **Editor test geometry**: jsdom has no layout, so `tests/setup.ts` gives `Range` and `Element` empty `getClientRects` and `getBoundingClientRect` for ProseMirror.
- **Import**: the `description` column becomes a document of paragraphs (one per line) when the draft is created (`createIn`), in the real repository and in the mock.
- **Link**: Change log: 2026-12-03, "Phase 10 notes".

## D-088 Phase 11 implementation details that differ from the task text (no change of meaning)
- **Migration 007** (`007_activity_attachments.sql`) is a new numbered file (D-085), not an edit of `activity_schema.sql`; `activity_schema_test.sql` check 9 runs every rule of the table (type, size, name, inline must be an image, unique key, soft delete). One extra CHECK beyond data-model.md: an inline attachment must be an image type.
- **A soft delete keeps the file** on disk (D-051): the record is marked deleted, the file is never served again, nothing removes the bytes. A refused or failed upload removes the file it had just written.
- **Order of checks of an upload**: scope (404, 403) is checked before the 10 MB body is read, then the multipart body (413, 400), then the type from the signature, then status and caps in the store's transaction (409). The file is written between the checks and the insert.
- **File name**: the multipart file name is read as UTF-8 (`defParamCharset`), the path part is cut off, control characters are removed, at most 255 characters. The download sends an ASCII fallback in `filename` and the real name in `filename*`.
- **Declared type**: a part declared `application/octet-stream` is judged by its content alone; any other declared type must equal the type found from the content (`TYPE_MISMATCH`, 400), or be outside the four allowed types (`UNSUPPORTED_FILE`, 400).
- **Student download** reuses the activity read: an attachment is served only when `visible(activity, student)` is true, so Draft, never-published Cancelled, ineligible, deleted and unknown all give the same 404. The student read lists `files` only.
- **Client**: the files have their own tab "Files" on the activity page (`AttachmentsPanel`), not a part of the form, so a file change never resets or dirties the description form. The image button of the editor is offered only when the activity exists (the create form says to save the draft first); it shows "n of 20 images" and stops at 20. The mock keeps the file bytes in memory only; a page reload keeps the records but the bytes are gone.
- **Editor output**: `trailingNode` is turned off and trailing empty paragraphs are dropped from the document the editor reports.
- **Test environment**: jsdom gets `elementFromPoint`, `elementsFromPoint`, `getClientRects` for ProseMirror; Testing Library waits up to 4 s and a test may take 15 s, because the editor is a separate chunk loaded on demand.
- **Docker**: `docker compose up -d --no-deps server` recreates only the server container; the named volume `activity_attachments` is new and the directory inside is set to mode 700 by the server.
- **Link**: Change log: 2026-12-03, "Phase 11 notes".

## D-089 Phase 12: how import and export were re-checked (2026-12-02)
- **Throwaway environment for real mode**: a fresh database container (migrations 001 to 007 applied by the Docker init) and a server container on port 8091, with the developer's `server/.env` hidden. The developer's local database was not written to, and no shared database was touched. Created data (a second faculty and club, a temporary manager, about 102 imported drafts) disappeared with the containers.
- **T129** stays unticked: only the SC-010 stopwatch (a manager imports 100 rows in under 3 minutes) is missing. The server time for 100 rows was 0.07 s to review and 0.32 s to confirm, which says nothing about the manager's time.
- **Import scope tests kept** in `managerImports.test.ts`: faculty, club and office managers, and a membership that ends between review and confirm (the confirm answers 200 and skips the row; the scope is read again, nothing is created).
- **PDF read back**: `tests/helpers/pdfText.ts` decodes the text of a pdfkit document so the PDF rows and totals can be compared with the CSV and the screen. No new dependency.
- **No product code changed in Phase 12**; no cut of the cut order was applied (PDF export and import stay).
- **Risk noted**: the office-wide registrations PDF took 4.72 s for 203 rows (limit 5 s, SC-011 is stated for the seed data; the rows included 100 bulk imports). If the data grows, that export is the first to pass the limit.
- **Link**: Change log: 2026-12-02, "Phase 12 import and export re-checks".

## D-090 Phase 13: release checks, the blocked tasks and the requirement-to-test map (2026-12-02)
- **Blocked, not passed**: T070, T094, T132 and the SC-010 stopwatch of T129 need a person at the screen. They stay unticked and marked BLOCKED, and the push gate of D-020 stays closed. No written exception exists.
- **T136** stays open and the mapping provisional; seeds and migration 005 are unchanged.
- **Walk-through material**: `quickstart.md` section 8 and `samples/import-100-rows.csv` (organization 5 = Computer Science Club on a fresh seed).
- **Timing script**: `samples/manager-report-timing.ps1` was removed by commit `8a61c1b` without my intent (it vanished from disk after being run; `git add` staged the removal) and is restored unchanged from `55c1957`. The commit was not amended. Cause not proven; an antivirus quarantine is the likely one.
- **T135 push**: nothing is pushed.

### Requirement to task and test map (release 1 additions; completes D-044)

| Requirement | Where it is built | Where it is tested |
|---|---|---|
| FR-007 | `ManagerLookupService.scopeSummary`, `ScopeSummary.tsx`, owning-organization select in `ActivityForm.tsx` | `managerLookups.test.ts`, `ScopeSummary.test.tsx` |
| FR-008 | `AdminOrganizationMember*` (route, controller, service, repository), `features/admin-organizations` | `adminMemberships.test.ts`, `OrganizationManagersView.test.tsx`, `admin-memberships.test.ts`, `managerAccessMatrix.test.ts` (membership rows) |
| FR-009 | publish by owning scope, no approval step; `office-override` in `ManagerActivityService`, `ManagerAnnouncementService`, `ActivityAttachmentService` | `managerScopeHierarchy.test.ts`, `managerAttachments.test.ts` (office upload and delete marked) |
| FR-021 | `helper/richDocument.ts`, `richText.ts`, migration 006, `RichTextEditor` | `RichDocument.test.ts` and `rich-document.test.ts` (shared `rich-doc-cases.json`), `managerRichContent.test.ts`, `ActivityFormRichText.test.tsx` |
| FR-022 | `isHttpsUrl` (server and client), `RichTextView` | link cases of the shared vectors, `RichTextView.test.tsx`, `RichTextEditor.test.tsx` |
| FR-023 | image nodes by attachment id, `RichTextView`, placeholder | image cases of the vectors, `managerRichContent.test.ts`, `RichTextView.test.tsx`, `no-raw-html.test.ts`. The student pages that use the renderer are another group's (D-078) |
| FR-024 | `ActivityAttachmentService`, `fileSignature.ts`, `AttachmentUpload.ts`, `AttachmentsPanel` | `FileSignature.test.ts`, `managerAttachments.test.ts`, `manager-attachments.test.ts`, `AttachmentsPanel.test.tsx` |
| FR-025 | `ActivityAttachmentStorage`, `ActivityAttachmentRepository` (soft delete, audit, status, in use), migration 007 | `managerAttachments.test.ts`, `activity_schema_test.sql` check 9 |
| FR-026 | student download in `ActivityPublicRoute`, `ActivityPublicRepository.attachment` | `activityAttachmentsPublic.test.ts`, `manager-attachments.test.ts` (mock student download) |
| FR-027 | `files` and `inlineImages` apart in the reads | `activityAttachmentsPublic.test.ts`, `managerAttachments.test.ts`. Showing them on student pages is D-078 |
| SC-012 | as FR-021 to FR-023 | the shared vectors (59 cases), `managerRichContent.test.ts`, `no-raw-html.test.ts` |
| SC-013 | as FR-024 to FR-026 | `managerAttachments.test.ts` (types, 10 MB, both caps), `activityAttachmentsPublic.test.ts` (draft, ineligible, deleted) |
| SC-014 | scope resolution (D-055) | `managerAccessMatrix.test.ts`, `managerScopeHierarchy.test.ts` (refusals audited), `ManagerScope.test.ts`, `managerImports.test.ts` and `managerExport.test.ts` (Phase 12) |

- **Link**: Change log: 2026-12-02, "Release checks".

## D-091 Underline, strikethrough and a fixed text colour palette (D-A1; supersedes D-046 in part)
- **Decision**: the allowlist of D-046 gains the marks `underline`, `strike` and `textColor`. A `textColor` mark stores `attrs.color`, one of exactly eight keys: `gray`, `red`, `orange`, `amber`, `green`, `teal`, `blue`, `purple`. A free colour value (hex, rgb, name) and any other attribute are refused. At most one `textColor` per text. The eight values are the `--color-rich-*` tokens in `app/globals.css` (`#4b5563`, `#b91c1c`, `#c2410c`, `#92400e`, `#15803d`, `#0f766e`, `#1d4ed8`, `#7e22ce`), each at least 4.5:1 on white. The colour control is kept (the request allowed dropping it; nobody asked to).
- **Effect**: server validator, mock mirror, contract `RichNode`, shared rule cases (80 now) and the read-only renderer changed together. Plain-text copies are unchanged. No migration: the column is JSONB and old documents stay valid.
- **Link**: Change log: 2026-12-02, "Refined rich-text editor and previews".

## D-092 Heading 1 and horizontal rule are allowed; the toolbar offers only what the server accepts (supersedes D-046 and D-076 in part)
- **Decision**: heading level 1 and the node `horizontalRule` (top level only, no attributes, no content) join the allowlist. The request did not tag them [DECISION], but its typography menu lists Heading 1 and its "+" menu names the horizontal rule, and the server would otherwise refuse both. The "+" menu holds the horizontal rule and the line break (already allowed). Tables, quotes, code, video and embeds stay refused.
- **Rendering**: the page title is the only `h1`, so a description heading 1, 2, 3 renders as `h2`, `h3`, `h4`.
- **Link**: Change log: 2026-12-02, "Refined rich-text editor and previews".

## D-093 The "Source" tab is read-only HTML; editable HTML is refused (D-B4)
- **Decision**: the Source tab shows the markup that the read-only renderer produces from the Tiptap JSON: the renderer draws into a hidden element and its markup is read back as text, with a copy button. Nothing in the client turns a string into markup. Images appear as `<img data-attachment-id="…">` without an address. **Editing HTML is refused**: there is no raw HTML input, now or as a fallback, because it would bypass the allowlist and open script injection.
- **Link**: Change log: 2026-12-02, "Refined rich-text editor and previews".

## D-094 The first image on the create form saves the draft (D-IMG, the recommended choice)
- **Decision**: on the create form the image button works at once. The first image checks the file, then creates a draft with the title and the organization only, uploads the image to it, and the form keeps writing to that draft; "Save draft" then stores the rest with `If-Match`. The hint "Save the draft first to add images" is removed. A message on the form says that a draft was saved.
- **Consequences**: title and organization must be filled first (the server requires both); otherwise a message asks for them and nothing is created. A wrong file creates nothing. A manager who leaves afterwards leaves a draft in the list (there is no delete for activities in this release; it can be cancelled). The draft creation is audited like any create.
- **[CLARIFY]**: confirm that a leftover draft is acceptable. If not, the alternative is to bring the old hint back.
- **Link**: Change log: 2026-12-02, "Refined rich-text editor and previews".

## D-095 How the two previews are built (B1 to B3, B5)
- **Decision**: tabs "Write", "Preview description", "Preview page" and "Source" above the description (read-only activities: "Description", "Preview page", "Source"). The editor stays mounted behind the other tabs. Previews read the unsaved form values and the lists the form already loaded: no save, no notice, no audit row, no request except saved images (token, blob URL, revoked).
- **No student detail page exists in the client yet** (registration group), so there was no student component to reuse for the whole page. `features/activities/components/ActivityDetailLayout.tsx` is a new presentational layout that reuses `ActivityMeta` and `RichTextView`; that group should use it for their page, so there is only one student layout.
- **Reading of B3**: "organization and scope label" is the organization name with its kind, for example "(club)". Inline images appear inside the description where a student sees them, not as a second block after the files (they are not downloads, D-073). The cancellation deadline is worked out in the browser with the server's rule (BR-REG-19). Unsaved activity: "Attachments: not saved yet"; an image that cannot be shown is a labelled placeholder.
- **Link**: Change log: 2026-12-02, "Refined rich-text editor and previews".

## D-096 Text alignment of paragraphs and headings (D-IAL; extends D-091 and D-092; images changed by D-097)
- **Decision**: `paragraph` and `heading` may carry `attrs.textAlign`, one of `left`, `center`, `right`, `justify`. Anything else (`start`, `end`, `null`, an empty or unknown value, another case) refuses the whole document at `attrs.textAlign`. Left is the default and the client does not store it; the server accepts a sent `left` and stores it as sent.
- **Lists and images keep their default**: the server refuses `textAlign` on a paragraph inside a list item, on lists, images and rules. In the editor the Alignment menu is off inside a list, and an aligned paragraph made into a list loses its alignment.
- **Rendering**: the one read-only renderer maps the value to a fixed class (`text-left`, `text-center`, `text-right`, `text-justify`); no style string is built from the document. The editor shows the same classes and reads pasted HTML only for the four values.
- **Editor**: an Alignment menu after Lists; its icon is the current alignment ("Mixed" when the selection differs). Ctrl/Cmd+Shift+L, E, R, J. The shortcuts are taken even where nothing can be aligned, so that Ctrl+Shift+R cannot reload the page and lose the form. Own small Tiptap extension (`components/ui/rich-text-align.ts`), no new package.
- **Changed rule case**: "an unknown attribute on a paragraph" used `textAlign` as its example; it now uses `indent`. 23 alignment cases added (103 in all).
- **Link**: Change log: 2026-12-02, "Text alignment in the editor".

## D-097 Inline images keep their shape; left, center or right (D-IMG-ALIGN; supersedes D-096 in part)
- **Cause of the stretching**: the rich text is a flex column, which stretches a child image to the full width while the height limit stayed. Measured in headless Edge in an 800 px column: a 500x2000 image showed as 798x382, an 80x40 image was blown up to 798 wide.
- **Decision (size)**: the image sits in a plain block and has `height: auto`, `width: auto`, `max-width: 100%` and the existing height limit of 24 rem (`max-h-96`). It only shrinks; it is never enlarged or distorted. No image size is stored, so no width or height attribute is written.
- **Decision (alignment)**: an `image` node may carry `attrs.textAlign`: `left`, `center` or `right`. Center is the default and the client does not store it; a sent `center` is accepted. `justify`, `start`, `end`, `null`, empty and unknown values, and `width` or `style`, refuse the whole document. Images inside list items may be aligned too. Each value is a fixed class (`mr-auto`, `mx-auto`, `ml-auto`).
- **Editor**: the writing area now shows the picture itself (it showed a labelled block before), through the same image component as the read-only pages, so it is fetched with the token and shown from a blob URL (D-074). A selected image is aligned with the Alignment menu (Justify is not offered) or Ctrl/Cmd+Shift+L, E, R. Aligning a selection of text and images moves both; Justify leaves the images as they are.
- **Consequence**: opening a form with images now fetches them for the writing area (one request each), before any preview.
- **Link**: Change log: 2026-12-02, "Inline images keep their shape and can be aligned".

## D-098 The branch is pushed before the full client run and the walk-through (exception to D-020)
- **Decision**: on 2026-12-02 the developer instructed in chat: "commit and push first, test for later commit". The image fix is committed and `feat/activity-management` is pushed without waiting.
- **State at the push**: server tests 588 pass, 1 skipped; client eslint, `tsc --noEmit` and build pass. The last finished full client run passed 914 of 915; the failure (the cold load of the editor in `ActivityFormRichText.test.tsx`) has a test-setup fix that passes with its neighbour alone (16 of 16), and a new full run was still going. The browser walk-through (T070, T094, T132, T146) has not been done.
- **Consequence**: the pushed branch is not verified as a release and should not be merged until the full run is green and the walk-through passes. Fixes go in later commits. Supabase was not touched; migrations 001 to 007 still need the team announcement of pr-notes section 1.

## D-099 The parent-scope marker (supersedes D-062 as to the value of `actorScope`)
- **Decision**: a change is a parent-scope change when the actor has no active scoped membership of the owning organization and the owning organization is below one of theirs. `actorScope` is `faculty` when a faculty membership lies above the owning organization (the nearest one wins), else `office` for an office membership. A direct membership of the owning organization always wins: no marker.
- **Stored in** `AuditLog.after_values`, also for deletions: `actorScope` (parent changes only), `actorOrganizationId`, `actorOrganizationName`, `owningOrganizationId`, `owningOrganizationName`. The organizations are recorded on same-scope changes too, so that History can always say which organization acted. Names are copied at write time, so a later rename does not rewrite history.
- **Covers**: create, import, edit, publish, lifecycle moves, confirmed capacity reduction, announcements, attachment upload and delete. The request names edit, publish, lifecycle and announcement; the others are changes of the same activity and would otherwise appear in History without their origin.
- **Whether linked or not**: the marker follows the position in the organization tree, not the `ActivityManage` link. The old `office-override` value was written only without a link; old rows keep it and read as `office`, with the organization not recorded.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-100 Reading the history
- **Decision**: `GET /manager/activities/{activityId}/history`, permission `activity.manage`, the same scope rule as reading the activity (owning organization in scope, else 404); no `ActivityManage` link is needed to read. Newest first, paged (`page`, `limit`).
- **Content**: every audited change of the activity and of its announcements. Refused attempts (`access_denied`) are not changes and are left out; they stay in the administration audit log.
- **Fields**: who (name), organization, scope, when, action, reason and a list of changed fields with `before` and `after`. No user ids, e-mail addresses or storage keys are returned.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-101 The child organization is not notified
- **Decision**: notifying the owning organization of a parent-scope change is deferred to the next functional group (instruction of 2026-12-03). The marker already holds what such a notice would need.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-102 The amendment ships on `feat/permission-model`
- **Decision**: on instruction, this amendment of 007 is built on `feat/permission-model`, branched from `dev` at `ff1ca75`, together with spec 008. One `pr-notes.md` for the branch is kept in `src/specs/008-permission-model/`.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-103 Two checks that already failed on the base commit
- **Found**: on `ff1ca75`, before any change, the server suite ran 659 tests with 3 failures: two in `activityPublic.test.ts` expect 404 for `/activities/landing`, which the discovery group has since implemented; `profilePersistence.test.ts` cannot load because the client's `api-client.ts` now imports through the `@/` alias, which Node does not resolve.
- **Decision**: repair both in the tests only, so that the server gate is meaningful: the two tests assert what 007 owns (the path is not read as an activity id), and `profilePersistence.test.ts` (a teammate's test) registers a resolver for the `@/` alias before it loads the client file. No application code changes. The second is listed in the pull request notes.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-104 Client checks that already failed on the base commit
- **Found**: on `ff1ca75` the client suite, run alone, had 959 passing and 12 failing tests in 6 files, also when only those files were run. Causes: (1) on Node 24, `fetch` refuses the `AbortSignal` of jsdom, so the activity discovery view always showed a load error in tests (5); (2) two mocks answer `GET /activities/{activityId}` and the registration one, listed first, answered 404 in the wrong envelope for activities only the manager mock holds (6); (3) one registration test still called `/manager/activities` for the list that moved to `/manager/registrations/activities` (1).
- **Decision**: repair them with the smallest change, so that the client gate can pass: the test setup hands `fetch` a Node signal that follows the caller's one; the registration mock falls through for ids that only the manager mock holds; the stale path in the test is corrected. No application code outside mocks and test setup changes. The mock and the test belong to the registration and discovery groups and are listed in the pull request notes.
- **Link**: Change log: 2026-12-03, "Cross-scope edit history".

## D-105 Two filters of the activity list
- **Decision** (instruction of 2026-12-04): the manager activity list has two tick boxes, "Only activities I can manage" and "Only activities I created". The server filters, so paging and totals stay right.
- **Meaning**: "can manage" is exactly `canManage`: an `ActivityManage` link, or every activity in scope for an office manager (D-057), for whom the first box therefore changes nothing. "I created" is `Activity.created_by_user_id`. The two combine, and neither widens the scope of D-055.
- **Contract**: 1.9.0, query parameters `manageable` and `createdByMe`. No schema or migration change.
