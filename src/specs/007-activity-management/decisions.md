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
