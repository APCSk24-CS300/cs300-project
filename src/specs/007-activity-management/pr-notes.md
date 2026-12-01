# PR notes: Activity Management (007)

Kept current while the feature is built. Source for the PR description.

## Branch

`feat/activity-management`, created 2026-12-01 **from `feat/system-admin`**: after a fresh fetch `origin/dev` does not contain the admin routes or specs, so the system-admin PR is not merged (D-030). Rebase onto `dev` once that PR is merged.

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

## Phase 1 results (contract, dependency, database)

- **Contract**: `docs/api/openapi.yaml` 1.4.0 to 1.5.0 with 23 operations (22 manager, 1 student read), all `$ref`s resolve; `docs/api/openapi-changes.md` has the API-GAP-ACT-01 to 07 entry; client types regenerated.
- **pdfkit 0.21.0** installed with `--save-exact`. `npm audit` on `src/server` (2026-12-01) reports 4 findings, **none in pdfkit or its dependencies**: `body-parser` (high), `qs`, `minimatch`, `typedoc` (moderate). They exist without this feature and are not fixed here. The lockfile adds no install-script package (only the existing `bcrypt` has one).
- **Font**: Noto Sans Regular and Bold from `github.com/notofonts/notofonts.github.io` (`fonts/NotoSans/hinted/ttf/`), `OFL.txt` from `github.com/notofonts/latin-greek-cyrillic` (checked: SIL Open Font License, Version 1.1, Copyright 2022 The Noto Project Authors). Vietnamese coverage is verified by the PDF test in Phase 6.
- **Database (T013)**: `activity_schema.sql` applied twice to the local Docker database (`myHCMUS-db`), both runs succeeded; `activity_schema_test.sql` passes all six checks (it ends with `ROLLBACK`). The local database now has the migration applied, so teammates who run `docker compose up` on an existing volume must apply it once by hand.
- **Registration queue note (R7)**: `Registration.queue_sequence` is unique across the whole table, not per activity, so moving registrants to the front of one activity's queue uses numbers below the table-wide minimum (`min - 1`, `min - 2`, ...), earliest-registered displaced person first (D-031).

## Phase 3 and 4 (server) results

- **Real SQL verified** against a clone of the Docker database (`myhcmus_verify`, dropped afterwards): create, edit, stale version, publish, the database check, the student read, capacity reduction with queue numbers (-1, 0 for a table whose smallest number was 1), notices without duplicates on a retry, one pending email row per notification, in-place session update, lookups and the denial audit entry all behave as the fakes do.
- **Gates**: server 372 tests (371 pass, 1 skipped). Client eslint and tsc clean, build compiles; 626 of 627 tests passed in the full run, the one failure (`RolePermissionsEditor`, an existing test) passed on its own straight after, a timing flake under load.
- **Contract**: 25 new operations (D-035). `ManagerActivity` fields for a draft are nullable (D-039).
- **Admin code touched**: only the three-line guard in `AdminImportController.ts` (D-015, D-036).

## Phase 5 and the server of Phase 6 (results)

- **Announcements**: published, listed newest first, embedded in the student read, one notification per distinct confirmed or waitlisted registrant and follower (4 on the fixture), none for cancelled or rejected registrants; a notice failure keeps the announcement and a retry never notifies twice (unique index; the notice step was also exercised on the real database in the earlier clone run).
- **Reports and export**: three areas as JSON, CSV (UTF-8 with a byte order mark, English headers, formula guard, `TOTAL` row) and PDF (pdfkit 0.21.0 with Noto Sans embedded; the font covers every Vietnamese letter and tone mark, checked with fontkit). A failed query is `503 EXPORT_FAILED` JSON and no file.
- **Real SQL checked** on a clone of the Docker database: the department report of the organization with the most registrations equals direct SQL counts for confirmed, waitlisted, cancelled, pending, rejected, attended and absent; the one-activity scope equals its registration counts; an empty period is zeros; every query answered in under 25 ms on the seed data (limit 3 s).
- **Server tests**: 402 tests, 401 pass, 1 skipped.
