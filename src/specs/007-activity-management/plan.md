# Implementation Plan: Activity Management (Activities, Announcements, Activity Reports)

**Branch**: not created yet (`feat/activity-management` planned; base is chosen when it is made, see `pr-notes.md`) | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: `src/specs/007-activity-management/spec.md` (UC-18, UC-19, UC-20), clarified 2026-12-01 (D-001 to D-006), scope amended by D-012 (import and export are in)

## Summary

Give the Activity Manager one working area: manage activities (UC-18), publish announcements (UC-19), and see on-screen statistics (UC-20). The contract (v1.4.0) has no operation for any of it, and the schema cannot hold several UC-18 fields, so the order is (constitution II and VII):

1. **Contract** (`docs/api/`): bump to 1.5.0 with the `/manager/*` operations and one student read, update `openapi-changes.md`, regenerate client types.
2. **Database** (`src/db/activity_schema.sql`): one additive, idempotent migration: activity fields, session fields, eligible enrollment years, the `activity.reports.view` permission, notification de-duplication.
3. **Server**: routes, controllers, services and repositories for manager activities, announcements, reports, lookups, activity import (UC-18 A11) and report export as CSV and PDF (UC-20 A6/A7); scope checks by `ActivityManage` and `OrganizationMember`; audit entries; notices queued after commit.
4. **Client**: new features `manager-activities` (list, form, detail, lifecycle, announcements, import through the existing `ImportWizard`) and `manager-reports` (three areas, export buttons), MSW handlers that mirror the server, navigation and forwarder allowlist.
5. **Verification**: access matrix (including the two fixture managers), contract tests on server and mock, SQL-count checks on the seed data, then a real-mode run against Docker.

Reuse (not rebuilt): the shared CSV/XLSX parsers and the `ImportWizard` screen (additive props only; the manager import has its own resource, routes, controller, service and repository, D-015), `RequireAdminAccess` (token, account, permission; used as is), `adminResponses`, ETag/If-Match helpers, `reportBands` and the admin reports layout/charts, `AdminAudit` repository, `GET /activity-categories` and `GET /semesters` (both already non-admin), shared UI, `useAsyncResource`.

## Technical Context

**Language/Version**: TypeScript. Server: ESM run directly by Node, no build step (tab indentation, `.ts` import suffixes). Client: Next.js 16, React 19.

**Primary Dependencies**: existing (Express 5, `pg`, `jsonwebtoken`, `busboy`, `csv-parse`, `read-excel-file`; client `zod`, `react-hook-form`, Tailwind v4, Vitest, MSW). Charts reuse whatever the admin reports screen already uses. **One new runtime dependency (D-012)**, for the PDF export:

| Item | Value |
|---|---|
| Package | `pdfkit` pinned to `0.21.0` (server `dependencies`, exact version like `busboy`) |
| Licence | MIT |
| Transitive packages | `fontkit` 3, `fflate`, `linebreak`, `png-js`, `@noble/hashes`, `@noble/ciphers`; all pure JavaScript, no native build, no install scripts, so it works in the `node:22` image and on the Windows dev hosts |
| `npm audit` | **0 vulnerabilities**, run on 2026-12-01 against the resolved lockfile of `pdfkit@0.21.0` in an empty project. To be repeated, and the result written to `pr-notes.md`, when the package is really installed in `src/server` |
| Font | Noto Sans Regular and Bold (TrueType), **SIL Open Font License 1.1**: embedding in generated documents and redistributing the files with the project are allowed; the licence text `OFL.txt` is stored beside them. Covers the full Vietnamese range. Stored under `src/server/assets/fonts/`, loaded by path, never fetched at run time. The licence file is copied from the font's official release when the files are added, and checked then |
| Why pdfkit | Embeds and subsets Unicode TrueType fonts (needed for Vietnamese), streams output, small and maintained |
| Rejected | `pdf-lib` 1.17.1 (MIT): no release since 2021 and needs a second package for custom fonts; headless browser (`puppeteer`): hundreds of MB and Chromium in the image; hand-written PDF: not maintainable |
| CSV | no dependency; a small helper writes the file |

Constitution rule "new runtime dependencies MUST be justified in the feature plan": the reason is UC-20 step 6 and FR-054 (PDF export) and NFR-COM-02 (reports exportable as PDF); nothing already in the repository can write a PDF.

**Storage**: PostgreSQL; one new additive migration `activity_schema.sql`; no new service.

