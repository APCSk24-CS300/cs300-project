# PR notes: Activity Management (007)

Kept current while the feature is built. Source for the PR description. **Read this first; the dated sections further down are the history, and where they differ from this top section, this section is current.**

## 1. Supabase: migrations to apply, in order (team action)

| # | File in `src/db/migrations/` | Content |
|---|---|---|
| 1 | `001_schema_migrations.sql` | the `schema_migrations` table |
| 2 | `002_system_admin.sql` | administration (spec 006); harmless if the former `admin_schema.sql` was applied |
| 3 | `003_activity_management.sql` | activity columns, tables, indexes, permission `activity.reports.view`; harmless if the former `activity_schema.sql` was applied |
| 4 | `004_activity_organization_hierarchy.sql` | `Organization.parent_organization_id`, `OrganizationMember.scope_level`, level back-fill |
| 5 | `005_activity_organization_parents.sql` | data: the PROVISIONAL organization parents |
| 6 | `006_activity_rich_content.sql` | `Activity.description_doc`, `ActivityAnnouncement.body_doc` |
| 7 | `007_activity_attachments.sql` | table `ActivityAttachment` |

**Team announcement step, before the push**: (1) look at what Supabase has recorded: `SELECT name FROM schema_migrations` (no such table means nothing); (2) tell the team which of the files above will run and agree a time; (3) at that time run `sh db/migrate.sh` with the Supabase connection set (`PGHOST`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE=require`, `MIGRATE_DB=postgres`); (4) record here the date, time and who ran it. Whoever deploys the server must also give it a persistent directory for attachments (`ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY`).

**Applied on Supabase at: not applied.** Nothing in this work connected to Supabase.

Verified locally: all seven on an empty database (fresh Docker init, 2026-12-02), run twice; `activity_schema_test.sql` and `hub_schema_test.sql` pass on it; `admin_schema_test.sql` passes on a database with 001 and 002 only.

## 2. Overlap with the administration group (tell them in the PR)

- **Test-only change to their file**: `C/src/features/admin-config/components/ConfigurationView.test.tsx`, one assertion now waits for the dialog to close (details below).
- New administrator screen "Organization Managers" (`/admin/organizations`, navigation entry) and the three membership operations, implemented under `users.manage` (they were declared in the contract and not built).
- `GET /admin/organizations` returns `parentOrganizationId`; the organization type value `faculty_unit` is now `faculty` (contract 1.6.0). Admin clients that send or compare `faculty_unit` must change.
- The administrator area's schema file moved to `migrations/002_system_admin.sql`.
- Server-wide: the JSON body limit is 256 KB (was 100 KB), for every route.

## 3. BLOCKED: needs the developer at the screen. The push gate stays CLOSED

| Task | What is missing | Why it is blocked |
|---|---|---|
| T070 | the browser walk-through of release 0 flows with stopwatch (SC-001, SC-010) | a person has to use the browser and time it; ticked only when T094 passes |
| T094 | the walk-through again after the organization-tree rework | needs the user at the screen |
| T132 | the release walk-through (rich text, files, admin memberships, student download, SC-001, SC-012 to SC-014) | needs the user at the screen |
| T129 (part) | SC-010: a manager imports 100 rows in under 3 minutes | a stopwatch on a person; the automated and real-mode parts are done |

The steps are in `quickstart.md`, section 8. **Nothing is pushed** (D-020); the only exception is a written decision of the user in `decisions.md`.

## 3a. Editor refinement and previews (2026-12-02, D-091 to D-095)

- Server allowlist is wider (underline, strike, eight palette colours, heading 1, horizontal rule): deploy the server together with the client, or the new formats are refused. Local Docker needs a server restart. No migration.
- Registration group: build the student activity page on `features/activities/components/ActivityDetailLayout.tsx` and `RichTextView`; the manager's "Preview page" shows exactly that layout. This adds one file to `features/activities`; nothing of theirs changed.
- New theme tokens `--color-rich-*` in `app/globals.css`.
- To confirm (D-094): the first image on the create form saves a draft that stays if the manager leaves.
- Bundle (gzip, first load): `/manager/activities/new` 209983 to 212786 bytes (+2803), `/manager/activities/[activityId]` 215561 to 217826 (+2265); other routes within 62 bytes apart from unrelated administrator changes; the lazy editor chunk 131027 to 133209 (+2182) and in no route's first load.
- Gates: client eslint, `tsc --noEmit`, build, tests 859 of 859 (104 files, run alone); server tests 550 pass, 1 skipped; local server restarted: `/health` 200, the running server accepts the new formats and refuses a free colour (checked with requests that store nothing).
- Not checked in a browser: T146 (quickstart 8.8).

## 3b. Text alignment (2026-12-02, D-096)

- **Server change**: the rich-text allowlist accepts `textAlign` (`left`, `center`, `right`, `justify`) on paragraphs and headings outside lists. Deploy the server with the client; restart the local Docker server. No migration.
- Gates: client tests 889 of 889 (104 files, run alone); server tests 574 pass, 1 skipped (575); eslint, `tsc --noEmit` and build pass.
- Two earlier full runs failed on this slow machine (3 waits for first data over 4 s, all passing alone; then a real race in `ScopeSummary.test.tsx`, which read the organization select before the form filled it, now waited for). No timeout was raised.
- Bundle (gzip): both manager form routes +189 bytes, lazy editor chunk 133209 to 133967 (+758), compared with the previous commit.
- Browser check of the shortcuts: T146 (quickstart 8.8, step 7).

## 3c. Inline images (2026-12-02, D-097)

- Fixed: images were stretched by the flex column of the rich text.
- **Server change**: the allowlist accepts `textAlign` (`left`, `center`, `right`) on `image`. Restart the local Docker server. No migration.
- Measured in headless Edge with the built CSS (container 800 px and 340 px; before: tall 500x2000 shown 798x382, small 80x40 shown 798 wide). After: wide 2000x500 shows 798x200 (338x85); tall 500x2000 shows 96x382; small 80x40 stays 80x40; 3000x3000 shows 382x382 (338x338). Ratios equal the natural ones; left, center and right sit where they should.
- The writing area now shows pictures, so opening a form fetches them once.
- Server tests 588 pass, 1 skipped (589); eslint, `tsc --noEmit` and build pass. **Client full run not yet green at the push (D-098)**: 914 of 915, then the editor was preloaded in two test files (16 of 16 alone); the next full run was still going.
- **Do not merge yet**: pushed early on the developer's instruction; the walk-through is still open.
- Bundle (gzip, against the previous commit): `/manager/activities/new` -534 bytes, `/manager/activities/[activityId]` +274, lazy editor chunk 133967 to 137771 (+3804).
- The student detail page does not exist yet; it gets this through `ActivityDetailLayout` and `RichTextView`.

## 4. Provisional parent mapping (T136)

The parents of the seeded organizations (migration 005) come from a spreadsheet that has not been confirmed (D-082). Under the Faculty of Mathematics and Computer Science: Computer Science Club, Robotics and AI Club. Directly under the Student Affairs Office: the faculty and every other seeded unit. It decides who may manage what, so confirm it before relying on faculty scope. T136 stays open; a correction is a new migration (never an edit of 005 once pushed). Seed files are unchanged.

## 5. PR description (release 1)

- **Database**: migrations above. New permission codes: `users.manage` (920), `roles.manage` (921), `audit.read` (922) (administration), `activity.reports.view` (manager).
- **Environment**: new server variable `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (default `data/activity-attachments`).
- **Docker**: new named volume `activity_attachments` at `/app/data/activity-attachments`. Existing checkouts: `docker compose up -d` recreates the server container with it.
- **Contract**: 1.6.0 (organization-tree scope, `faculty` value, scope fields, membership operations, `RichDocument`, attachments and downloads).
- **Client packages**: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`, all pinned `3.35.1`, licence MIT. `npm audit --omit=dev`: 0 findings; 11 findings in development tooling only, none from these packages. Server: `pdfkit` 0.21.0 (MIT).
- **Bundle** (gzip first-load JS): `/manager/activities/new` 206,092 B before rich content, 209,983 B after phase 11 (+3.9 KB, budget +250 KB); `/manager/activities/[activityId]` 209,086 B, 215,561 B (+6.5 KB, budget +60 KB). The editor loads on demand and is in no first-load chunk.
- **Other groups**: the student pages that show rich text and files belong to the landing and registration group (D-078); this PR gives them the API and `RichTextView`. `GET /activities/landing` stays theirs.
- **Known limits**: the organization tree cannot be edited on screen (D-065); announcements cannot be edited (D-004); no notices for file changes (D-077); mock mode keeps attachment bytes only until a page reload, and offers no PDF export; the office-wide registrations PDF took 4.72 s of its 5 s limit with 203 rows.
- **Cuts of the cut order**: none applied.
- **Slow client test runs** on the developer's machine (2 to 18 minutes): investigated below, likely antivirus file scanning, not proven, no configuration changed to hide it. Two waits in editor-related tests can run out in a slow run (`ActivityDetailView` seen once).

---

# History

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

## Phase 7 checks (so far)

- **Access matrix (T067)**: all manager and student-read operations against anonymous, student, administrator, M1, M2, M3 and M4; a coverage scan fails when a `Manager*Route.ts` operation is missing; a new test shows the two permissions are separate (`activity.reports.view` for reports, `activity.manage` for writes, and the admin `reports.view` opens neither).
- **No secrets in audit (T068)**: `managerAudit.test.ts` checks who, what and when on every manager write, only the changed fields on an edit, and no token, password or personal-data field.
- **Overlaps (T072)**: the server has no registration code that reads `Activity.capacity`. The one reader is the AI view `ai_activity_public_v` (read only, owned by another group): with a NULL capacity `seats_left` is NULL and nothing fails; it lists published and ongoing activities only, so drafts stay hidden. `GET /activities/landing` is still another group's route (404 on the server until they add it); the client allowlist keeps `landing` apart from the activity id (D-025, tested). No code of those groups was edited.
- **Admin import and reports (T073)**: the existing admin suites run unchanged inside the server run (404 tests, 403 pass, 1 skipped, 0 fail). The admin import guard refuses `activities` sessions with 403 (`adminImportGuard.test.ts`).
- **States sweep (T074)**: each new screen has loading, empty, error with retry, 401, 403 and axe tests; the form, lifecycle controls and export buttons are covered through their screens' tests.

## T069 / T071 / T070 real-mode run (Docker, 2026-12-01)

Setup: `docker compose stop server`, `rm`, removed only the `myhcmus_node_modules` volume (not `down -v`), `docker compose up --build -d server`; `/health` 200 and `pdfkit` present in the container. `activity_schema.sql` applied twice to the existing database (both exit 0, only "already exists, skipping" notices) and `activity_schema_test.sql` ran to ROLLBACK without error; `activity.reports.view` is granted to `manager` only.

**Timing (T069, `samples/manager-report-timing.ps1`, department 1, 2026-01-01 to 2026-12-31)**: reports 0.30 / 0.08 / 0.09 s (limit 3 s); CSV exports 0.07 to 0.09 s and PDF exports 0.61 to 0.71 s (limit 5 s). All PASS.

**SQL cross-check (T071, SC-004)**, department 1, year 2026, after the run: the report says 10 activities, 10 sessions, by status cancelled 1, completed 1, draft 5, published 3, registrations confirmed 1 and all other counts 0; direct SQL (first session start, Vietnam time) gives the same numbers. One-activity scope ACT001 on its day: confirmed 1 in the report and in SQL. The seed data has no attendance rows for department 1, so attended, absent and verified are 0 in both.

**API flows run against the real server and database** (script in the session scratchpad, 30 checks, all as expected): create with an end before a start is refused with the field named; create, publish; the student sees the draft as 404 and the published activity as 200; published to completed is refused (409 `INVALID_TRANSITION`); published to ongoing to completed; a session date change moved the cancellation deadline from 2026-12-18 to 2026-12-20; a stale `If-Match` gives 412 with the current copy; cancel; a blank announcement message is refused and a valid one is published, listed and shown on the student read; the import template downloads, an upload of 5 rows reviews 3 valid and 2 invalid (`UNKNOWN_CATEGORY`, `UNKNOWN_ORGANIZATION`), confirm creates exactly 3 drafts with 3 `activity.import_create` audit rows and one `activity.import_confirm`, and confirming again gives 409; M2 (department member, not linked) gets 403 on edit, announcement and transition and can read with `canManage=false` and read the department report; M3 (no membership, no link) gets 404 on the same writes and 403 on the department report; each refusal wrote an `access_denied` audit row (3 for M2, 4 for M3); the administrator gets 403 on `/manager/activities`; an empty period is zeros; an end date before the start is 400; the CSV starts with the byte order mark `EF BB BF`.

**Database stopped, export asked**: the first attempt ended the server (see D-043). After the fix the export answered 503 JSON (`SERVICE_UNAVAILABLE`), no file, `/health` stayed 200, and the same export worked again after the database came back.

**Test data left in the local database**: 6 activities titled `E2E ...` (3 imported drafts, 3 created through the API, of which one is completed and one cancelled) and their audit rows, and two deactivated temporary managers `TMP-M2` and `TMP-M3` (audit rows reference them, so they were deactivated, not deleted).

**What is NOT done, so T070 stays open**: the screen walk-through in a browser in real mode (UC-18, UC-19, UC-20 pages, the CSV opened in a spreadsheet, the PDF read by eye) and the two stopwatch measurements, SC-001 (create, save and publish a valid activity in under 5 minutes) and SC-010 (review and confirm 100 valid import rows in under 3 minutes), which need a person at the screen. No push until the user records those results or a written exception in `decisions.md` (D-020).

## PR summary (T075)

**What was done**: manager area for activities (UC-18 including CSV/XLSX import, UC-19 announcements, UC-20 reports with CSV and PDF export), full stack: contract 1.5.0 (25 operations), migration, server, client (real and MSW mock), specs.

**DB changes** (`src/db/activity_schema.sql`, idempotent, run last by `docker-init/00-myhcmus.sh`): new Activity and ActivitySchedule columns, nullable capacity and draft fields (conditional CHECK), `ActivityEligibleYear`, a unique index on notifications (one notice per person per announcement), the widened ImportSession check, report indexes, and the permission `activity.reports.view` granted to `manager` only. Applied twice to the Docker database with `activity_schema_test.sql` passing.

**New dependency**: `pdfkit` 0.21.0 and the Noto Sans font files with the OFL licence in `src/server/assets/fonts`. **Docker**: remove the `myhcmus_node_modules` volume once (`docker volume rm`, never `down -v`) and run `docker compose up --build`. No new environment variables.

**Changes to other groups' code (minimal)**: `RequireAdminAccess.ts` exports an alias; `AdminImportController.ts` refuses manager `activities` import sessions with 403 on GET, confirm and cancel (D-015, D-036); `connections/db.ts` gets a pool `error` listener so a lost database connection no longer ends the process (D-043); client `libs/api-client.ts` (new error codes, `body` on `ApiError`), the backend forwarder (`content-disposition`) and `libs/navigation.ts`. The admin reports view and the registration and landing code were not edited.

**Known limits**: mock-mode PDF is one fixed sample page; the one-activity scope report returns one row for that activity; disabled users with a still-valid token (KG-01 from 006) is unchanged; `GET /activities/landing` stays another group's route (404 until they add it); the AI pool (`aiDb.ts`) has no error listener either.

**Open before any push (D-020)**: T070 browser walk-through and the SC-001 and SC-010 stopwatch measurements. The branch has not been pushed.

## Planned 2026-12-02: rich content, attachments, scope hierarchy (D-046 to D-061, not built yet)

- **DB**: `Activity.description_doc`, `ActivityAnnouncement.body_doc` (JSONB); new table `ActivityAttachment`; `Organization.parent_organization_id`; `OrganizationMember.scope_level`, back-filled; parents of seeded organizations set by the migration. All in `activity_schema.sql`, additive and re-runnable.
- **New env var**: `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (default `data/activity-attachments`).
- **New Docker volume**: `activity_attachments` mounted at `/app/data/activity-attachments` (files would be lost on rebuild without it, as with `avatars`). Teammates run `docker compose up --build`; no `down -v`.
- **New client dependencies**: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`, all 3.35.1, MIT. `npm audit` result to be added when installed. Bundle-size numbers to be added (plan, bundle gate).
- **Overlap with the admin group (006, UC-29)**: this feature implements the contract's existing `GET`/`POST /admin/organizations/{organizationId}/members` and the end-membership operation, adds `scopeLevel`, adds `parentOrganizationId` to `Organization`, and adds one admin screen "Organization managers". Nothing else in the admin UI changes. Needs the admin group's review.
- **Contract value change for the admin group (D-067, corrects the earlier "finding")**: `faculty_unit` was a deliberate mapping of the database value `faculty`. The product owner asked for `faculty` in the contract; task T090 changes the YAML, the server maps, the client mock and the tests together. Admin clients that filter by `faculty_unit` must use `faculty` after it.
- **Behaviour change for managers**: scope moves from department membership (D-005) to the hierarchy (D-055); the office may edit any activity (D-057). The access matrix and the T070 run must be redone after the change.
- **Known limit (D-065)**: the organization hierarchy cannot be edited in release 1; the migration sets parent links for the seed data. A manager's scope level changes only through the admin membership screen (end the membership, assign a new one).
- **Deadline and cut order (D-069)**: cut-off Friday 2026-12-04 23:59, check Saturday 2026-12-05 12:00. Cut order: PDF export, attachment versioning (already deferred), inline-image cap UI, activity import. Never cut: rework, scope enforcement, UC-18 and UC-19 core.
- **Design-doc issue (D-072)**: link to be added by task T079a (one issue for `OrganizationMember.scope_level`, `Organization.parent_organization_id`, `ActivityAttachment`, and the JSONB columns `Activity.description_doc`, `ActivityAnnouncement.body_doc`). Not filed yet.
- **Student pages (D-078)**: owner is the landing and registration group. This feature delivers the student read, the download and the exported `RichTextView`; showing rich text, images and files on the student activity page is theirs to do.
- **Provisional mapping (D-082)**: parents of the seeded organizations come from `activity-parent-mapping.xlsx`, not yet confirmed by the product owner. Follow-up task T136 (post-merge) confirms it and updates the migration if it differs.
- **Admin overlap (D-083)**: the "Organization managers" screen also shows each organization's parent, read only. Parents are set by migration only (D-065).

## Phase 8 results (rework to the organization tree, 2026-12-03)

- **Database**: `activity_schema.sql` applied twice to the Docker database (exit 0 both times) and `activity_schema_test.sql` ran to ROLLBACK without error, including the new hierarchy check (self-parent refused, bad scope level refused, seed parents, back-fill). Seeded parents follow the PROVISIONAL mapping of D-082; active manager memberships: 13 club, 2 faculty, 1 office.
- **Contract 1.6.0**: scope wording of 13 operation descriptions rewritten to the organization-tree rule and the office override; `faculty_unit` replaced by `faculty` in the three enums (correction row in `openapi-changes.md`, D-067). Admin clients that sent or compared `faculty_unit` must use `faculty`; the admin group has to be told.
- **Gates**: server `npm test` 417 pass, 0 fail, 1 skipped (418); client `npx vitest run` 92 files, 687 tests, all pass; `npx eslint .`, `npx tsc --noEmit` and `npm run build` clean.
- **New tests**: `S/tests/unit/ManagerScope.test.ts` (4), `S/tests/integration/managerScopeHierarchy.test.ts` (8), the access matrix with the club, faculty and office callers, a mock hierarchy test in `C/src/mocks/handlers/manager-activities.test.ts`. Expectations changed only where D-005 was encoded: a faculty manager's organization list and department report now include the clubs below it (3 tests).
- **Real-mode run (T093)** against the Docker server and database with three temporary managers (club, faculty, office; created through the admin API, memberships by SQL, deactivated afterwards): 36 of 36 checks pass: scope lists (1, 3 and 16 organizations); create only inside the scope; reads and writes per level (404 outside the scope, 403 in scope without the link, office edit allowed); the office edit is marked `office-override` in the audit row and a linked manager's write is not; refused requests audited (8 rows); the faculty report counts both clubs and not the outsider and equals the SQL count (17); the club report equals its SQL count; the CSV export follows the scope; an ended membership and a membership without a scope level grant nothing on the very next request.
- **Test data left in the local database**: three more deactivated temporary managers per run (`STF-...`, four runs, the first three incomplete) and their audit rows, plus about 12 activities titled `T093 ...` (clubs Computer Science, Robotics and AI, Photography). The earlier `E2E ...` data is also still there.
- **Not done**: T094, the browser walk-through after the rework (needs the user at the screen). T070 stays open.

## Numbered migrations and the Supabase apply order (2026-12-03, D-085)

Constitution 2.0.1: schema changes live in `src/db/migrations/`, run by `src/db/migrate.sh`, recorded in `schema_migrations`.

**Migrations to apply on Supabase, in this order** (all idempotent; `migrate.sh` skips what is recorded):

1. `001_schema_migrations.sql`: the `schema_migrations` table.
2. `002_system_admin.sql`: administration (spec 006). Harmless if `admin_schema.sql` was applied before.
3. `003_activity_management.sql`: activity columns, tables, indexes, permission `activity.reports.view`. Harmless if `activity_schema.sql` was applied before.
4. `004_activity_organization_hierarchy.sql`: parent column, scope level, level back-fill.
5. `005_activity_organization_parents.sql`: PROVISIONAL parents of the seeded organizations (D-082, T136).

Still to come in this feature: `006` (rich content columns, T104) and `007` (`ActivityAttachment`, T116). The `ActivityAttachment` table and the extra permission codes do not exist yet; the only permission codes added so far are `users.manage` (920), `roles.manage` (921), `audit.read` (922) in 002 and `activity.reports.view` in 003.

**Team announcement step** (before the push, Constitution VII): tell the team which of the migrations above the shared Supabase database has not recorded yet (`SELECT name FROM schema_migrations`; a database without that table has none), agree a time, then run `sh db/migrate.sh` with the Supabase connection variables set (`PGHOST`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE=require`, `MIGRATE_DB=postgres`). Nobody applies it ahead of the announcement. Applied on Supabase at: **not yet applied** (record date, time and who ran it here).

