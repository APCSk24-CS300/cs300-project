# Decision log: System Administration (006)

Every judgment call and deviation from the spec, plan, tasks or contract, appended as the work goes. Each entry: what was decided, why, alternatives, files. Items the PR reviewers must know are also in `pr-notes.md`.

## D-001 The class named `InMemoryAuthRepository` already writes to PostgreSQL (corrects analysis finding I1)

- **Decided**: password change keeps working through the existing queries; a new `PasswordCredentialRepository` does the same two queries and also clears `must_change_password` and bumps `version`. `SessionRepository` and `SessionService` read the flag from the database.
- **Why**: reading the code showed the older store already persisted passwords; only the flag was missing.
- **Alternatives**: edit the legacy `AuthRepository.ts` (rejected: teammates' file).
- **Files**: `src/server/src/repositories/PasswordCredentialRepository.ts`, `app.ts`, `SessionRepository.ts`, `SessionService.ts`, spec, plan, tasks T037a/T037b/T038.

## D-002 Test doubles for admin stores live in `tests/helpers/adminWorld.ts` and `adminFakes.ts`

- **Decided**: no edits to the shared `tests/helpers/fakes.ts`; `AdminAccessStore extends IdentityStore` instead of extending `IdentityStore` itself.
- **Why**: do not touch teammates' interfaces and fakes (constitution I).
- **Files**: `src/server/src/repositories/AdminAccessRepository.ts`, `tests/helpers/adminFakes.ts`, `adminWorld.ts`, `adminConfigFake.ts`.

## D-003 `If-Match` support in the client needed no change to `api-client.ts`

- **Decided**: T023 closed without code; `api.*` already accepts `headers`, and error codes were added to `ApiErrorCode`.
- **Files**: `src/client/src/libs/api-client.ts`, `error-messages.ts`.

## D-004 Existing routes in the navigation are used instead of the planned paths

- **Decided**: audit page at `/admin/audit-logs`, configuration at `/admin/configuration`, reports at `/admin/reports` (the navigation already had these as "coming soon"). Planned `/admin/audit` and `/admin/config` are not used.
- **Why**: reuse the existing navigation items (constitution VI).
- **Files**: `src/client/src/libs/navigation.ts` and its test, the pages, `contracts/ui-contract.md` (route column corrected).

## D-005 US1 and US2 share one commit

- **Decided**: both stories are in `feat(admin): add user management and import (US1, US2)`.
- **Why**: they share `app.ts`, the user service, repository, controller and routes, the mock types and handler registration, so they cannot be separated by path.

## D-006 Configuration state of the server fakes is separate from the user world

- **Decided**: `FakeAdminConfigStore` owns its own categories, criteria and versions, and borrows `record`, `now` and `maybeFail` from `FakeAdminWorld`.
- **Why**: avoids patching the shared world file mid-feature; the rules are what the tests check.
- **Files**: `src/server/tests/helpers/adminConfigFake.ts`.

## D-007 Descriptions are always strings in configuration responses

- **Decided**: `ActivityCategory.description` and `ScoreCriterion.description` are returned as `""` when there is none (the contract types them as `string`, not nullable). The contract check in the server tests found this.
- **Alternatives**: make the fields nullable in the contract (rejected: breaks the existing generated types for the Profile interests panel, which also reads categories).
- **Files**: `AdminConfigRepository.ts`, `tests/helpers/adminConfigFake.ts`, `src/types/AdminConfig.ts`, `docs/api/openapi-changes.md` item 10.

## D-008 Contract additions found by the contract tests (US3)

- **Decided**: document `409` on `POST .../policy-versions` (`DUPLICATE_VALUE`, `POLICY_VERSION_IMMUTABLE`) and `400` on the two list operations (`includeInactive`). Version stays 1.3.0 because the feature is unreleased.
- **Files**: `docs/api/openapi.yaml`, `docs/api/openapi-changes.md` items 10 and 11, regenerated `openapi.gen.ts`.

## D-009 A configuration import only creates DRAFT policy versions

- **Decided**: a `score-criteria` row creates the criterion when its code is new and adds a draft version when the policy columns are present. Activation is always the separate, previewed step on the screen.
- **Why**: UC-30 requires the impact to be reviewed and history never rewritten; activating inside an import would skip the preview.
- **Alternatives**: activate on confirm (rejected). Update an existing criterion's name from an import (rejected: names are edited on the screen).
- **Files**: `AdminImportService.ts`, `validators/configValidators.ts`, `AdminConfigRepository.ts` (`applyCriterionRowIn`), the mock import handler.

## D-010 Impact of a configuration import

- **Decided**: `impact.affectedSemesters` are the semesters of the valid rows' rule versions and `impact.affectedRecords` counts the activities of touched categories (categories) or the awards recorded under touched criteria (criteria). No new endpoint.
- **Files**: `AdminImportService.ts` (`impactOf`), mock import handler, `ImportWizard.tsx`.

## D-011 Reasons are optional on configuration changes

- **Decided**: the screen sends no reason for category and criterion changes (the contract does not require one); the audit reason defaults to the action name. Account, role and permission changes still require a reason.
- **Files**: `AdminConfigService.ts`, `CategoriesSection.tsx`, `CriteriaSection.tsx`.

## D-012 The semester is typed, not picked (superseded by D-021)

- **Decided**: the rule-version form takes the semester id as text with the known semesters as suggestions, because no semester-list endpoint exists on the server in this feature. The server rejects an unknown semester (`UNKNOWN_SEMESTER`).
- **Alternatives**: add `GET /semesters` (the contract has it, but the server has no implementation and it is outside UC-30 scope).
- **Files**: `CriteriaSection.tsx`, `AdminConfigRepository.ts`.

## D-013 Reports client is smaller than the task list describes

- **Decided**: one `ReportsView.tsx` (area buttons, filters, metrics, bar plus table, zero-data and error states) instead of separate `MetricsPanel`, `ReportChart`, `ReportTable`, `BreakdownPanel` files; no mock service/factory (the one service goes through the same client in both modes, MSW answers in mock mode); no mapper file (the service maps the one nullable DTO).
- **Why**: the figures are read-only and the pieces are 20 lines each; splitting adds files without adding reuse. Behaviour required by T078 is covered by tests.
- **Files**: `features/admin-reports/*`.

## D-014 Breakdowns are shown inline, not opened from a row

- **Decided**: by status, category and organization are three tables under the metrics, not a panel opened from a row.
- **Why**: UC-31 only asks that a breakdown is available; an extra interaction would hide figures an administrator wants at a glance.

## D-015 The mock report dataset is fixed

- **Decided**: mock reports read a small static dataset (same shape as the server fake), not the mock activity or registration state, because the mock database has no activities or registrations to aggregate.
- **Alternatives**: seed activities into the mock database (rejected: touches teammates' mock state).
- **Files**: `mocks/handlers/admin-reports.ts`.

## D-016 Academic year filter exists on the server only (organization input superseded by D-021)

- **Decided**: the server and contract accept `academicYear` (August to July); the screen offers semester, dates and organization. The organization is typed as an id because no organization list endpoint exists for administrators.
- **Files**: `AdminReportService.ts`, `ReportsView.tsx`.

## D-017 Server test file names

- **Decided**: report unit tests are in `tests/unit/AdminReports.test.ts` (bands, weeks, filters, read-only SQL) instead of `AdminReportService.test.ts`; the fake store implements the same definitions as the SQL.

## D-018 Import permission is checked after the upload is read

- **Decided**: `POST /admin/imports` requires a signed-in active account at the route; the permission depends on the import's resource (`users.manage` or `criteria.manage`) and is checked in the controller once the `resource` field is read. A refused caller gets 403 for a readable upload, 400 for an unreadable one and 404 for an unknown session id. Never a success, never a stored session.
- **Why**: one endpoint serves two permissions. The access matrix test (`adminAccessMatrix.test.ts`) encodes this exception explicitly.
- **Alternatives**: separate endpoints per resource (rejected: changes the contract).

## D-019 T079 needed no change

- **Decided**: the wizard's mapper already sends `temporaryPassword` as `initialPassword` and `ROLE_POLICY_VIOLATION`, `DUPLICATE_VALUE` and `ACCOUNT_DISABLED` are mapped in `error-messages.ts`; the mock and the server accept the same body (covered by US1 tests). T079 is ticked as already satisfied.

## D-020 Real-mode tasks are blocked

- **Decided**: T080 to T082 and the real-database parts of T087 are marked BLOCKED in tasks.md: the Docker daemon and `psql` are not available in this session. The timing script is written but unrun.

## D-021 Semester and organization selects with read-only lookup endpoints

- **Decided**: add `GET /api/v1/admin/semesters` (new; `semesterId`, `code`, `name`, `startDate`, `endDate`, `isCurrent`; permission `criteria.manage` or `reports.view`) and implement the read-only `GET /api/v1/admin/organizations` that the contract already listed (permission `users.manage` or `reports.view`, `page`/`limit`, `search`, `type`, `isActive`). Contract first (1.4.0), then server, then client. The reports filters and the rule-version form use selects; a load failure shows an error with retry and there is no typed fallback. This replaces D-012 and the typed organization input of D-016; no API gap is recorded for them.
- **Why**: typed ids are error-prone and the person cannot know them; constitution II asks for the endpoint rather than a workaround.
- **Details worth knowing**:
  - the database type `faculty` is returned as the contract value `faculty_unit`;
  - the semester `name` is derived from `quarter_academic_year` (`12026` is "Semester 1, 2026-2027") and `isCurrent` compares today in Vietnam time with the semester dates;
  - the organization select reads every page (100 per page, at most 20 pages) and marks inactive organizations;
  - "either permission" is `anyPermission` in `RequireAdminAccess`, evaluated against the database on every request;
  - the existing `GET /semesters` (any signed-in user) is untouched and still has no server implementation.
- **Not changed**: the user list filters (`UserFilters`) have no semester or organization input and `listUsers` has no such parameter, so there was nothing to replace; adding one would invent a contract field. Organization write and membership operations stay out of scope.
- **Mock**: "services (real, mock, factory)" follows the admin pattern of this feature (one HTTP service, answered by MSW handlers in mock mode), not a separate `mock.*.service.ts`.
- **Files**: `docs/api/openapi.yaml`, `AdminLookup*` on the server, `features/admin-lookups/*`, `mocks/handlers/admin-lookups.ts`, `mocks/db/lookups.ts`, `libs/backend-path.ts`.

## D-022 Edit opens in a pop-up; criteria can be edited

- **Decided**: found in the first real-mode click-through: the category Edit button worked, but its form rendered below the "Add a category" form, out of sight, so it looked dead. Editing a category or a criterion now opens a modal dialog over the page (the shared `Dialog`), with the name focused, Save and Cancel, Escape to close, and the "Changed by someone else" or error message inside the dialog. Criteria had no Edit action at all (FR-016 asks for edit); each criterion card now has Edit for name and description (`PATCH /admin/score-criteria/{id}` with `If-Match`), keeping its rule versions untouched. After a conflict, "Load the latest values" closes the dialog and reloads the list.
- **Why mock-mode tests missed it**: they found the form by role and never checked whether the person could see it; the new tests open the dialog, check focus, Cancel and cancel-event close, and the conflict path.
- **Files**: `CategoriesSection.tsx`, `CriteriaSection.tsx`, `admin-config.service.ts`.

## D-023 One University Links tab; service-link management lives on the same page

- **Decided**: the administrator navigation had two items for the same hub: "Service Links" (`/admin/services`) and "University Services" (`/services`). There is now one item, **University Links** (`/services`), for every role. An administrator sees a "Manage links" button on that page that swaps the link grid for the service-link management table (add, edit, deactivate, reactivate) and "Back to links" returns. Students and managers see no such control. `/admin/services` is kept as a redirect to `/services?manage=1`, so bookmarks and the proxy rule for `/admin/*` still work.
- **Why**: two tabs for one purpose confused people; administrators should edit links where they see them.
- **Not changed**: the API and its checks (`hub.services.manage` is still enforced by the server on every change); the button is only a convenience (constitution IV).
- **Overlap with the University Services Hub group** (list in the PR): `features/services/config/content.ts` title is now "University Links"; `AdminServiceLinks` gained an optional `embedded` prop (hides its own page header, keeps the Add button); new `features/services/components/UniversityLinks.tsx`; `app/(protected)/services/page.tsx` renders it; `app/(protected)/admin/services/page.tsx` redirects; `libs/navigation.ts` label and the removed item. The label changed for every role because the page is shared.
- **Files**: as listed, plus `libs/navigation.test.ts` and `UniversityLinks.test.tsx`.
