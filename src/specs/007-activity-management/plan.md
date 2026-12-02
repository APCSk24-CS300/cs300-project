# Implementation Plan: Activity Management (Activities, Announcements, Activity Reports)

**Branch**: not created yet (`feat/activity-management` planned; base is chosen when it is made, see `pr-notes.md`) | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: `src/specs/007-activity-management/spec.md` (UC-18, UC-19, UC-20), clarified 2026-12-01 (D-001 to D-006), scope amended by D-012 (import and export are in)

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-02 | Added rich content (Tiptap JSON), attachments and scope hierarchy after manager feedback. | D-046 to D-061 | plan.md (Change Log; Summary; Technical Context: Tiptap packages, attachment storage, bundle check; Constitution Check re-run 2026-12-02; overlap table rows for admin organizations, `ManagerLookups`, `AvatarFileStorage` pattern, Docker volume; contract tasks C-25 to C-33) | Contract goes to 1.6.0. New plan items: migration additions (D-051, D-053, D-054), rich-content validator (D-046), attachment storage and routes (D-050 to D-052), scope resolver (D-055), admin membership operations and screen (D-058), bundle-size gate (D-049). tasks.md not changed. | 1f1f94d |
| 2026-12-02 | Open points closed, rework phase and release-1 task list. | D-062 to D-070 | plan.md (Change Log; amendment section: `actorScope` audit marker, 20 inline images, bundle budget confirmed, contract correction planned as T090) | Tasks T078 to T135 added (58): Phase 8 rework T078 to T094 (never cut), Phase 9 scope on screen and admin memberships T095 to T102, Phase 10 rich content T103 to T114, Phase 11 attachments T115 to T128, Phase 12 import and export under the new rules T129 to T130, Phase 13 polish T131 to T135. T001 to T077 unchanged; T070 still open and repeated by T094 and T132. The faculty_unit contract fix is task T090 (needs code, so not done in this docs commit). | 0b1ad73 |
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
| 2026-12-02 | Refined rich-text editor and previews: no new package; new components `ToolMenu`, `RenderBoundary`, `RichTextSource`, `DescriptionField`, `ActivityDetailLayout`; manager form first-load JS +2.3 to +2.8 KB gzip, lazy editor chunk +2.1 KB | D-091 to D-095 | plan.md (Change Log) | Phase 14 in tasks.md | 95518eb |
| 2026-12-02 | Text alignment in the editor: server allowlist and one client module; no new package; manager form routes +189 bytes gzip, lazy editor chunk +758 | D-096 | plan.md (Change Log) | T147 to T150 | 78c68f2 |
| 2026-12-02 | Inline images keep their shape and can be aligned: no new package; lazy editor chunk +3804 bytes gzip (React node view) | D-097 | plan.md (Change Log) | T151 to T153 | 1ee6c74 |
| 2026-12-03 | Cross-scope edit history (ships on `feat/permission-model`): the marker is derived on the server from the memberships and the organization tree at write time and stored inside `AuditLog.after_values`; one new read operation (contract 1.7.0); no migration, no new package. | D-099 to D-104 | plan.md (Change Log; Amendment of 2026-12-03) | Phase 15 | commit "feat(manager): show cross-scope activity edit history" |

## Summary

Give the Activity Manager one working area: manage activities (UC-18), publish announcements (UC-19), and see on-screen statistics (UC-20). The contract (v1.4.0) has no operation for any of it, and the schema cannot hold several UC-18 fields, so the order is (constitution II and VII):