**Verification (2026-12-03)**: a fresh container from the real `docker-init` script applied 001 to 005 and recorded five rows; a second `migrate.sh` skipped all five; every file run twice by hand more produced no error; the same files on the existing Docker database `myHCMUS` (twice) recorded five rows and changed no data; `admin_schema_test.sql` passes on a scratch database with 001 and 002 only, `activity_schema_test.sql` and `hub_schema_test.sql` pass after 005. Test data (`T093 ...` activities, temporary managers, `E2E ...` activities) stays in the local database only and is in no migration.

**Retrofit note**: `admin_schema.sql` was already pushed on `feat/system-admin` and `activity_schema.sql` on `feat/activity-management`. Their content moved to 002 and 003 with the same effect; only header comments, two "run the earlier migration first" messages and the `schema_migrations` insert were added. This is a one-time retrofit; from now on a pushed migration is never edited.

## Phase 9 results (scope on screen and admin membership assignment, 2026-12-03)

- **Contract (C-31 to C-33)**: `ManagerOrganization` gains `scopeLevel`, `parentOrganizationId`, `via`; `GET /manager/organizations` gains `data.summary` (`label`, `childCounts`); `Organization.parentOrganizationId` (read only); `OrganizationMembership.scopeLevel` and `userFullName`; the assign request requires `scopeLevel`; the three membership operations are implemented (UC-29, `users.manage`). Still contract 1.6.0 (not pushed). Client types regenerated.
- **Server**: `ManagerLookupRepository` and `ManagerLookupService.scopeSummary` (pure, tested); new `AdminOrganizationMember{Repository,Service,Controller}` and `AdminOrganizationMembersRoute`, mounted next to the organization list; assign and end write the `OrganizationMember` row and the audit entry (`organization.member_assign`, `organization.member_end`) in one transaction; the admin organization list returns `parentOrganizationId`. Scope level must match the organization type (club to club, faculty and department to faculty, Student Affairs Office to office).
- **Client**: `ScopeSummary` above the activity list, kind in the owning-organization options, admin screen "Organization Managers" (`/admin/organizations`, navigation entry, parent shown as read-only text, assign and end dialogs, ended memberships on request), mock handlers that share the manager mock so the scope follows on the next request, `backend-path` allows the member paths.
- **Gates**: server `npm test` 430 pass, 0 fail, 1 skipped (431 tests; new: `managerLookups` 6, `adminMemberships` 7, access matrix 3 more operations); client `npx vitest run` 95 files, 707 tests, all pass (new: member screen 8, scope line and select 7, mock handler 5); `npx eslint .`, `npx tsc --noEmit` and `npm run build` clean.
- **Real-mode run** (`t102.mjs`, Docker server and database, temporary manager deactivated afterwards): 19 of 19 checks pass: scope level mismatch 400, student refused, unknown organization 404, assign 201 with name and parent, duplicate 409, club scope and the faculty with "(includes 2 clubs)" on the next request, list, parent in the organization list, manager refused 403, end 200, no scope after the end, second end 409, both audit rows.
- **Test data left in the local database**: one more deactivated temporary manager (`STF-...`, name `T102 ...`) with two ended memberships.
- **Not done**: no browser walk-through of the new screen (part of T094 and T132, needs you at the screen).

