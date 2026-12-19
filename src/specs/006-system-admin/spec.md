# Feature Specification: System Administration (Users & Permissions, Configuration, Reports)

**Feature Branch**: `feat/system-admin`

**Created**: 2026-11-30

**Status**: Draft

**Use cases**: UC-29 (Manage users and permissions), UC-30 (Configure criteria and categories), UC-31 (View system reports)

**Business rules**: BR-ADM-01 to BR-ADM-05, BR-ADM-09, BR-ADM-10, BR-ADM-12

**Input**: Full-stack functional group for the University Administrator: finish user and permission management, add the System Configuration screen, add the System Reports screen. Contract: `docs/api/openapi.yaml` v1.2.0. Client baseline: `src/client/specs/003-auth-dashboard-admin-users` (mock mode).

## Overview

University Administrators get one working admin area, running against the real server and database, to:

1. manage user accounts, roles and role permissions (UC-29);
2. configure training-score criteria and activity categories (UC-30);
3. inspect system-wide reports (UC-31).

This is a complete functional group: screens, server behavior, data changes (only where the current data model cannot support a requirement), contract updates, and tests. Role: **administrator only**. The server is the only authorization boundary; screen-level role checks only show, hide or redirect.

**Baseline to continue from (not rebuilt)**: user list with filters and pagination, create-account wizard, read-only role-permissions panel, faculties list (client spec 003, mock mode). Verifying those flows against the real server (003 task T105) is part of this feature.

**Out of scope**: report export (UC-31 A7, no mandatory export UI); organizations and members screens; service-link administration (done); activity registration; AI features.

**Story dependencies**: US1, US2 (apart from applying rows through the user operations of US1), and US4 can each be built and tested on their own. US3's file import reuses the import flow built in US2, so only its manual create, edit and deactivate path is independent. US5 needs the server side of US1 to exist, and covers the sign-in, wizard and forced-password-change flows built earlier.

## Clarifications

### Session 2026-11-30

- Q: May an administrator remove permissions from the administrator role itself? → A: All three roles are editable, but the permissions administration itself needs (user, role and permission management, configuration, reports, audit) cannot be removed from the administrator role; the server refuses with an explanation.
- Q: How does each account created by a bulk file get its first password? → A: The server generates a temporary password per account using the same rule as the create-account wizard; each account must change it at first sign-in; the confirmed result summary lists the passwords once for the administrator to hand out.
- Q: What counts as a conflicting score range? → A: Minimum greater than maximum, cap below zero, or a second rule version for the same criterion, semester and activation time (amended after analysis: the original "same criterion and semester" would have rejected valid superseding versions); ranges of different criteria may overlap.
- Q: What does the registration trends report count, and how is it grouped? → A: Confirmed, Waitlisted and Cancelled as separate counts (never summed), grouped by week within the selected scope.
- Q: How does the training-score distribution report group scores? → A: Fixed bands on the 0–100 total (below 50, 50–64, 65–79, 80–89, 90–100), verified awarded scores only, showing student counts per band.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manage user accounts and roles (Priority: P1)

An administrator opens User Management, finds accounts, edits an account's details, changes its single role, enables or disables it, and edits which permissions each role grants. Every such change is recorded in an audit trail, takes effect on the affected user's very next administration request (and on their current-user context), and cannot silently overwrite a concurrent change by another administrator.

**Why this priority**: Without working account, role and permission control, no other role can be provisioned or restricted. It also closes the gap between the mock baseline and a real, enforced system.

**Independent Test**: Sign in as the seeded administrator against the real server and change a student's role to manager: the student's current-user context (`GET /api/v1/auth/me`) shows the new role on the next request and the old one again after the role is reverted. Then grant the manager role the reporting permission: a manager's call to a reports operation changes from refused to allowed on the next request, and back after the permission is removed. The audit trail shows every change with who, what, when, before and after.

**Acceptance Scenarios**:

1. **Given** the administrator is on User Management, **When** they search or filter, **Then** matching accounts are listed with role and status page by page; no match shows an empty state with a way to clear filters.
2. **Given** an account, **When** the administrator edits its details and confirms, **Then** the change is saved and the updated account is shown.
3. **Given** an account with one role, **When** the administrator selects a different role and confirms, **Then** the account has exactly the new role and nothing else.
4. **Given** an attempt to give one account more than one role, **When** it is submitted, **Then** it is rejected with guidance to use separate accounts for separate roles.
5. **Given** an active account, **When** the administrator disables it, **Then** that user's next administration request is refused with `ACCOUNT_DISABLED` and they see the "account disabled" message; sign-in is refused too; enabling restores access. Other routes are covered by Known Gaps KG-01.
6. **Given** the role-permissions panel, **When** the administrator changes the permissions of a role and confirms, **Then** the change is saved, audited, and enforced for every account with that role on its next administration request and in its current-user context.
7. **Given** two administrators edit the same account, **When** the second one saves after the first, **Then** the second is shown the latest state and asked to review instead of overwriting it.
8. **Given** a save that fails part-way, **When** the failure is reported, **Then** nothing was changed and the administrator can retry.
9. **Given** the administrator is the only active administrator, or targets their own account, **When** they try to disable or demote it, **Then** the action is refused with an explanation.
10. **Given** the administrator role, **When** the administrator tries to remove a permission that administration itself needs, **Then** the change is refused with an explanation and the role is unchanged.
11. **Given** a user whose role or status was changed while they are signed in, **When** they make their next administration request or reload their current-user context, **Then** the new permissions apply without signing in again.

---

### User Story 2 - Bulk import users and roles (Priority: P1)

An administrator uploads a CSV or XLSX file to create accounts or assign roles in bulk. The system validates every row, shows which rows are valid and which are rejected with reasons, lets the administrator exclude invalid rows, and applies only the valid rows after explicit confirmation, all or nothing.

**Why this priority**: Onboarding a cohort by hand is impractical; it is part of UC-29 and its validate, review, confirm flow is the main risk to data integrity.

**Independent Test**: Upload a file with valid rows, a duplicate, an unknown user and an invalid role. The review shows each problem row with its reason. Confirming creates or updates only the valid rows; cancelling at any earlier step changes nothing.

**Acceptance Scenarios**:

1. **Given** a valid CSV or XLSX file, **When** it is uploaded, **Then** a review lists each row as valid or invalid with a reason for each invalid row, and nothing is saved yet.
2. **Given** an unreadable, empty or unsupported file, **When** it is uploaded, **Then** it is rejected with a message asking for a valid file.
3. **Given** a review with some invalid rows, **When** the administrator confirms, **Then** only the valid rows are applied, in one all-or-nothing operation, and the result summary reports applied and skipped rows.
4. **Given** a review, **When** the administrator cancels, **Then** nothing is changed.
5. **Given** a confirm request is repeated (double click, retry), **When** it reaches the system, **Then** the rows are applied only once.
6. **Given** a row that would give an account more than one role or break a permission policy, **When** it is validated, **Then** the row is flagged invalid.
7. **Given** account data changed after validation, **When** the administrator confirms, **Then** the conflict is reported and they are asked to validate again.
8. **Given** a confirmed import that created accounts, **When** the result is shown, **Then** each created account's temporary password is listed once for the administrator, and each account must change it at first sign-in; passwords are not stored in readable form and are not shown again afterward.

---

### User Story 3 - Configure criteria and categories (Priority: P2)

An administrator opens System Configuration to see training-score criteria with their ranges and the activity categories, then creates, edits or deactivates them manually or by file import. Before confirming, they see the impact (affected semesters and existing records). Changes never rewrite past scoring rules; changes for a future semester show the semester they take effect and leave the current rules active until then.

**Why this priority**: Scoring and activity setup depend on it, but the system can run on seeded configuration while P1 is delivered.

**Independent Test**: Edit a criterion's range for next semester, review the impact, and confirm. The screen shows the effective semester, the current semester's score results and rules are unchanged, and the change is audited.

**Acceptance Scenarios**:

1. **Given** the System Configuration screen, **When** it opens, **Then** criteria (with their ranges and effective semester) and categories are listed, with empty and error states.
2. **Given** a new or edited criterion or category, **When** the administrator submits it, **Then** a review shows the impact (affected semesters and records) before anything is saved.
3. **Given** a change that applies to a future semester, **When** it is confirmed, **Then** the effective semester is displayed and the currently active configuration stays in force until then.
4. **Given** a change that would alter rules already used for past or current results, **When** it is validated, **Then** it is blocked and previous-semester rules are preserved.
5. **Given** a category used by existing activities, **When** the administrator tries to remove it, **Then** the removal is blocked with an explanation; an unused category may be deactivated.
6. **Given** an import file with duplicate entries, missing fields, invalid criteria or conflicting score ranges, **When** it is validated, **Then** those rows are flagged with reasons, the valid rows can be confirmed on their own, and cancelling changes nothing.
7. **Given** a save that fails or a concurrent change, **When** it is reported, **Then** the last valid configuration remains and the administrator can retry.
8. **Given** a configuration change is confirmed, **When** the audit trail is viewed, **Then** it shows who, what, when and before/after values.