**Testing**: Server `node:test` with in-memory fakes and `assertMatchesContract`; SQL checked by a manual script `src/db/activity_schema_test.sql` (style of `admin_schema_test.sql`; never run by Docker init). Client Vitest + Testing Library + MSW + axe.

**Target Platform**: Docker Compose (server :8080, Postgres :5432); client through the same-origin `/api/backend/[...path]` forwarder.

**Project Type**: Web application (client + server + database).

**Performance Goals**: report responses under 3 seconds on the seed data (SC-005); list endpoints paginated.

**Constraints**: the server image runs `npm i` only at build time and `node_modules` is a named volume, so after the new package is added each teammate must remove that volume once (`docker compose down`, `docker volume rm <project>_node_modules`, then `docker compose up --build`, never `down -v`); this goes in `pr-notes.md`. The forwarder must pass `content-disposition` and binary bodies. The server is the only authorization boundary; permissions and account state are read from the database on every request. Check order: method, token, account active, permission, content type (middleware), organization or activity scope (service), validation, state. Every new client path is added to `libs/backend-path.ts` (the forwarder refuses anything else) and the existing scan test covers the new services.

**Scale/Scope**: about 100 seeded activities, 1 manager today; design for tens of units. 23 new contract operations (22 manager, 1 student read; list below), 7 screen rows in the UI contract (activity list, activity form, lifecycle controls, capacity confirmation, announcements, import, reports with three area tabs).

## Constitution Check

*GATE: passes before Phase 0; re-checked after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Scoped Fullstack Ownership | Edits only in `src/client`, `src/server`, `src/db`, `docs/api`, spec files, and the font assets under `src/server/assets/`. Touches of another group's area, all minimal and listed for the PR: the one student read operation `GET /activities/{activityId}`, making `Activity.capacity` nullable, and the notification de-duplication index. `schema_constraints_test.sql` untouched. | PASS (listed) |
| II. OpenAPI-First | Contract tasks come first, then server, then client. Every screen and every operation cites a UC-ID. Gaps 01 to 09 all become contract tasks (list below); only announcement edit and manual deadline override stay out and have no operation. | PASS |
| III. Single Role | Role is a single value; operations are guarded by permission (`activity.manage`, `activity.reports.view`), derived from the database role. | PASS |
| IV. Server-Side Enforcement | Scope is checked in the service layer from `ActivityManage` and `OrganizationMember`, never from client claims; UI hides controls only; 401 and 403 states handled. | PASS |
| V. Screen States | Every screen has loading, empty, error (with retry where it helps) and tests for empty and error. | PASS |
| VI. Consistent UI | Shared `Dialog`, `ConfirmDialog`, `FormField`, `Select`, `DataTable`, state views, `zod` + `react-hook-form`. | PASS |
| VII. DB Discipline | One additive, idempotent migration with a pre-flight check, run order in `src/db/README.md`, added to `docker-init/00-myhcmus.sh`; seed files not rewritten. The migration also widens the `ImportSession.resource` check to accept `activities` (drop and re-add the constraint, idempotent). | PASS |
| VIII. Contract-Tested Backend | Server responses and MSW handlers validated against `openapi.yaml`; unit and integration tests for every change, including the CSV bytes, the PDF header and text, and the import review. Export responses are binary, so the contract tests check status, headers and the documented content types instead of a JSON schema. | PASS |
| Technology and Contract Constraints | New runtime dependency `pdfkit`: justified above (version, audit, licence, alternatives). | PASS |

**Re-run after D-012 (2026-12-01)**: all PASS. The import work touches the admin import and audit code, which is another group's area of this repository (the system-admin work); it is judged against the "additive only" rule in the overlap table below. After D-015 the manager import does not use the admin import types, repository or routes; the only edit to admin import code is a guard in `AdminImportController.ts`, so the gate passes.

**Post-design re-check**: unchanged, all PASS. The migration alters `Activity` (`capacity` becomes nullable), which touches the schema the registration group reads; this is a risk, not a violation, and is handled in research R5 and the PR notes.

### Overlap with admin code (additive check, after D-015)