## Phase 10 results (rich content, 2026-12-03)

- **Contract (C-25 to C-27)**: `RichDocument` and `RichNode`; `descriptionDoc` on the manager activity (read, create, update) and the student read; `bodyDoc` on announcements (read, create). Still contract 1.6.0. Plain-text callers keep working.
- **Database**: migration `006_activity_rich_content.sql` (two nullable JSONB columns); applied twice to the Docker database, `activity_schema_test.sql` check 8 passes. For Supabase it is the sixth migration, after 005.
- **Server**: `helper/richDocument.ts` (allowlist validator, plain text, paragraphs from text), `helper/richText.ts` (reads either form of a field), used by the activity and announcement services; repositories write the document and the plain text together; the student read returns both documents; the import stores paragraphs. 503 tests, 502 pass, 1 skipped (new: 64 vector and unit tests in `RichDocument.test.ts`, 8 in `managerRichContent.test.ts`).
- **Client**: `RichTextEditor` (Tiptap, dynamic), `RichTextView` (own renderer), `libs/rich-document.ts`, the description and the announcement message use them; the read-only activity page shows the formatted description; mock validation mirrors the server and runs the same 59 vectors (`samples/rich-doc-cases.json`). 790 client tests pass in 101 files; eslint, `tsc`, `npm run build` clean; `no-raw-html.test.ts` finds no raw-HTML setter.
- **Packages (T109)**: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`, all pinned to `3.35.1`, licence MIT (checked with `npm view`). `npm audit`: 0 vulnerabilities in the runtime dependencies (`--omit=dev`); 11 findings, all in development tooling (vitest, tinypool, cross-spawn, minimatch, typescript-eslint), none in a Tiptap package and none introduced by this change.
- **Bundle gate (T109, T114)**, gzip of the first-load JS from `route-bundle-stats.json` (sum of the route's chunks): `/manager/activities/new` 206,092 B before, 209,277 B after (+3.2 KB, budget +250 KB); `/manager/activities/[activityId]` 209,086 B before, 212,245 B after (+3.2 KB, budget +60 KB). The editor is one separate on-demand chunk (about 419 KB raw) and is in no first-load chunk of either route; `RichTextView` needed no static renderer.
- **Real-mode run** (`t110.mjs`, Docker server and database): 16 of 16 checks pass: create with a document, plain text written by the server, both stored, a javascript link refused with its path and nothing stored, an image of no attachment refused, both forms refused, a plain description stored as two paragraphs, an older plain-text activity read as a document, an announcement with a document, a table refused, the notice carries text only, the student read returns both documents.
- **Test data left in the local database**: a few `T110 ...` activities in the Photography Club.
- **Not done in this phase**: images inside the text (the editor button and the file loader come with Phase 11), and no browser walk-through (T094, T132).

## Phase 11 results (attachments, 2026-12-03)

- **Contract (C-28 to C-30)**: four manager operations (list, upload, download, delete) and the student download; schemas `ActivityAttachment`, `ActivityAttachmentResponse`, `ActivityAttachmentListResponse`; `files` and `inlineImages` on the manager activity, `files` on the student activity; codes `ATTACHMENT_LIMIT`, `ATTACHMENT_IN_USE`, `FILE_TOO_LARGE`, `INVALID_STATE`, `UNSUPPORTED_FILE`. Still contract 1.6.0.
- **Database**: migration `007_activity_attachments.sql` (table and a partial index); applied twice to the Docker database, `activity_schema_test.sql` check 9 passes. For Supabase it is the seventh migration, after 006; the files themselves are not in the database, see the volume below.
- **Environment and Docker (T124)**: new variable `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (`server/.env.example`, `config.ts`; default `data/activity-attachments`); new named volume `activity_attachments` mounted at `/app/data/activity-attachments` in `src/docker-compose.yml`, the same pattern as the `avatars` volume. A deployment other than Compose (for example the shared server behind Supabase) must mount a persistent directory and set the variable, otherwise uploaded files are lost when the container is rebuilt. Applied locally with `docker compose up -d --no-deps server`; the file directory is mode 700 and each file mode 600.
- **Server**: `helper/fileSignature.ts`, `services/ActivityAttachmentStorage.ts` (AvatarFileStorage pattern), `repositories/ActivityAttachmentRepository.ts` (caps under a row lock, status and in-use rules, audit in one transaction), `services/ActivityAttachmentService.ts`, `controllers/ManagerAttachmentController.ts`, `middleware/AttachmentUpload.ts` (busboy, 10 MB), routes `ManagerAttachmentsRoute.ts` and the student download in `ActivityPublicRoute.ts`. Access matrix rows for the five operations. 523 server tests, 522 pass, 1 skipped (new: `FileSignature` 5, `managerAttachments` 10, `activityAttachmentsPublic` 5, matrix rows).
- **Client**: `AttachmentsPanel` (tab "Files"), image button, counter and loader in the editor and the views, `manager-attachment.service.ts`, mock handlers with the server's rules, `backend-path` for the student download path. Client tests: 811 tests in 103 files, all pass in a run on their own (details under Gates below).
- **Real-mode run** (`t128.mjs`, Docker server, database and volume): 28 of 28 checks pass: a Vietnamese file name kept, file mode 600 in a directory of mode 700 under a UUID name, a student gets 404 for a draft's file and 200 after publishing (file and inline image), the manager download headers, a renamed executable and a mismatched type refused, over 10 MB gives 413 and exactly 10 MB is accepted, a description may use its own inline image and not another activity's, an image used by the published description cannot be deleted, the student read lists the file only, no token gives 401, the file survives a restart of the container, the 11th file gives 409, a soft delete keeps the record and is never served again, a cancelled activity takes no new files, both audit rows.
- **Gates before the commit (2026-12-02/03, client suite run alone with the containers stopped; a `next dev` server of the developer was still running)**: first run 809 of 811 pass: the editor tests that had timed out under load (`RichTextEditor`, `AnnouncementsTab`, `ActivityDetailView`) all pass; two tests of `ConfigurationView` (administration, not changed here) failed. That file alone: 2 failed, then 14 of 14 pass twice. Second full run alone: 811 of 811 pass (103 files), but it took about 17 minutes against 2 minutes for the first. `eslint`, `tsc --noEmit`, `npm run build` clean; server 523 tests, 522 pass, 1 skipped.
- **Known flaky test (administration group)**: `ConfigurationView.test.tsx`, "edits a criterion's name and description ..." asserts that the dialog is closed right after the success message without waiting; when it fails, the next test of the file fails too (observed: the semester list reports an expired session; the cause of that second failure is not proven). Not edited here.
- **Bundle after Phase 11**, gzip first-load JS: `/manager/activities/new` 209,983 B (+3.9 KB on the T109 baseline), `/manager/activities/[activityId]` 215,561 B (+6.5 KB); the editor is in no first-load chunk.
- **Cut items**: none applied; the inline-image counter (T127) and the PDF export remain in scope.
- **Test data left in the local database**: a few `T128 ...` activities in the Photography Club with attachments (the files are in the Docker volume).
- **Not done in this phase**: no browser walk-through (T094, T132); the student pages that show the files belong to the landing and registration group (D-078).