1. **Contract** (`docs/api/`): bump to 1.5.0 with the `/manager/*` operations and one student read, update `openapi-changes.md`, regenerate client types.
2. **Database** (`src/db/activity_schema.sql`): one additive, idempotent migration: activity fields, session fields, eligible enrollment years, the `activity.reports.view` permission, notification de-duplication.
3. **Server**: routes, controllers, services and repositories for manager activities, announcements, reports, lookups, activity import (UC-18 A11) and report export as CSV and PDF (UC-20 A6/A7); scope checks by `ActivityManage` and `OrganizationMember` (superseded, see Amendment 2026-12-02); audit entries; notices queued after commit.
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
| IV. Server-Side Enforcement | (superseded, see Amendment 2026-12-02) Scope is checked in the service layer from `ActivityManage` and `OrganizationMember`, never from client claims; UI hides controls only; 401 and 403 states handled. | PASS |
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
| `ImportWizard` (client) | **Not edited** (D-040): the manager has its own import screen built from the same shared UI parts | Yes (no edit) |
| `C/src/features/admin-reports/components/ReportsView.tsx` and its chart and table parts (T065) | Shared parts may be extracted so the manager reports reuse them; no visual or behavior change; the existing admin report tests must stay green (checked in T065 and T075) | Yes if extracted without change; otherwise stop and record |
| `AdminAudit` repository and `AuditLog` | New `entity_type` and `action` values only | Yes |
| `RequireAdminAccess` | Reused as is (alias export only) | Yes |
| `reportBands` | Reused as is | Yes |
| `ActivityCategory`, `Semester`, `Faculty` reads | Existing `GET /activity-categories` and `GET /semesters` reused; new manager faculty read | Yes |
| `Activity.capacity` (registration group reads it) | Becomes nullable (unlimited) | Additive for the schema; a risk for readers, covered in R4 |
| Registration code path that creates registrations | Read only: T072 checks that it locks the activity row (`SELECT ... FOR UPDATE`) like our capacity change (D-019); if it does not, record it as an overlap issue for its owner, do not edit | No edit |
| `S/src/services/AvatarFileStorage.ts` (Profile group) | **Not edited**; its pattern is copied into a new `ActivityAttachmentStorage` (D-050) | Yes (no edit) |
| `Organization`, `OrganizationMember` tables (shared) | New nullable columns `parent_organization_id`, `scope_level`; back-fill and parent links in the migration (D-053, D-054) | Additive; readers that ignore the columns are unaffected |
| Admin organization contract and code (006, UC-29): `GET /admin/organizations`, `.../members`, `.../members/{membershipId}` | The three membership operations are implemented by this feature with a `scopeLevel`; `Organization` gains a read-only `parentOrganizationId`; one new admin screen "Organization managers" (D-058) that also shows each organization's parent, read only (D-083). The `type` enum value `faculty_unit` (a deliberate mapping of the database value `faculty`) is changed to `faculty` by task T090 with the matching code and tests (D-067) | Additive; **admin group review needed** |
| `S/src/routes/ManagerLookupsRoute.ts`, `GET /manager/organizations` (this feature) | Response gains the scope fields and summary (D-059) | Additive |
| Student activity pages (landing and registration group) | Not edited. This feature delivers the student read (`descriptionDoc`, `files`, announcement `bodyDoc`), the download and the exported `RichTextView`; rendering them on student pages is that group's work (D-078) | Yes (no edit) |
| `ai_activity_public_v` (AI group) | Not edited; keeps reading the plain-text `Activity.description`, which the server keeps filled (D-046) | Yes (no edit) |
| `src/docker-compose.yml` | New named volume `activity_attachments` and env var (D-050) | Additive |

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
| C-25 | Version 1.5.0 to 1.6.0, `openapi-changes.md` entry (the request-field change to 1.5.0 is noted; 1.5.0 was never pushed) | all | 08-10 |
| C-26 | `RichDocument` schema; `descriptionDoc` on manager activity create, update and read and on the student read; `description` becomes the server-filled plain-text copy | UC-18 | 08 |
| C-27 | `bodyDoc` on announcement create and in announcement reads | UC-19 | 08 |
| C-28 | `GET` and `POST /manager/activities/{activityId}/attachments` (multipart `file` and `inline`) | UC-18 | 09 |
| C-29 | `GET` and `DELETE /manager/activities/{activityId}/attachments/{attachmentId}` | UC-18 | 09 |
| C-30 | `GET /activities/{activityId}/attachments/{attachmentId}` (student download) and the `attachments` list in the student read | UC-18 | 09 |
| C-31 | `ManagerOrganization` gains `scopeLevel`, `parentOrganizationId`, `via`; list response gains `summary` | UC-18, UC-20 | 10 |
| C-32 | `Organization.parentOrganizationId` (read only), `OrganizationMembership.scopeLevel`, `scopeLevel` required in the assign request | UC-29 | 10 |
| C-33 | Admin membership operations described as implemented, with their status codes (400 scope mismatch, 404, 409 duplicate active membership) | UC-29 | 10 |