---

### User Story 4 - View system reports (Priority: P3)

An administrator opens System Reports and chooses one of three areas (activity organization, registration trends, training-score distribution), narrows it by semester, date range and organization, and sees metrics, a chart and a table. They can open a breakdown from a chart or table row.

**Why this priority**: Read-only insight; valuable but no other feature depends on it.

**Independent Test**: Open each area with a semester filter and compare the displayed totals with the underlying seeded records; set a date range with no data and see a zero-data state, not an error.

**Acceptance Scenarios**:

1. **Given** the Reports screen, **When** it opens, **Then** the three areas are offered and one is selected.
2. **Given** a selected area, **When** the administrator applies semester, date or organization filters, **Then** metrics, chart and table refresh for exactly that scope.
3. **Given** a date range whose end is before its start, **When** it is applied, **Then** validation guidance is shown and no report is requested.
4. **Given** filters matching no records, **When** results arrive, **Then** a clear zero-data state is shown.
5. **Given** a chart or table row, **When** the administrator opens it, **Then** the available breakdown is shown.
6. **Given** the data source fails, **When** the request errors, **Then** an error with a retry action is shown and previously displayed values are not presented as current.
7. **Given** a non-administrator, **When** they request report data, **Then** the server refuses it.

---

### User Story 5 - Verify the existing admin baseline against the real server (Priority: P2)

The already-built user list, create-account wizard, role-permissions panel and faculties list, sign-in, session restore and forced password change are checked against the real server and database, and defects found are fixed.

**Why this priority**: The baseline only ran in mock mode. Without this, P1 would be built on unverified ground.

**Independent Test**: Switch the client to real mode by configuration only and run the baseline flows from spec 003 (quickstart and T105 checklist) against the Docker stack.

**Acceptance Scenarios**:

1. **Given** real mode, **When** the administrator signs in, lists users and creates an account, **Then** the flows behave as in mock mode.
2. **Given** switching mock to real, **When** the configuration changes, **Then** no page or component code changes.

---

### Edge Cases

- Import file unreadable, wrong type, empty, or with missing or unknown columns.
- Duplicate rows, unknown users, invalid roles, conflicting score ranges: rows flagged, partial confirm allowed.
- Attempt to assign more than one role to an account: rejected.
- Administrator disables or demotes their own account, or the last active administrator: refused.
- Removing an administration permission from the administrator role: refused.
- Concurrent edit by another administrator: latest state shown, review requested.
- Update fails mid-way: no partial changes remain.
- Category used by activities: removal blocked.
- Configuration for a future semester: effective semester shown, current rules stay active until then.
- Invalid date range in reports; no matching users or records.
- 401 (session ended) and 403 (not allowed) on any screen.
- Report aggregation fails: error and retry, no stale values presented as current.
- Import confirmed twice, or confirmed after cancellation or expiry.
- A disabled or role-changed user with an active session: refused or re-evaluated on administration routes and in the current-user context; other routes are a known gap (KG-01).

## Requirements *(mandatory)*

### Functional Requirements

**UC-29: Users and permissions**

- **FR-001**: The system MUST let an administrator list, search and filter accounts with pagination and show each account's single role and status; no match MUST show an empty state.
- **FR-002**: The system MUST let an administrator edit an account's details and change its role, always leaving exactly one role per account (BR-ADM-12). Any attempt to assign more than one role MUST be rejected with guidance.
- **FR-003**: The system MUST let an administrator enable or disable an account. A disabled account's next request to any `/api/v1/admin/*` operation, and its next sign-in, MUST be refused with `ACCOUNT_DISABLED`, and the user MUST see an "account disabled" message. Enforcement on other routes is outside this feature (KG-01).
- **FR-004**: The system MUST refuse disabling or demoting the acting administrator's own account and the last active administrator, with an explanation.
- **FR-005**: The system MUST let an administrator view and edit which permissions each of the three roles grants, and MUST show the proposed change for review before saving. The permissions needed for administration itself (user, role and permission management, configuration, reports, audit) MUST NOT be removable from the administrator role; the server MUST refuse such a change with an explanation.
- **FR-006**: A change to a role, status or role's permissions MUST apply to the affected users' next request to any `/api/v1/admin/*` operation, and to their next current-user context read, without requiring them to sign in again (UC-29 A10). Routes outside `/api/v1/admin/*` are covered by KG-01.
- **FR-007**: The system MUST detect when another administrator changed the same account or role since it was loaded and, instead of overwriting, MUST show the latest state and request review (UC-29 A8).
- **FR-008**: A multi-field update MUST be all-or-nothing; a failed update MUST leave existing data unchanged and allow retry (UC-29 A9).