## Test-only change to the administration group's file (2026-12-02)

`src/client/src/features/admin-config/components/ConfigurationView.test.tsx` (administration group, spec 006): in "edits a criterion's name and description, and reports a change made by someone else", the assertion that the dialog is closed right after the success message now waits for it (`await waitFor(...)`). The dialog closes in an effect after the message renders, so the immediate assertion raced; when it failed, the next test of the file failed too. No product code changed. After the change the file passed 3 runs of 3 (14 of 14) and one full run (811 of 811). Tell the administration group in the PR.

## Slow client test run: investigation (2026-12-02)

Observed: the same 103 files (811 tests) took 118 s in one run and 1028 s and 1076 s in two later runs, on the same code and machine (20 logical CPUs, 29.7 GB RAM, NVMe SSD, Windows 11, Balanced power plan, on mains).

| Run | Wall | tests | environment | setup | prepare |
|---|---|---|---|---|---|
| fast | 118 s | 193 s | 270 s | 395 s | 26 s |
| slow | 1076 s | 161 s | 11,215 s | 6,571 s | 816 s |

(the last four columns are Vitest totals summed over all workers)

- **The tests themselves are not slow**: the per-file test spans add up to 160 s in the slow run. Slowest files: `first-sign-in.integration` 11.6 s, `CreateAccountWizard` 8.4 s, `ChangePasswordForm` 7.6 s, `ConfigurationView` 6.8 s, `ActivityDetailView` 6.1 s, `LoginForm.alternatives` 5.8 s, `LoginForm` 5.2 s, `ProfilePage` 5.1 s, `ActivityList` 4.4 s, `OrganizationManagersView` 4.2 s, `AnnouncementsTab` 4.0 s; every other file is under 4 s.
- **The time is worker start-up**: no test started before 176 s, and files then began in waves of exactly 19 (the worker count), about 180 s apart; the jsdom environment and the setup file cost on average about 109 s and 64 s per file.
- **The machine was not busy**: 91 samples over the run gave 11 % average CPU (34 % at most), 11 to 12 GB free memory, an idle disk; all node processes together used about 1.3 CPU cores.
- **More workers do not help**: the same 35 files took 277 s with 4 workers, 284 s with 8 and 312 s with 19 (about 8 s per file in all three), so something serialises the start-up.
- **Plain Node is slow too, without Vitest**: `require('jsdom')` (698 modules) took 4.4 to 5.1 s of wall time for about 2 s of CPU, more than the whole environment step per file in the fast run.
- **Likely cause (not proven)**: file access on module loading is being delayed outside Node; the machine runs Avast (`aswEngSrv`, `AvastSvc`), whose on-access scanning of the many `node_modules` files fits all of the above. I did not turn it off, did not add exclusions and did not change any test configuration. A check the developer can do: run the suite once with an Avast exclusion for the repository folder and compare. A `next dev` server of the developer was running during the runs; it was idle in the samples.
- **Consequence**: a full client run can take 2 or 18 minutes on this machine; the pass or fail result was the same.

