# Test review: Thịnh's automated tests against his spec-kit artifacts

Branch `chore/thinh-test-review` (from `origin/dev` at `798cdaeb`, 2026-12-24). Sections 1 to 3 record what was fixed and the results; the review that led to the fixes follows after the line below and is kept as written. Its own section numbers (0 to 7) are used inside it, and its numbers are the **before** state.

## 1. Fixes applied and results

### 1.1 Results

| Suite | Before | After |
|---|---|---|
| Server (`npm test`) | 1,477 tests: 1,367 pass, **6 fail**, 104 skipped | 1,478 tests: 1,374 pass, **0 fail**, 104 skipped (the skips are database-gated tests of teammates) |
| Client (`npx vitest run`) | 1,592 tests: 1,567 pass, **25 fail** (13 files) | 1,592 tests: **1,592 pass, 0 fail** (183 files). Two full runs in a row were green (344 s and 351 s). |
| ESLint on the changed client files | n/a | clean |

The client suite is stable only with the worker limit below. Runs with the default 20 workers still failed 5, 1 and 3 tests, and a different one each time.

### 1.2 What was changed

**Server (3 files, all test code)**

| File | Change | Why |
|---|---|---|
| `tests/unit/validateActivityDiscoveryQuery.test.ts` | Expected arrays for `topic`, `scoreCriterionId` and `registrationStatus`; the "rejects arrays" test now uses a single-value field (`location`); new test for repeated and comma-separated values, trimming, duplicates, length limit and per-item validation. | The validator became multi-value (PR #168). Two tests were stale and nothing tested the new behaviour. |
| `tests/integration/activityDiscovery.test.ts` | The fake store compares multi-value filters with a small `oneOf` helper. | The fake still compared the filters as single strings, so every filtered call returned nothing (2 failures). |
| `tests/integration/registration.test.ts` | The `session()` fixture takes a capacity, and `ACT001` gets a session capacity of 2. | Capacity is session-authoritative (`RegistrationService.freeSeats` ignores the activity value), so the "open" and "waiting list" tests had unlimited seats (2 failures). |

**Client (11 test files, 1 source file, 2 config files)**

| File | Change | Why |
|---|---|---|
| `vitest.config.ts` | `testTimeout` 15 s to 30 s; `maxWorkers: 8`. | The suite randomly timed out when 20 jsdom workers competed for the machine. With 8 workers all 1,592 tests pass twice in a row. |
| `tests/setup.ts` | `asyncUtilTimeout` 4 s to 8 s. | Same cause: `findBy` and `waitFor` gave up under load. |
| `features/assistant/components/ChatMarkdown.tsx` | `text-[13px]` to `text-[0.8125rem]`, `text-[14px]` to `text-[0.875rem]`. | The D-021 guard (`settings/styles.test.ts`) found fixed pixel text that ignores the Text size setting. Same size at the default root, no test change. **This is a teammate's source file**, so mention it in the PR description. |
| `features/calendar/lib/load-events.test.ts` | Expects `registrationStatus: ["open"]`. | Stale after PR #168. |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `findBy` for the Announcements heading and the Registration region; 60 s test timeout and 15 s `asyncUtilTimeout` for the file. | A real race: the test read the Registration region synchronously after the facts had loaded. The file also takes about 35 s alone. |
| `features/manager-participation/AttendanceImportView.test.tsx`, `AttendanceResultView.test.tsx` | 60 s test timeout and 15 s `asyncUtilTimeout` for each file. | 20 to 33 s per file even alone. |
| `ActivityCard`, `ActivityGrid`, `ServiceCard`, `GuideCard` tests | Use `render` instead of `renderWithProviders`. | These components do not use authentication. Removes the AuthProvider session restore, which produced 52 `act()` warnings, and the files now run in about 0.1 s each instead of seconds. |
| `landing/components/ServicesSection.test.tsx` | The guest tests use `renderWithAuth` with a signed-out context. | Same reason; no network restore. |

Not changed on purpose:
- The four "duplicate" test titles from the first scan are **not duplicates**: they sit in different `describe` blocks (`SemesterSelect` and `OrganizationSelect`; "role permissions" and "audit logs").
- `SettingsPage.test.tsx`: an attempt to flush the session restore inside `setup()` made 19 tests fail, because once the restore finishes the harness renders nothing. It was reverted. Its 56 `act()` warnings remain.
- Weak matchers (nine `toBeTruthy` and similar) and the assertion-less tests, which assert through helpers.

### 1.3 Still open

1. **`act()` warnings: 119 remain** (118 before). The largest are `SettingsPage.test.tsx` (56), `UserListView.test.tsx` (19), `a11y-vi.test.tsx` (10), `TrainingSectionField.test.tsx` and `ActivityImportPage.test.tsx` (9 each). They do not fail anything. The cause is the real `AuthProvider` finishing its session restore after the test's last assertion; each of these tests needs either a signed-in `renderWithAuth` context or an awaited `findBy` for the final state.
2. **The 104 skipped server tests** need `DATABASE_URL`-style variables and a database; they belong to teammates.
3. **Everything in section 6 (SQL tests, manual runs, timing criteria, spec document drift)** is unchanged.
4. **`chore/thinh-verify-docs`** still needs `origin/dev` merged in (section 7).

## 2. Verification commands

- Server: `cd src/server && npm test`
- Client: `cd src/client && npx vitest run` (about 6 minutes on this machine)
- Lint of the changed client files: `npx eslint <files>`

## 3. Notes for the PR description

- Test-only changes except `ChatMarkdown.tsx` (two class names, teammate's file) and two config values in `vitest.config.ts` and `tests/setup.ts`.
- Fixtures touched that other people own: `registration.test.ts`, `activityDiscovery.test.ts`, `validateActivityDiscoveryQuery.test.ts`, `load-events.test.ts`, `ActivityDiscoveryView.test.tsx`, `AttendanceImportView.test.tsx`, `AttendanceResultView.test.tsx`.

## 4. Continuation: added coverage and housekeeping

A second pass added 10 behaviour tests for uncovered Thịnh-owned requirements, without changing production source code. These edits supersede the "not changed on purpose" notes in section 1.2 about duplicate titles and weak matchers.

### 4.1 New tests

| File | Requirement | Added behaviour |
|---|---|---|
| `features/admin-users/components/CreateAccountWizard.test.tsx` | FR-036a | Editing the full name or student number regenerates the student password on review (`KHTN@NVA7555` → `KHTN@NVAB7555` → `KHTN@NVAB7999`); a staff/manager password suffix is random and stays fixed across edits in the same session. |
| `features/admin-users/components/CreateAccountWizard.test.tsx` | FR-036a | Duplicate student number returns to the form, shows the duplicate alert and the `studentNumber` field error, keeps the typed values, and creates no account. |
| `features/admin-users/components/CreateAccountWizard.test.tsx` | FR-036c | The result shows the temporary password once, links back to `/admin/users`; the user list response exposes neither `passwordPlain` nor `temporaryPassword`; "Create another" clears the result and all form fields. |
| `features/admin-users/components/AccountDetailsView.test.tsx` | FR-002 | Editing full name and phone number with a reason saves and shows the updated heading, phone and stored account values. |
| `features/admin-users/components/AccountDetailsView.test.tsx` | FR-003 | Enabling an inactive account asks for a reason and confirmation, shows `Account enabled.`, persists `status: active`, and switches the form to "Disable account". |
| `features/admin-users/components/UserListView.test.tsx` | FR-029 | Explicit search by student number (`23127001`) and by name (`Trần Thị Bích`) narrows the table to the matching account and mirrors the search in the URL. |
| `features/admin-config/components/ConfigurationView.test.tsx` | UC-30 / 006-system-admin | Adding a criterion creates it active, renders its `Name (code)` heading, and clears the add form. |
| `features/admin-config/components/ConfigurationView.test.tsx` | UC-30 / 006-system-admin | Deactivating `Academic development` confirms first, hides it from the active list, persists `active: false`, and shows it with an `Inactive` badge when "Show inactive" is checked. |
| `features/manager-activities/components/ActivityDetailView.test.tsx` | UC-18 / 007-activity-management | A simulated `409 CAPACITY_CONFIRMATION_REQUIRED` opens the "Reduce the capacity?" dialog with the confirmed/excess counts; confirming resends the PATCH with `confirmCapacityReduction: true` and closes with `Saved.`. |

### 4.2 Refinements and housekeeping

| File | Change |
|---|---|
| `features/notification-settings/notification-settings.test.tsx` | Replaced 4 `toBeTruthy` assertions with `toBeInTheDocument`. |
| `features/notifications/notification-bell.test.tsx` | Replaced `toBeTruthy` assertions with `toBeInTheDocument` and `queryByText(...).toBeNull()` with `not.toBeInTheDocument()`. |
| `features/admin-lookups/components/LookupSelect.test.tsx` | Prefixed duplicate `empty:`, `error:` and `401:` titles with `SemesterSelect` / `OrganizationSelect` so failures name one component. |
| `mocks/handlers/admin-roles-audit.test.ts` | Renamed both `is for administrators only` titles to identify the permission endpoints and the audit log. |

### 4.3 Verification

- Targeted client run from `src/client`: `npx vitest run` on the 9 edited test files → **9 files, 105 tests passed, 0 failed** (23.9 s).
- `npx eslint` on the same 9 files → **clean**.
- The full client suite was not re-run after these additions (the previous full run in section 1.1 had 1,592 passing tests; these 10 additions bring the expected count to 1,602).

### 4.4 Finding: activity capacity confirmation cannot be reached from the current form

`ActivityForm.tsx` no longer has an activity-level capacity input (removed in commit `209db387`); it exposes only `Session capacity`, and `toPayload` always sends `capacity: null`. The mock PATCH handler checks the confirmation rule against activity-level `capacity`, so changing a session capacity in the UI cannot trigger its own `CAPACITY_CONFIRMATION_REQUIRED` response. The new client test therefore overrides the PATCH response with MSW to exercise the dialog and the confirmed resend; the mock handler's own capacity-reduction logic and the server-side rule remain covered elsewhere. If managers are expected to reduce activity capacity from this screen, that is a product/UI gap rather than a missing test.

### 4.5 Still open

The non-automatable gaps listed in section 4.1 of the earlier review remain unchanged: database-backed SQL checks, the 16 manual real-mode/browser tasks, timing success criteria (SC-007, FR-053, NFR-PER-01), and the missing `spec.md`/`tasks.md` for `011-admin-reference-data`.

---

# Review (before the fixes)

## 0. Scope and method

- **Tests reviewed:** the automated tests whose file was first added by the user's git identity: **192 of 403** test and test-helper files under `src/client` and `src/server`. 181 of them contain tests (about 1,290 test cases by a regex count). Files written by teammates are out of scope except where they fail or interact with these tests.
- **Specs used as the reference:** server `006-system-admin`, `007-activity-management`, `008-permission-model`, `011-admin-reference-data`; client `003-auth-dashboard-admin-users`, `005-integrate-hub`, `006-integrate-profile`, `008-user-settings`, `009-i18n`.
- **What was done:**
  1. Ran both suites on `origin/dev` as a baseline: server `npm test`, client `npx vitest run`.
  2. Re-ran every failing test that is the user's in isolation to separate real defects from load-related timing.
  3. Scanned the 181 files for weak patterns: tests with no assertion, `skip`/`only`/`todo`, fixed timers, snapshots, duplicate titles, heavy use of `toBeTruthy`.
  4. Checked each spec's FR and SC ids, its open tasks, and the test files its documents name.
  5. Spot-checked the thinly cited requirements by behaviour (keywords in the test titles and bodies).
- **Limits:** this is not a line-by-line proof that each acceptance scenario has an assertion. Many tests do not cite a requirement id, so "not cited" only means "check by hand". The client suite ran on a loaded machine (about 7 minutes), which affects timing-sensitive tests.

## 1. Summary

| Area | Result |
|---|---|
| Server suite | 1,477 tests: **1,367 pass, 6 fail, 104 skipped**. None of the 6 failures and none of the 104 skips is in a file the user created. |
| Client suite | 1,592 tests: **1,567 pass, 25 fail** (13 files). 6 are in the user's files; 19 are in teammates' files. |
| User's failing tests | 5 pass alone, so they are **load timing** (slow machine). 1 is a **real failure** and it is a regression in a teammate's file (section 3). |
| Weak-test patterns | Very few in a regex scan. No `skip`/`only`/`todo`, no fixed timers, no snapshots. 4 duplicate titles. |
| Spec coverage | Good on the server, with named tests for the hard rules. Gaps are mainly: no automated check against PostgreSQL, and manual real-mode tasks that are still open. |
| Documentation drift | Spec and task documents name **about 20 test files that were renamed or never existed** (section 5). |

## 2. Baseline failures (on `origin/dev`)

### 2.1 User's tests

| Test | Cause | Class | Suggested refinement |
|---|---|---|---|
| `features/settings/styles.test.ts`: "sizes no text in pixels, so Text size reaches all of it (D-021)" | `features/assistant/components/ChatMarkdown.tsx` (Phan Minh Khoi, commit `9ce62916`) uses `text-[13px]` and `text-[14px]`. | **Real**, and the test is doing its job. | Ask the owner to switch those two classes to `rem`-based sizes, or add the file to an explicit allow-list in the test with a comment. Do not weaken the rule silently. |
| `admin-users/components/RolePermissionsEditor.test.tsx` (2 tests) | `findByRole("form", …)` timed out while the component was still on its loading skeleton. Passes alone (13 tests, 15 s). | Timing | Give the slow tests an explicit timeout, or wait for the loading status to disappear first. The file takes 15 s on its own, so split it or lighten its render setup. |
| `admin-users/components/AccountPermissionsSection.test.tsx` ("empty: an account without permissions says so") | Same cause. Passes alone (12 tests, 9 s). | Timing | Same fix. |
| `manager-activities/components/UnsavedChanges.test.tsx` ("nothing typed: leaving is not held back…") | Same cause. Passes alone (6 tests, 7.5 s). | Timing | Same fix. |
| `mocks/handlers/manager-attachments.test.ts` ("caps: the 11th file and the 21st inline image…") | Hit the 15 s timeout: it uploads 31 files one by one through the mock. Passes alone in 11 s. | Timing, close to the limit | Raise this one test's timeout, or reduce the work (the cap is a constant, so seed the state instead of uploading 31 times). |

### 2.2 Teammates' tests (for information, not in scope)

- **Server (6):** `activityDiscovery.test.ts` (2), `registration.test.ts` (2), `validateActivityDiscoveryQuery.test.ts` (2). The unit failures show `registrationStatus` returned as an array (`['upcoming']`) where the test expects a string, which matches PR #168 (multi-select filters). The two registration failures show an activity-level value that is `null` where the test expects `2`, which looks like the session-authoritative capacity change (PR #197); this was not traced further. In both cases the tests were not updated.
- **Client (19):** `calendar/lib/load-events.test.ts` (expects `registrationStatus: "open"`, the code now sends `["open"]`), `activity-discovery/ActivityDiscoveryView.test.tsx` (4), `registrations/registration-flows.test.tsx` (1), `manager-participation/*` (11), `non-activity-scores/NonActivityTrainingScoresView.test.tsx` (1), `mocks/handlers/function7-training-scores.test.ts` (1). Only the first was checked in detail; the `manager-participation` and Function 7 failures may be timing too and were not re-run.
- **Skipped (104 on the server):** all are gated on a database URL (`requestsDatabaseUrl`, `databaseUrl`, `connection`) in teammates' Function 7, Requests and AI tests. The user's server tests have no skips.

## 3. Quality findings in the user's tests

1. **Timing sensitivity (medium).** Five tests only fail when the machine is busy. Several heavy component files take 7 to 15 s alone. A test that waits for a skeleton to disappear should assert on that, not on a fixed time.
2. **`act()` noise (low).** The client log has 118 "not wrapped in act(...)" warnings. 77 come from `AuthProvider` and 20 from `SettingsPage`. They do not fail anything, but they hide real warnings and point to state updates that a test does not wait for. The `jsdom` message "Not implemented: navigation" also appears in `AccountMenu.test.tsx` and similar files.
3. **Duplicate titles (low).** `LookupSelect.test.tsx` repeats three titles ("empty: …", "error: …", "401: …") and `mocks/handlers/admin-roles-audit.test.ts` repeats "is for administrators only". Distinguish them (add the screen or operation) so a failure points to one test.
4. **Assertion-less tests (false alarms).** A scan flagged 10 tests with no `expect`: six accessibility tests (3 in `auth-accessibility.test.tsx`, 3 in `landing-accessibility.test.tsx`) that assert through `expectNoA11yViolations`, two in `activity.mapper.test.ts` that call the local `expectInvalidPayload` helper, one in `openapiContract.test.ts` and one in `RichTextEditor.test.tsx`. The first two groups were confirmed to assert through helpers; the last two were not opened. Both helper names already read as assertions, so no change is needed there.
5. **Weak matchers (low).** Only 9 uses of `toBeTruthy`, `toBeDefined` or `toBeFalsy`, mostly in `notification-settings.test.tsx` (4 of 9) and `notification-bell.test.tsx` (2 of 7). Replace them with value checks.
6. **Largest files.** `RichTextEditor.test.tsx` (516 lines, 29 tests), `api-client.test.ts` (347 lines), `managerActivities.test.ts` (334 lines) and the shared helper `managerWorld.ts` (588 lines). Fine, but `managerWorld.ts` is the place a change in the manager fixtures will break many tests; keep it documented.

## 4. Coverage against the specs

"Open" means tasks still unchecked in the spec's `tasks.md`. FR and SC counts come from `spec.md`. "Not cited" is the number of requirement ids no test file mentions.

| Spec | Tasks / test tasks | Open | FR not cited | SC not cited | Verdict |
|---|---|---|---|---|---|
| server 006-system-admin | 104 / 65 | 4 (real-mode, Docker) | 9 of 40 | 3 of 10 (SC-007 timing, SC-008, SC-009) | Rules are covered by named tests; the uncited ones are exercised by the access-matrix, report and temporary-password tests (checked by keyword). Timing (SC-007) needs a manual run. |
| server 007-activity-management | 166 / 98 | 6 (real-mode walk-throughs, one product-owner confirmation) | 11 of 44 | 6 of 14 | Strong: attachments, caps, scope, rich-text, export and access matrix all have named integration tests. FR-059 is deferred by design. SC-009 and SC-013 rest on manual runs. |
| server 008-permission-model | 30 / 8 | 0 | 0 of 20 | 1 of 7 | Fully traced. |
| server 011-admin-reference-data | no spec or tasks (only `plan.md`, `docs-changes.md`) | n/a | n/a | n/a | **No test plan to review.** Tests exist (`reference_data_test.sql`, server and client suites) but the spec folder is not in the spec-kit layout. |
| client 003-auth-dashboard-admin-users | 106 / 39 | 1 | 20 of 57 | 3 of 11 | Many uncited requirements are in the user list, create-account, forced password change and mock sections that other tests clearly exercise; cite the ids in the test titles to make this traceable. |
| client 005 / 006 (hub, profile) | no `tasks.md` (plan, handoff, coverage) | n/a | n/a | n/a | Reviewed through `coverage.md`; see section 5 for tests it still names. |
| client 008-user-settings | 32 / 12 | 5 (all marked BLOCKED, need a person) | 0 of 23 | 3 of 9 | Every FR is cited. Manual items: both themes on all screens, no flash on reload, reduced motion with a screen reader, Firefox, real-mode run. |
| client 009-i18n | 37 / 4 | 0 | 0 of 13 | 0 of 6 | Fully traced. |

### 4.1 Gaps worth closing

1. **No automated database check for the user's SQL.** `admin_schema_test.sql`, `activity_schema_test.sql`, `permission_model_test.sql` and `reference_data_test.sql` exist but are not part of `npm test`. The server tests run on in-memory fakes, so migrations 047 to 051 and the permission-model migration are only checked by hand (open tasks T080, T087 and similar). A single script that applies the schema and runs these four files against the Compose database would close most of this.
2. **Real-mode and browser checks are all manual.** 16 tasks are open across the specs (T070, T094, T129, T132, T146 in 007; T080 to T082 and T087 in 006; T022 to T026 in client 008; T105 in client 003). They cannot be automated cheaply, but each should be recorded as a dated manual result or moved to a release checklist.
3. **Timing success criteria are not measured.** SC-007 (reports in under 3 s on the seed data) in 006, FR-053 in 007 and NFR-PER-01 have no benchmark test.
4. **The dependency on the OpenAPI contract is silent.** Five server tests and the client `tests/contract.ts` validate bodies against `docs/api/openapi.yaml`. When the contract file changes, they are the first to break (see section 6).

## 5. Stale test references in the spec documents

These specs, plans and task lists name test files that no longer exist or were never created under that name. This is documentation drift, not lost coverage; the functionality is covered by the files listed in the last column.

| Spec document names | Status | Current test for the same area |
|---|---|---|
| `AdminReportService.test.ts` (006) | never existed | `unit/AdminReports.test.ts`, `integration/adminReports.test.ts` |
| `AdminRoleRepository.test.ts` (006) | never existed | `integration/permissionModel.test.ts`, `adminUsers.test.ts` |
| `ManagerActivityService.test.ts` (007) | never existed | `unit/ActivityRules.test.ts`, `unit/ManagerActivityRepository.test.ts`, `integration/managerActivities.test.ts` |
| `ManagerReports.test.ts` (007) | never existed | `integration/managerReports.test.ts`, `unit/PdfReport.test.ts` |
| `ExportButtons.test.tsx`, `ActivityForm.test.tsx` (007) | never existed | `features/manager-reports/components/ManagerReportsView.test.tsx`, `manager-activities/components/ActivityFormRichText.test.tsx` |
| `useUniversityServices.test.tsx`, `mock.admin-hub.service.test.ts` (005) | deleted in commits `708021e3` and `ba050498` when the hub moved to MSW handlers | `features/services/components/*.test.tsx`, `features/services/hooks/useHubServices.test.tsx`, `mocks/handlers/hub.test.ts` |
| `PasswordChangeForm.test.tsx`, `password.validation.test.ts` (006) | deleted in `db71c411` | `features/auth/components/ChangePasswordForm.test.tsx`, `libs/validation/password.test.ts` |
| `auth.service.test.ts`, `backend-session.test.ts` (006) | never existed | `libs/api-client.test.ts`, `libs/token-store.test.ts`, `libs/session-hint.test.ts` |

## 6. Interaction with the docs review branch

`chore/thinh-verify-docs` changes `docs/api/openapi.yaml` (1.15.0). Running the five contract-dependent server test files against that version gave 39 passes and 6 failures, all in `aiFlags.test.ts`. The cause is not the edits: the docs branch was cut before PR #201 added the AI-flag operations to the contract, so it lacks them. **Merge `origin/dev` into the docs branch and re-run these tests before opening its PR.** The client suite was not re-run against the new contract.

## 7. Recommended refinements, in order

1. **Fix or allow-list `ChatMarkdown.tsx` px text** with the owner, so the D-021 guard passes again (1 test).
2. **Stabilise the five timing tests** (`RolePermissionsEditor`, `AccountPermissionsSection`, `UnsavedChanges`, `manager-attachments` mock): explicit waits on the loading state and per-test timeouts; shrink the 31-upload test.
3. **Ask teammates to update their six server and 19 client baseline failures** (section 2.2), starting with `registrationStatus` as an array and session capacity. They block a green `dev`.
4. **Update the spec and task documents** with the real test file names (section 5) and cite FR ids in the test titles for client 003.
5. **Add one script for the SQL tests** and run it in CI or before release.
6. **Record the manual runs** (16 open tasks) with a date and a result, or move them to a release checklist.
7. **Housekeeping:** de-duplicate the four titles, silence the `act()` warnings in `AuthProvider` and `SettingsPage` tests, replace the nine weak matchers.
8. **Spec folder for 011-admin-reference-data:** add the missing `spec.md` and `tasks.md` (or record in `plan.md` why the plan stands in for them) so its tests can be reviewed against requirements.