**UC-29 and UC-30: Imports**

- **FR-009**: The system MUST accept CSV and XLSX files for user, user-role, score-criteria and activity-category imports, and MUST reject unreadable or unsupported files with a message asking for a valid file.
- **FR-009a**: For accounts created by a user import, the system MUST generate a temporary password per account using the same rule as the create-account wizard, MUST mark each account as requiring a password change, and MUST show the generated passwords only once in the confirmed result. Confirm is idempotent: repeating it returns the stored counts and never the passwords again. If the confirm response is lost, the administrator MUST be able to recover by re-issuing a new temporary password for each affected account (FR-009b).
- **FR-009b**: An administrator MUST be able to re-issue a temporary password for a single account. The server generates it by the same rule, stores only its hash, marks the account as requiring a password change, shows the value once, and writes an audit entry that does not contain the password. This operation is not in the contract yet (API-GAP-08).
- **FR-010**: The system MUST validate every row before anything is saved and MUST show each row's result with a reason for each invalid row (unknown user, duplicate, invalid role, missing field, conflicting range).
- **FR-011**: The administrator MUST be able to exclude invalid rows and confirm only the valid ones; confirming MUST apply valid rows in a single all-or-nothing operation and report applied and skipped rows.
- **FR-012**: Cancelling an import at any step before confirmation MUST change nothing.
- **FR-013**: Confirming the same import more than once MUST NOT apply its rows more than once.
- **FR-014**: If data changed after validation, confirmation MUST be refused with a request to validate again.

**UC-30: Configuration**

- **FR-015**: The system MUST list training-score criteria with their ranges and effective semester, and activity categories with their status.
- **FR-016**: The system MUST let an administrator create, edit and deactivate criteria and categories manually or by file import.
- **FR-017**: Before confirmation, the system MUST show the impact of a change: affected semesters and existing records.
- **FR-018**: Changes MUST NOT alter scoring rules already used for past or current results; a change takes effect as a new rule version from an effective semester (UC-30 A5).
- **FR-019**: For a future effective semester, the system MUST display that semester and keep the current configuration active until then (UC-30 A10).
- **FR-020**: The system MUST block removal of a category used by existing activities (UC-30 A6) and MUST allow deactivating an unused one.
- **FR-021**: Criteria and category validation MUST reject duplicates and missing fields, and MUST treat a score range as conflicting only when its minimum is greater than its maximum, its semester cap is below zero, or the same criterion already has a rule version for the same semester and activation time (one version per criterion, semester and activation time). Several versions of one criterion MAY exist in a semester when their activation times differ. Ranges of different criteria MAY overlap.
- **FR-022**: A failed save or concurrent change MUST keep the last valid configuration and allow retry (UC-30 A9).

**UC-31: Reports**

- **FR-023**: The system MUST offer three report areas: activity organization, registration trends and training-score distribution, plus an overview operation that the administrator dashboard can use (wiring the existing dashboard is out of scope; the dashboard stays unchanged).
- **FR-023a**: The registration trends area MUST show Confirmed, Waitlisted and Cancelled registrations as separate counts, never summed into one total, grouped by week within the selected semester or date range.
- **FR-023b**: The training-score distribution area MUST group students' verified, awarded total scores into the bands 0–49, 50–64, 65–79, 80–89 and 90–100 and show the number of students in each band; unverified attendance MUST NOT count as awarded score. Students with no awarded score MUST be counted in the lowest band.
- **FR-024**: Each area MUST support filtering by semester, date range and organization, and MUST show metrics, a chart and a table for the selected scope. The semester and organization filters, and the semester of a scoring rule version, are selects filled from `GET /admin/semesters` and `GET /admin/organizations` (decision D-021); a load failure shows an error with retry, never a typed fallback.
- **FR-025**: The system MUST validate filters (for example an end date before the start date) and show guidance without requesting data.
- **FR-026**: Filters matching no records MUST show a zero-data state, not an error.
- **FR-027**: The system MUST show breakdowns of the activity report by status, category and organization under its metrics (decision D-014: shown inline, no row interaction).
- **FR-028**: If the data cannot be produced, the system MUST show an error with retry and MUST NOT show earlier values as current.
- **FR-029**: Reports MUST NOT change any source record, and this feature MUST NOT add a mandatory export control (UC-31 A7).