## Phase 12 results (import and export re-checks, 2026-12-02)

- **Server tests added**: import under the organization-tree scope (3 tests: faculty manager, club and office manager, membership ended between review and confirm) and export under the scope (2 tests: faculty with its clubs and nothing outside, office everything; for every area CSV and PDF rows and totals equal the screen, with the PDF text read back by `tests/helpers/pdfText.ts`). No product code changed.
- **Real-mode run** (`t129.mjs`, throwaway database and server on port 8091, seeded fresh with migrations 001 to 007): 17 of 17 checks pass: rows for the faculty and its club are valid and those for another faculty, its club and an office club are `ORGANIZATION_NOT_ALLOWED`; two drafts created with a two-paragraph description document (Vietnamese text), linked and audited; 100 valid rows reviewed in 0.07 s and created in 0.32 s of server time; for a faculty and an office manager every area's CSV and PDF equal the screen; the faculty export equals an SQL count (116 activities).
- **Export timing (T130, SC-005, SC-011)**: `manager-report-timing.ps1` against the same server: all nine calls within limits (reports 0.06 to 0.34 s, CSV under 0.07 s, PDF 0.28 to 0.35 s). In the wider run the large PDFs took 2.6 to 4.7 s (office registrations, 203 rows, 4.72 s of a 5 s limit).
- **Migrations on an empty database**: the fresh container applied 001 to 007, `activity_schema_test.sql` and `hub_schema_test.sql` pass on it, and a second `migrate.sh` applies nothing.
- **Gates**: server `npm test` 528 tests, 527 pass, 1 skipped; client `eslint`, `tsc --noEmit`, `npm run build` clean. Client suite alone: first run 809 of 811 (two first-render waits ran out: `RichTextEditor` first test, `ActivityDetailView` 'saves a change'; both files pass alone, 24 of 24); second run 810 of 811 (the same `RichTextEditor` test again); after loading the editor module once in `beforeAll` of that test file (test-only change, no timeout or config change) the third run passed 811 of 811 (103 files). All three were slow runs (12 to 17 minutes, see the investigation above). The `ActivityDetailView` wait is unchanged and can still run out on a slow run
- **Not done**: SC-010 stopwatch (T129, needs the user).