| Existing code | What this feature changes | Additive? |
|---|---|---|
| `src/server/src/controllers/AdminImportController.ts` | **The only admin import file edited**: a guard in `get`, `confirm` and `cancel` (and in `create` for a `resource` of `activities`) that answers 403 `FORBIDDEN` for any session whose resource is `activities`; no other line changes | Yes (guard only) |
| `src/server/src/types/AdminImport.ts` (`ImportResource`, `IMPORT_RESOURCES`, `IMPORT_PERMISSION`) | **Not edited.** `activities` is not added | Yes (no edit) |
| `AdminImportService`, `AdminImportRepository`, admin validators | **Not edited.** The manager import has its own `ManagerImportService` and `ManagerImportRepository` (own SQL on the shared table, resource always `activities`, creator-scoped) | Yes (no edit) |
| `S/src/services/import/parsers.ts` and `S/src/middleware/ImportUpload.ts` | Imported as libraries, not edited (the upload still carries a `resource` field; the manager route requires it to equal `activities`) | Yes (no edit) |
| `ImportSession` table | The resource check is widened in `activity_schema.sql` (constraint dropped and re-added, idempotent) so manager sessions can be stored; no column or row change | Yes |
| `ImportResource` enum in `openapi.yaml` | **Not changed.** The manager family has its own request and response schemas | Yes (no edit) |
| `ImportWizard` (client) | Reused with new optional props (resource, endpoint base, template link, help text); defaults keep today's behavior | Yes, verified by its existing tests staying green |
| `C/src/features/admin-reports/components/ReportsView.tsx` and its chart and table parts (T065) | Shared parts may be extracted so the manager reports reuse them; no visual or behavior change; the existing admin report tests must stay green (checked in T065 and T075) | Yes if extracted without change; otherwise stop and record |
| `AdminAudit` repository and `AuditLog` | New `entity_type` and `action` values only | Yes |
| `RequireAdminAccess` | Reused as is (alias export only) | Yes |
| `reportBands` | Reused as is | Yes |
| `ActivityCategory`, `Semester`, `Faculty` reads | Existing `GET /activity-categories` and `GET /semesters` reused; new manager faculty read | Yes |
| `Activity.capacity` (registration group reads it) | Becomes nullable (unlimited) | Additive for the schema; a risk for readers, covered in R4 |
| Registration code path that creates registrations | Read only: T072 checks that it locks the activity row (`SELECT ... FOR UPDATE`) like our capacity change (D-019); if it does not, record it as an overlap issue for its owner, do not edit | No edit |

If any item turns out not to be additive during implementation, stop and record it in `decisions.md` before changing it.

## Contract tasks for the next step (not implemented)

Version 1.4.0 to 1.5.0 in `docs/api/openapi.yaml` and `openapi-changes.md`, then `npm run gen:api`. Operations to add (full detail in `contracts/manager-api.md`):

| # | Operation | UC | Gap |
|---|---|---|---|
| C-01..C-06 | `GET/POST /manager/activities`, `GET/PATCH /manager/activities/{id}`, `POST .../publish`, `POST .../transitions` | UC-18 | 01 |
| C-07..C-09 | announcements list, create, notification retry | UC-19 | 03 |
| C-10..C-12 | `GET /manager/reports/activities`, `/registrations`, `/training-scores` | UC-20 | 04 |
| C-13..C-15 | `GET /manager/reports/{area}/export?format=csv\|pdf` for each of the three areas, one path per area with a `format` query parameter (documents `text/csv; charset=utf-8` and `application/pdf`, `Content-Disposition`, `Cache-Control: no-store`, errors as JSON) | UC-20 A6/A7 | 05, 08 |
| C-16..C-17 | `GET /manager/organizations`, `GET /manager/faculties` | UC-18, UC-20 | 06 |
| C-18 | `GET /activities/{activityId}` (student read) | UC-18, UC-19 | 07 |
| C-19..C-23 | `POST /manager/imports` (upload and validate), `GET /manager/imports/{importId}`, `POST /manager/imports/{importId}/confirm`, `DELETE /manager/imports/{importId}` (cancel), `GET /manager/imports/templates/activities?format=csv` (column template) | UC-18 A11 | 02, 09 |
| C-24 | New schemas `ManagerImportSession`, `ManagerImportRow`; the `ImportResource` enum is **not** changed; the admin import descriptions state that manager import sessions are refused with 403 | UC-18 A11 | 02 |

Total: 23 operations (6 activity, 3 announcement, 3 report, 3 export, 2 lookup, 1 student read, 5 import including the template), plus the schema change C-24.

## Project Structure

### Documentation (this feature)

