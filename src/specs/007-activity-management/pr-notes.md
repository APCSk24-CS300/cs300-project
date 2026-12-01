# PR notes: Activity Management (007)

Kept current while the feature is built. Source for the PR description.

## Branch

Not created yet. Start it from the latest `dev` once the system-admin PR is merged, or from `feat/system-admin` if it is not; state which here when the branch is made.

## DB changes (affect every teammate's Docker database)

- New permission code `activity.reports.view`, added by migration and granted to the manager role only. `reports.view` is not reused (D-006).
- Planned migration `activity_schema.sql` for the activity fields the schema lacks (see the spec, "DB, Config and Environment Changes"). Details are fixed in the plan.

## Scope of this release

In: UC-18 (create, edit, publish, lifecycle, sessions, capacity, eligibility, deadlines, waiting-list rules), UC-19 (create and publish announcements), UC-20 (on-screen statistics and charts for one activity and the department).

Out: activity import (UC-18 A11, API-GAP-ACT-09), report export (UC-20 A6/A7, API-GAP-ACT-08), announcement edit (UC-19 A7), manual override of the cancellation deadline (UC-18 A17).

## Overlaps to check after merge

- Activities list and detail pages and `GET /activities/landing` (404 today) belong to the landing and registration work.
- Registration group endpoints are reused for waiting-list moves and notices.