Total: 23 operations (6 activity, 3 announcement, 3 report, 3 export, 2 lookup, 1 student read, 5 import including the template), plus the schema change C-24.

## Amendment 2026-12-02: rich content, attachments, scope hierarchy (D-046 to D-061)

Spec changes: FR-002, FR-003 rewritten; FR-007 to FR-009 and FR-021 to FR-027 added; SC-012 to SC-014 added (see the spec Change Log). This section is the plan for them; tasks are generated later by `/speckit-tasks` (tasks.md is not changed by this step).

### What changes per layer

1. **Contract** 1.5.0 to 1.6.0 (C-25 to C-33 below): rich-document fields, five attachment operations, scope fields, and the three existing admin membership operations implemented with a scope level.
2. **Database** (added to `activity_schema.sql`, still additive and idempotent): `Activity.description_doc` and `ActivityAnnouncement.body_doc` JSONB; table `ActivityAttachment` (D-051); `Organization.parent_organization_id` with a no-self-reference CHECK; `OrganizationMember.scope_level` with a CHECK, back-filled from the organization type for active manager memberships; parents of the seeded organizations set by `UPDATE ... WHERE parent_organization_id IS NULL` (re-runnable). `activity_schema_test.sql` gains checks for each.
3. **Server**: a `richDocument` validator (own code, allowlist of D-046 and D-047, 100 KB and depth 10, error paths like `descriptionDoc.content[2].marks[0].attrs.href`) plus a plain-text extractor; `ActivityAttachmentStorage` copied from the `AvatarFileStorage` pattern (UUID names, 0700 directory, 0600 files, env `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY`); a signature sniffer for PDF (`%PDF-`), PNG, JPEG and WEBP (`RIFF....WEBP`); upload through the existing `busboy` with a 10 MB part limit; attachment routes, controller, service and repository; a `ManagerScope` resolver (recursive CTE over `Organization.parent_organization_id` from active memberships with a scope level) used by every manager service in place of the D-005 checks; the office exception of D-057 recorded in audit `details.actorScope = "office-override"` (D-062); caps of 10 downloadable files and 20 inline images (D-063); admin membership routes, controller, service and repository (D-058).
4. **Client**: shared `RichTextEditor` (dynamic import, Tiptap, toolbar limited to the allowlist, image button uploads an inline attachment) and `RichTextView` (read-only, links forced to `rel="noopener noreferrer"` and `target="_blank"`); attachment panel on the activity detail page (upload, list, delete with confirmation, all screen states); the scope line on the activity list and the owning-organization select on create; the admin "Organization managers" screen; MSW handlers and mock state for each new operation; a test that scans `src/` for `dangerouslySetInnerHTML`. Files and images are fetched through `api-client` with the bearer token, turned into blob URLs and revoked on unmount (D-074); no `<img src>` or link points at a protected path directly.
5. **Docker**: named volume `activity_attachments` at `/app/data/activity-attachments` and the env var in `server/.env.example` and `docker-compose.yml`.

### New client dependencies (D-049)

| Package | Version | Licence | Why |
|---|---|---|---|
| `@tiptap/react` | 3.35.1 | MIT | React bindings for the editor and the read-only view; peer React 17 to 19 (client has 19.3.0) |
| `@tiptap/pm` | 3.35.1 | MIT | The ProseMirror packages Tiptap needs, in the versions it was tested with |
| `@tiptap/starter-kit` | 3.35.1 | MIT | Paragraph, heading, bold, italic, lists and history in one package; configured down to the allowlist |
| `@tiptap/extension-link` | 3.35.1 | MIT | Link mark with protocol control (https only) |
| `@tiptap/extension-image` | 3.35.1 | MIT | Image node; the `src` is built from the attachment id, never typed by the user |
| `@tiptap/static-renderer` (fallback only) | 3.35.1 | MIT | Only if the bundle gate fails: renders the stored JSON to React without loading the editor |