## Phase 13 results (release checks, 2026-12-02)

- **T131**: the access matrix has MC, MF and MO rows for the four attachment operations, rows for the three membership operations (administrator only; every kind of manager and a student refused, anonymous 401), the route scan includes `AdminOrganizationMembersRoute.ts`, and a new test requires all ten callers for each of the eight release-1 operations.
- **T133**: `quickstart.md` gained the flows of release 1 and section 8, the walk-through session; `samples/import-100-rows.csv` (100 valid and 3 invalid rows) added for the stopwatch and checked on a fresh scratch database: 103 rows, 100 valid, 3 invalid (unknown category, end before start, unknown organization), confirm creates 100.
- **T134**: this file's top section is the PR description; the requirement-to-test map is in `decisions.md` (D-090).
- **Repaired**: `samples/manager-report-timing.ps1` was deleted by the Phase 12 commit (`8a61c1b`): the file disappeared from disk after I ran it that day, and `git add` of the folder staged the removal. I did not delete it. It is restored unchanged from `55c1957` in the Phase 13 commit. The cause is not proven (an antivirus quarantine is likely; this machine runs Avast): check the Avast quarantine and history.
- **Gates (T135)**: server `npm test` 529 tests, 528 pass, 1 skipped; client `eslint`, `tsc --noEmit`, `npm run build` clean; client suite alone 811 of 811 pass (103 files, 828 s, a slow run); `git diff --check` clean
- **Not pushed.** No shared database was touched.

## Amendment of 2026-12-03: cross-scope edit history

Shipped on `feat/permission-model`; the notes of that branch are in `src/specs/008-permission-model/pr-notes.md`.

- **Deferred** (FR-059, D-101): the child organization is not notified when a parent scope changes its activity. For the next functional group; the audit marker already holds the organizations such a notice needs.
