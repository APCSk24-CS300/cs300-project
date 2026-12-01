# Decisions: Activity Management (007)

Each entry records a decision, who made it and why. Entries D-001 to D-006 are the final answers given for the five open clarifications and the permission and scope-cut confirmations (session 2026-12-01). They are not to be asked again.

## D-001 Schedule changes and the cancellation deadline (UC-18 A17)

- **Decision**: Any schedule change, including a change of the start time only, recalculates the cancellation deadline per BR-REG-19 and notifies affected registrants. Manual override of the cancellation deadline is not supported in this release.
- **Effect**: FR-018 rewritten; FR-011 shows the deadline as calculated and not editable; no override field in any API gap; listed as out of scope.
- **Source**: product owner, 2026-12-01.

## D-002 PDF export of reports is out of this release (UC-20 A6/A7)

- **Decision**: No report export. Recorded as API-GAP-ACT-08 with no tasks. The reports screen has no export control.
- **Effect**: FR-052 rewritten; moved to out of scope.
- **Source**: product owner, 2026-12-01.

## D-003 Activity import is out of this release (UC-18 A11)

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