**Cross-cutting**

- **FR-030**: Every account, role, permission, configuration and import change MUST write an audit entry with who, what, when and before/after values (BR-ADM-03, BR-ADM-09), and entries MUST NOT be editable or deletable through the application.
- **FR-031**: An administrator MUST be able to read the audit trail with filters, newest first.
- **FR-032**: All administration operations MUST be refused by the server for any caller who is not an authorized administrator (401 when unauthenticated, 403 when not permitted), regardless of what the screen shows (BR-ADM-01).
- **FR-033**: Every screen and independently loaded region MUST have loading, empty and error states, and every mutation MUST show a pending state, block double submission, and show success or error feedback.
- **FR-034**: Pages MUST pass automated accessibility checks.
- **FR-035**: Switching between mock and real mode MUST need configuration only; the mock MUST behave like the real server for all operations in this feature, with one exception: the mock accepts CSV import files only and rejects XLSX with `UNSUPPORTED_FILE`. XLSX parsing is verified in real mode and in the backend tests.
- **FR-036**: The baseline flows from client spec 003 MUST be verified in real mode and any defects fixed.

### Key Entities

- **User account**: person identity, status (active or disabled), exactly one role, a version used for concurrent-edit detection.
- **Role** and **Permission**: a role grants a set of permissions; there are only student, manager and administrator.
- **Faculty**: reference list used when creating and filtering accounts.
- **Activity category**: name, description, active or inactive, usage by activities.
- **Training-score criterion**: a named criterion with active status.
- **Scoring policy version**: ranges, weight and cap for a criterion, effective from a semester; used versions are immutable.
- **Semester**: period that scopes configuration and reports.
- **Import session**: an uploaded file's validated rows, their results, and its state (validated, confirmed, cancelled, expired).
- **Audit entry**: actor, entity, action, reason, before/after values, time; append-only.
- **Report**: aggregated, read-only figures for an area and filter scope.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An administrator can find an account and change its role or status in under 1 minute.
- **SC-002**: In 100% of tested cases, a role change shows in the user's next current-user context read (`GET /api/v1/auth/me`: new role and permissions), and a status or role-permission change flips the user's next `/api/v1/admin/*` call between refused and allowed (for example granting or removing the reporting permission for the manager role), without that user signing in again.
- **SC-003**: In a 500-row import, an administrator can validate, review and confirm in under 5 minutes, and the review identifies 100% of the planted invalid rows with a reason.
- **SC-004**: After any confirmed or failed import or update, either all intended valid changes are present or none are, in 100% of tested failure cases.
- **SC-005**: After any configuration change, scoring rules and results for past and current semesters are unchanged in 100% of tested cases.
- **SC-006**: 100% of account, role, permission, configuration and import changes appear in the audit trail with who, what, when and before/after values.
- **SC-007**: Each report area shows results for a selected scope within 3 seconds for the seeded dataset, and totals match the underlying records in all checked cases.
- **SC-008**: Every screen shows distinct loading, empty and error states and has no critical accessibility violations.
- **SC-009**: Non-administrator callers are refused on 100% of administration operations.
- **SC-010**: Switching between mock and real mode requires no page or component change, and the full admin flow for all three use cases passes manually in real mode against the Docker database.

## Assumptions

- The three screens and all `/admin/*` operations are restricted to the administrator role; manager-scoped reports (UC-20) are outside this feature.
- The data model already has the needed tables for users, roles, permissions, categories, criteria, policy versions, semesters and audit entries; changes are planned only where listed in Delivery Notes.
- "Deactivate" is the removal behavior: configuration used by history is never hard-deleted (BR-ADM-08).
- A criterion's "range" is carried by its scoring policy version (minimum, maximum, weight, semester cap).
- Import column templates are agreed during planning and documented for administrators.
- Report formulas for registration trends and score distribution are fixed in FR-023a and FR-023b. The activity-organization and overview formulas are not fixed by the use cases; planning defines them from the data model, and totals must match the underlying records.
- Account passwords, forced password change and sign-in behavior from client spec 003 stay as they are.
- A user whose role changes keeps the same sign-in; the new permissions are read from stored data on each request.