Versions and licences were read with `npm view` on 2026-12-02; `npm audit` on the resolved lockfile is run when they are installed and the result goes to pr-notes.md. Rejected: storing HTML and sanitizing it (the request rules out HTML, and a sanitizer becomes the security boundary); Markdown (ruled out by the request); a server-side Tiptap dependency (the allowlist check is small and must not depend on the editor's parser being lenient).

StarterKit runs with `link`, `underline`, `codeBlock`, `blockquote` and `strike` disabled; `@tiptap/extension-link` is registered once (D-076).

**People needed (P1)**: T094 (walk-through after the rework) and T132 (final walk-through) need the user at the screen with a stopwatch; book both before Friday 2026-12-04 23:59. They are push gates (D-020).

**Contract order (C1)**: T083a updates the operation descriptions and sets 1.6.0 before the code of T084; T090 adds its correction to the same 1.6.0 entry (D-071).

**Bundle gate**: record the first-load JS that `next build` reports for `/manager/activities/[activityId]`, `/manager/activities/new` and the student activity page before and after. The editor must not appear in the first-load JS of any read-only page. Budget (confirmed by the product owner, D-068): at most +60 KB gzip for read-only pages and at most +250 KB gzip for the manager form routes. If the read-only pages go over, switch `RichTextView` to `@tiptap/static-renderer`.

### Constitution Check, re-run 2026-12-02

| Principle | Check | Result |
|---|---|---|
| I. Scoped Fullstack Ownership | New edits stay in `src/client`, `src/server`, `src/db`, `docs/api`, compose and `.env.example`. The admin membership operations and the "Organization managers" screen are the admin group's area (006, UC-29); the task requires them, the change is limited to what D-058 lists, and it is in the overlap table and pr-notes.md | PASS (overlap declared) |
| II. OpenAPI-First | C-25 to C-33 come before server and client work; every new operation cites UC-18, UC-19, UC-20 or UC-29 | PASS |
| III. Single Role | No new role. The scope level is a property of a membership, not a role; an account still has exactly one role, and permission codes are unchanged | PASS |
| IV. Server-Side Enforcement | Scope derived from the database on every request; rich documents validated on the server; attachment type decided from content on the server; the client editor and the scope line are display only | PASS |
| V. Screen States | Attachment panel, editor errors, scope line and the admin screen each get loading, empty, error, 401 and 403 states and tests | PASS |
| VI. Consistent UI | The editor and the viewer are shared components built on theme tokens and the existing `FormField`, `Dialog` and `ConfirmDialog` | PASS |
| VII. DB Discipline | Additive columns and one new table in the existing migration, idempotent; the back-fill and the parent links are re-runnable data updates inside the migration; seed files are not rewritten | PASS |
| VIII. Contract-Tested Backend | New responses checked with `assertMatchesContract`; binary downloads checked for headers and status; MSW handlers checked against the contract | PASS |
| Technology and Contract Constraints | Five new client packages, justified above with version and licence; no new server package (busboy already present); one new env var and one Docker volume, both in pr-notes.md | PASS |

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

## Amendment of 2026-12-03: cross-scope edit history (FR-056 to FR-059)

Ships on `feat/permission-model`, branched from `dev` at `ff1ca75`.

- **Server**: a pure helper decides the marker from the actor's active scoped memberships and the chain of organizations above the owning one (`helper/parentScope.ts`). The repositories read it inside the transaction that writes (`repositories/ChangeOriginQuery.ts`) and put it into the audit row, so the import and every other writer are covered. The history is read from `AuditLog` (`Activity` rows of the activity and `ActivityAnnouncement` rows that name it); refused attempts are left out.
- **Client**: a History tab on the activity page, through the existing manager services and `useAsyncResource`; the mock handlers record the same rows.
- **Database**: nothing new. Rows written before this change carry no organization and are shown as "Organization not recorded"; the older value `office-override` reads as `office`.
- **Constitution**: contract first (I, II); one API client and services returning domain types (C-I, C-II); mock and real switched by configuration only.
- **Overlap**: the administration audit log shows the same rows and now shows the extra marker keys inside the after values.
