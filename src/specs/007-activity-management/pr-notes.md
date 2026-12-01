# PR notes: Activity Management (007)

Kept current while the feature is built. Source for the PR description.

## Branch

Not created yet. Start it from the latest `dev` once the system-admin PR is merged, or from `feat/system-admin` if it is not; state which here when the branch is made.

## DB changes (affect every teammate's Docker database)

- New permission code `activity.reports.view`, added by migration and granted to the manager role only. `reports.view` is not reused (D-006).
- Planned migration `activity_schema.sql` for the activity fields the schema lacks (see the spec, "DB, Config and Environment Changes"). Details are fixed in the plan.
- The same migration widens the `ImportSession.resource` check so it accepts `activities` (additive, idempotent).

## Scope of this release

In: UC-18 (create, edit, publish, lifecycle, sessions, capacity, eligibility, deadlines, waiting-list rules), UC-19 (create and publish announcements), UC-20 (on-screen statistics and charts for one activity and the department).

Added by D-012 (2026-12-01): activity import (UC-18 A11) reusing the admin import session engine, and CSV and PDF export of each report area (UC-20 A6/A7).

Out: announcement edit (UC-19 A7), manual override of the cancellation deadline (UC-18 A17).

## Overlaps to check after merge

- Activities list and detail pages and `GET /activities/landing` (404 today) belong to the landing and registration work.
- Registration group endpoints are reused for waiting-list moves and notices.

## New dependency (config change for every teammate)

- Server runtime dependency `pdfkit` 0.21.0 (MIT), pure JavaScript, no install scripts. `npm audit` on its resolved lockfile (2026-12-01): 0 vulnerabilities. Repeat after the real install and record the result here.
- Font files Noto Sans Regular and Bold under `src/server/assets/fonts/`, licence SIL Open Font License 1.1, `OFL.txt` beside them (added during implementation).
- **Docker**: the server's `node_modules` is a named volume, so the new package is not seen until that volume is removed once (`docker compose down`, remove the project's `node_modules` volume, `docker compose up --build`). Do not use `down -v`: it deletes the database.
- Client forwarder `/api/backend`: forwards the `content-disposition` response header (one entry added to its allowlist) and the three new path prefixes.

## Known limitation: PDF in mock mode

The MSW mock returns a CSV built from the mock figures and a **fixed sample PDF** for every area. The real PDF layout, fonts and Vietnamese text are only verified in real mode and by server tests.

## Overlap with the admin group (import and audit)

Activity import reuses the shared CSV/XLSX parsers, the `ImportSession` table (through its own manager repository) and the `ImportWizard` screen. The manager import has its own resource, routes, controller, service and repository (D-015). The only admin import file edited is `src/server/src/controllers/AdminImportController.ts`, with a guard that refuses manager import sessions with 403. `types/AdminImport.ts`, the admin service and repository, and the `ImportResource` contract enum are not changed. The reports extraction (shared chart and table code from the admin `ReportsView`) is listed as an overlap, and the existing admin report tests must stay green. After merge, check: admin user import and category/criteria import still work; an administrator cannot read or confirm a manager import session; the admin reports screen looks and behaves the same.

## Push gates (D-020)

Nothing is pushed until **T013** (migration applied twice and the SQL test run against the Docker database) and **T070** (real-mode run, with the stopwatch times for SC-001 and SC-010) have passed. A blocked result is not accepted. The only way around a gate is an explicit written decision by the user recorded in `decisions.md`.

## Notification text

Student-facing notices are Vietnamese (D-018). The existing seed notifications are English and are left as they are. Type codes: `activity_schedule_changed`, `activity_cancelled`, `activity_capacity_waitlisted`, `activity_capacity_cancelled`, `activity_announcement`.