## API Gaps

Contract: `docs/api/openapi.yaml` v1.2.0 already defined the `/admin/*` operations used here, and this feature raises it to 1.4.0 (see `openapi-changes.md`; the only new operation is `GET /admin/semesters`) (users, roles, permissions, faculties, activity-categories, score-criteria with policy versions, imports, audit-logs, reports). Per the constitution, each entry below is resolved by updating `openapi.yaml` and `openapi-changes.md` FIRST (with a version bump), then the server, then the client, and becomes a backend task in this feature. Entries marked *verify* are suspected from reading the contract and MUST be confirmed during planning.

| ID | Gap | Proposed handling |
|---|---|---|
| API-GAP-01 | Report responses for activities, registrations and overview are an untyped object ("formulas and granularity TBD"); only training-scores is typed. | Define typed response schemas, filters and breakdown shape for all four report operations. |
| API-GAP-02 | Import column templates for the four resources, and the shape of per-row results, are "agreed with BE" but not written down. | Document templates and row-result fields in the contract. *verify* |
| API-GAP-03 | Safeguards for disabling or demoting oneself or the last administrator have no documented error code. | Add error codes to the user status and role operations. |
| API-GAP-04 | Impact display before confirm exists for policy versions (preview) but not for category deactivation, criterion edits, or imports. | Add an impact preview (or impact in the import review) for those cases. *verify* |
| API-GAP-05 | Error for removing a category used by activities has no documented code. | Add a documented conflict code to category deactivation. *verify* |
| API-GAP-06 | Real-mode sign-in surface from spec 003 GAP-A to GAP-E, GAP-M and GAP-N (login and logout operations, `/api/v1` base path, envelope, password-change state, disabled-account error). | Resolve as needed for real-mode verification; entries remain tracked in the 003 `docs-changes.md`. |
| API-GAP-07 | Permission codes: `criteria.manage` and `reports.view` exist; no seeded code clearly covers user, role and permission management, imports or audit-log reading. | Add the missing codes via a database migration and note them in the contract. *verify* |
| API-GAP-08 | No operation to re-issue a temporary password for one account (needed to recover from a lost import-confirm response, FR-009b). | Add `POST /admin/users/{userId}/temporary-password` (permission `users.manage`), returning the value once. |
| API-GAP-09 | The contract lists `ACCOUNT_DISABLED` as a general code, but only administration routes enforce it in this feature. | Scope the wording to `/api/v1/admin/*` and sign-in; see KG-01. |

## Known Gaps (not fixed by this feature)

| ID | Gap | Owner and plan |
|---|---|---|
| KG-01 | A disabled user, or one whose role changed, with a still-valid token can still call profile, hub and AI routes, because those routes check only the token or use the older permission check. This feature enforces status and permissions on `/api/v1/admin/*`, sign-in and the current-user context only. | The auth owner fixes it on a `fix/` branch (a shared active-account check for authenticated routes). Mention it at the demo and in the PR description. |

## Delivery Notes (for the PR description and team demo)

- **Database / migration changes (candidates, confirm in planning)**: exactly-one-role enforcement (current key allows several roles per account); version values for concurrent-edit detection on users, roles, categories and criteria; an active flag on categories; storage for import sessions; any missing permission codes; read-only protection of audit entries. Changes will be additive and idempotent SQL files, with run order documented in `src/db/README.md`. These affect every teammate's Docker database and MUST be called out in the PR.
- **New environment variables / config / Docker**: none known yet; any added (for example upload size limits or session expiry) MUST be listed in `.env.example` files and the PR.
- **Contract**: `docs/api/openapi.yaml` and `docs/api/openapi-changes.md` change with a version bump (see API Gaps).
- **Overlap with other functional groups (mention at demo)**: authentication/session and forced password change (permission and status changes must apply to the next administration request and current-user read, and sign-in surface gaps above); profile (account details edited by an administrator); University Service Hub (shares permission codes and the administrator role); seed data (new accounts, permissions and configuration must not break existing seed users). Password change now clears the forced-change flag in the database through a new credential repository, and the session context reads the flag from the database (auth/profile overlap, listed in the PR). After merge, verify sign-in, profile, the hub and the AI assistant still work for all three roles, and that an account created by an administrator can sign in, change its password and continue. Known gap KG-01 (disabled users with a valid token on non-admin routes) is to be fixed by the auth owner.
- **Not touched**: organizations/members UI, service-link administration, AI features, `src/db/schema_constraints_test.sql`.