```text
src/specs/007-activity-management/
├── spec.md   decisions.md   pr-notes.md   plan.md
├── research.md        # Phase 0
├── data-model.md      # Phase 1
├── quickstart.md      # Phase 1
├── contracts/
│   └── manager-api.md # Phase 1: operations, rules, errors, UI contract
├── samples/rule-cases.json, import-vectors.csv   # shared by server and client tests (D-021)
├── checklists/requirements.md
└── tasks.md           # /speckit-tasks (not created here)
```

### Source Code (repository root)

```text
docs/api/openapi.yaml, openapi-changes.md          # 1.4.0 -> 1.5.0

src/db/
├── activity_schema.sql                            # new, idempotent
├── activity_schema_test.sql                       # new, manual
├── README.md                                      # run order, permission, columns
└── docker-init/00-myhcmus.sh                      # one more line

src/server/assets/fonts/NotoSans-Regular.ttf, NotoSans-Bold.ttf, OFL.txt   # new
src/server/package.json                            # pdfkit 0.21.0

src/server/src/
├── routes/ManagerActivitiesRoute.ts, ManagerAnnouncementsRoute.ts,
│          ManagerReportsRoute.ts, ManagerExportRoute.ts, ManagerImportsRoute.ts,
│          ManagerLookupsRoute.ts, ActivityPublicRoute.ts
├── controllers/ManagerActivityController.ts, ManagerAnnouncementController.ts,
│               ManagerReportController.ts, ManagerExportController.ts, ManagerImportController.ts,
│               ManagerLookupController.ts, ActivityPublicController.ts
├── services/ManagerActivityService.ts, ManagerAnnouncementService.ts,
│            ManagerReportService.ts, ManagerExportService.ts, ManagerImportService.ts,
│            ManagerLookupService.ts, ActivityPublicService.ts
├── services/import/validators/activities.ts          # row rules, calls the same rule helpers as ManagerActivityService
├── services/export/csvWriter.ts, pdfReport.ts         # CSV bytes (BOM, escaping, formula guard); PDF renderer helper (pdfkit + embedded font)
├── repositories/ManagerActivityRepository.ts, ManagerAnnouncementRepository.ts,
│                ManagerReportRepository.ts, ManagerLookupRepository.ts, ActivityPublicRepository.ts
│                ManagerImportRepository.ts (own SQL on the shared ImportSession table)
├── helper/activityRules.ts      # validation, publish readiness, transitions, deadline (BR-REG-19)
├── types/ManagerActivity.ts, ManagerReport.ts
└── app.ts                       # options managerActivityStore, ... ; mounts

src/server/tests/
├── unit/ActivityRules.test.ts, ManagerActivityService.test.ts, ManagerReports.test.ts,
│        ActivityImportValidators.test.ts, CsvWriter.test.ts, PdfReport.test.ts
├── integration/managerActivities.test.ts, managerAnnouncements.test.ts,
│               managerReports.test.ts, managerExport.test.ts, managerImports.test.ts,
│               managerAccessMatrix.test.ts, activityPublic.test.ts
└── helpers/managerActivityFake.ts, managerWorld.ts   # fixture managers M1, M2, M3

src/client/src/
├── features/manager-activities/{components,hooks,services,mappers,types}   # includes the import page using ImportWizard
├── features/manager-reports/{components,hooks,services,types}              # areas, ExportButtons, download helper
├── app/(protected)/manager/activities/page.tsx, new/page.tsx, [activityId]/page.tsx
├── app/(protected)/manager/activities/import/page.tsx
├── app/(protected)/manager/reports/page.tsx   # area tabs: activities, registrations, training-scores
├── app/api/backend/[...path]/route.ts          # add content-disposition to the forwarded response headers
├── mocks/db/manager-activities.ts, mocks/handlers/manager-activities.ts, manager-reports.ts,
│   manager-imports.ts, manager-export.ts      # mock PDF is a fixed small document (limitation, see pr-notes.md)
├── libs/navigation.ts, route-access.ts, backend-path.ts (+ test)
└── types/openapi.gen.ts                         # regenerated
```

**Structure Decision**: web application, following the layout the admin features already use (route, controller, service, repository per area on the server; one feature folder per area on the client). Manager and public routes are separate routers so each can have its own access chain.

## Complexity Tracking

No constitution violations. Judgment calls are recorded in `decisions.md` instead of being hidden here: D-007 student read, D-008 notice transactions, D-009 capacity reduction without a waiting list, D-012 scope change, D-013 import row shape, D-014 manager import and export routes (amended by D-015), D-015 to D-027 analysis remediation.
