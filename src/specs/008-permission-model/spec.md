# Feature Specification: Account permission model

**Feature Branch**: `feat/permission-model` (no new branch; shared with the 007 amendment)

**Created**: 2026-12-03

**Status**: Draft

**Input**: Permissions are stored on the role, so editing a role changes every account with it, and nothing stops a code that does not fit a role (for example `ai.usage.read` for a student). Give each role a fixed allowed set and an editable default set, give each account its own set, and govern administrators by one dedicated permission.

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Specification written and clarified: role catalogue (ceiling and default), account permission sets, administrator governance, invariants and audit. | D-001 to D-019 | spec.md, decisions.md, checklists/requirements.md | New feature | 3486ea3 |
| 2026-12-03 | Analyze round 1 fixes: screens section, invariant wording, every account creation path, same-role changes, backfill audit. | D-020 to D-030 | spec.md (Screens, FR-005, FR-006, FR-009, FR-014, FR-016, Use cases) | T004, T006, T011, T013, T017 | c80757f |
| 2026-12-03 | Database phase: ceiling stored by code, repair inside the catalogue function; no requirement changed. | D-031 | decisions.md, data-model.md | None | 421b673 |
| 2026-12-03 | Client phase: no requirement changed. | D-032 | decisions.md | None | 1202700 |
| 2026-12-03 | End-to-end checks: no requirement changed. | None | pr-notes.md, docs-changes.md | None | 438de2b |
| 2026-12-03 | Merge of `dev` (`0ae2df2`): no requirement changed. | D-033 | decisions.md, pr-notes.md, `db/permission_model_test.sql` | None | pending |

## Clarifications

### Session 2026-12-03

- Q: Who first holds `administrators.manage`? → A: the bootstrap administrator, `SEED-ADMIN` (D-001, decided).
- Q: May one administrator take `administrators.manage` from another? → A: yes, only while another active holder remains (D-002, decided).
- Q: Does a new default reach existing accounts? → A: only through the separate, confirmed "apply default" action (D-003, decided).
- Q: Can a ceiling be changed on screen? → A: no, only by a new numbered migration (D-004, decided).
- Q: What may a student hold? → A: exactly the codes a student holds today; no staff code (D-005, decided).
- Q: Which role may hold the codes that no document assigns clearly (`ai.chat` for administrators, `hub.services.manage` and `reports.view` for managers, `activity.discovery.read` for administrators)? → A: the ceiling is what the role holds today; nothing is widened (D-007, PROVISIONAL, confirm with user).
- Q: What happens to a grant that is already outside a ceiling? → A: the migration stops and lists it; nothing is removed silently (D-008, PROVISIONAL, confirm with user).
- Q: May an administrator without `administrators.manage` disable another administrator or reissue their temporary password? → A: no; both would bypass the governance right (D-009, PROVISIONAL, confirm with user).
- Q: May `administrators.manage` be part of the administrator default? → A: no; it is granted only account by account (D-010, PROVISIONAL, confirm with user).
- Q: Which permission is needed to depart from a role default when creating an account or changing a role? → A: `roles.manage` in addition to `users.manage` (D-011, PROVISIONAL, confirm with user).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A revoked permission stops at once, for one account only (Priority: P1)

An administrator opens one account in User Management, removes or adds permissions within what the role allows, gives a reason and confirms. Only that account changes, from its next request.

**Why this priority**: it is the defect that started the feature: today every change hits the whole role.

**Independent Test**: with two managers, remove `activity.manage` from one; that one gets 403 on the next request without signing in again, the other is unaffected.

**Acceptance Scenarios**:

1. **Given** two managers with the same permissions, **When** one permission is removed from the first, **Then** the first is refused with 403 on its next request and the second is not.
2. **Given** three administrators, **When** one administrator's permissions are changed, **Then** the other two are unchanged.
3. **Given** a student account, **When** any screen or API call tries to give it `ai.usage.read`, **Then** the server refuses and nothing changes.
4. **Given** the signed-in administrator's own account, **When** they try to change its permissions or role, **Then** it is refused.

### User Story 2 - A new account gets a reviewed set (Priority: P1)

When creating an account, or changing an account's role, the role's default is pre-filled; the administrator may adjust it within the ceiling and confirms exactly what will be saved.

**Why this priority**: without it new accounts have no defined permissions.

**Independent Test**: create a manager, untick one code, confirm; the saved set equals the reviewed set.

**Acceptance Scenarios**:

1. **Given** the create form with role manager, **When** the review step opens, **Then** the manager default is ticked and codes outside the manager ceiling are not offered.
2. **Given** a reviewed set, **When** the account is created, **Then** the account holds exactly that set.
3. **Given** a role change, **When** it is confirmed, **Then** the account holds the reviewed set of the new role, pre-filled with the new role's default, and nothing of the old role.

### User Story 3 - Administrators are governed by one permission (Priority: P1)

Only a holder of `administrators.manage` can make someone an administrator or change what another administrator may do. The system can never be left without a holder, or without an active holder of each protected permission.

**Why this priority**: it closes the way for any user administrator to take over the system or lock everyone out.

**Independent Test**: admin1 creates admin2 and removes `administrators.manage` from admin2; admin2 can no longer change any administrator's role or permissions.

**Acceptance Scenarios**:

1. **Given** an administrator without `administrators.manage`, **When** they try to create an administrator, assign the administrator role, change another administrator's permissions or role, disable another administrator or reissue their temporary password, **Then** it is refused with 403.
2. **Given** exactly one active holder of `administrators.manage`, **When** anything would remove, demote or disable that holder, **Then** it is refused with 409.
3. **Given** exactly one active holder of a protected permission, **When** anything would remove it from them or disable or demote them, **Then** it is refused with 409.
4. **Given** two administrators acting at the same time against each other, **When** both would break an invariant together, **Then** at most one succeeds.

### User Story 4 - A role default is edited without surprising existing accounts (Priority: P2)

An administrator edits the default set of a role, sees the ceiling as read-only, and, separately, may apply the default to existing accounts after seeing how many and which.

**Why this priority**: needed to keep defaults useful, but accounts already work without it.

**Independent Test**: change the manager default; existing managers keep their sets; run "apply default" and confirm the listed accounts; they now match.

**Acceptance Scenarios**:

1. **Given** a changed default, **When** nothing else is done, **Then** existing accounts are unchanged and new accounts get the new default.
2. **Given** the apply action, **When** it is opened, **Then** the number and list of accounts that would change are shown before anything changes.
3. **Given** the list changed between preview and confirm, **When** confirm is sent, **Then** it is refused and the new list is shown.
4. **Given** an apply that would break an invariant, **When** confirmed, **Then** it is refused with 409 and no account changes.

### User Story 5 - Nothing changes at upgrade, and every change is traceable (Priority: P2)

After the upgrade every existing account can do exactly what it could before, plus the bootstrap administrator can govern administrators. Every later permission change leaves one audit entry.

**Independent Test**: compare each account's codes before and after the migration; change one set and read the audit log.

**Acceptance Scenarios**:

1. **Given** the data before the upgrade, **When** it is upgraded, **Then** each account holds exactly its role's previous codes, and only `SEED-ADMIN` additionally holds `administrators.manage`.
2. **Given** any change of a default, an account set or the governance right, **When** it succeeds, **Then** exactly one audit entry per changed record carries the codes before and after and the reason.
3. **Given** a refused change, **When** it fails, **Then** nothing is changed.

### Edge Cases

- An account with an empty permission set stays empty; it is not refilled by a re-run of the migration.
- A disabled account keeps its set; the set takes effect again only if it is enabled.
- A disabled holder of `administrators.manage` or of a protected permission does not count as a holder.
- A permission that is no longer in the role's ceiling (after a later migration) is not honoured.
- A bulk user import creates accounts with the role default; rows that need `administrators.manage` and lack it are refused at validation and at confirmation.
- Two administrators editing the same account: the second save is refused because the account version changed.
- A permission-code list with duplicates, unknown ids or ids outside the ceiling is refused as a whole.

## Requirements *(mandatory)*

### Functional Requirements

**Catalogue**

- **FR-001**: Each role MUST have an allowed set (ceiling) fixed by migration and a default set. The ceiling MUST be shown read-only and MUST NOT be changeable through the interface or the API (D-004).
- **FR-002**: The initial ceilings and defaults MUST be those of the table in `data-model.md` (D-005, D-007).
- **FR-003**: A default MUST be a subset of the ceiling and MUST NOT contain `administrators.manage` (D-010). The administrator default MUST keep the five protected codes (D-017).
- **FR-004**: Editing a role default MUST require `roles.manage`; for the administrator role also `administrators.manage` (D-012). It MUST NOT change any existing account (D-003).
- **FR-005**: Applying a default to existing accounts MUST be a separate action that first shows the number and list of accounts that would change, applies only to the list that was confirmed, never includes the acting account, includes disabled accounts of the role, and applies all or nothing (D-003, D-014, D-028). For administrator accounts it MUST keep `administrators.manage` as each account has it.

**Account sets**

- **FR-006**: Each account MUST have its own permission set, always within the ceiling of its role. Authorization MUST read only this set (and the ceiling), never the role default. An account that gets a role by any path (screen, import, legacy registration, seed) MUST receive that role's default unless a reviewed set replaces it in the same transaction (D-022).
- **FR-007**: A code outside the ceiling MUST never be offered as a choice and MUST be refused by the server with `PERMISSION_NOT_ALLOWED_FOR_ROLE`, leaving everything unchanged (D-013).
- **FR-008**: Creating an account MUST pre-fill the role default, allow changes within the ceiling before confirmation, and save exactly the confirmed set. Departing from the default MUST require `roles.manage` (D-011). A bulk import MUST give the role default.
- **FR-009**: Changing an account's role MUST replace its set with the reviewed set of the new role, pre-filled with the new role's default; departing from it requires `roles.manage` (D-011, D-016). A request that keeps the role MUST NOT carry a different set (`400 VALIDATION_FAILED`, D-025).
- **FR-010**: Editing one account's set MUST require `roles.manage`, a reason and the reviewed version, affect only that account and apply on its next request.

**Governance**

- **FR-011**: A new permission `administrators.manage` MUST exist, allowed only for administrators and granted by the upgrade to `SEED-ADMIN` only (D-001).
- **FR-012**: Only an account holding it MUST be able to: create an administrator; give an account the administrator role; take that role from an administrator; change another administrator's permissions; disable or enable another administrator; reissue another administrator's temporary password; edit or apply the administrator default. Others MUST receive `ADMINISTRATORS_MANAGE_REQUIRED` (D-009, D-012, D-013).
- **FR-013**: Nobody MUST be able to change their own role or permissions (`SELF_PROTECTION`).
- **FR-014**: At least one active administrator MUST hold `administrators.manage`, and each of `users.manage`, `roles.manage`, `criteria.manage`, `reports.view`, `audit.read` MUST be held by at least one active administrator. A change (disable, demote, revoke, apply default) that would take away the last holder of one of these MUST be refused (D-023) with 409 (`LAST_ADMINISTRATOR` for the last active administrator, else `LAST_PERMISSION_HOLDER`) (D-002, D-013).
- **FR-015**: These rules MUST be checked inside the same database transaction as the change, so that concurrent changes cannot break them together.

**Audit and enforcement**

- **FR-016**: Every change of a default, an account set or the governance right MUST write one audit entry per changed record with the codes before and after and a reason, and no secrets (D-018). The upgrade's copying of existing grants changes no permission and writes no entry; its bootstrap grant writes one (D-028). A default copied by the database for an account made outside User Management (legacy registration, seed) writes none (D-030).
- **FR-017**: Every protected operation (administration, manager, AI, hub, registration, discovery and the session context) MUST read the account's set on every request. A removed code MUST be refused on the next request without signing in again; the interface MUST reflect it on the next load.
- **FR-018**: The upgrade MUST leave every existing account with exactly the codes its role gave it before, MUST stop with a clear message rather than drop or widen a grant or leave an invariant broken, and MUST be safe to run again without undoing later changes (D-008, D-015, D-019).

**Interface**

- **FR-019**: User Management MUST offer: an account's permissions (editable within the ceiling, read-only for one's own account and for administrators without the governance right, with the reason shown), the review of permissions when creating an account or changing a role, and the role defaults with the read-only ceiling and the apply action.
- **FR-020**: Each of these screens MUST handle sign-in required, forbidden, empty, error, in-progress and repeated submission, and pass the automated accessibility check.

### Key Entities

- **Role ceiling**: the codes a role can ever hold; changed only by migration.
- **Role default**: the codes copied to a new account of the role; editable; has a version.
- **Account permission set**: the codes one account holds; subset of its role's ceiling; covered by the account's version.
- **Protected permissions**: the five codes that must always have an active administrator holder.
- **Audit entry**: actor, record, action, codes before and after, reason, time.

## Screens

All are in User Management, for administrators only; students and managers never see them (the server answers 403).

| Screen | Who sees what | Endpoints | Loading / empty / error |
|---|---|---|---|
| Account page, permissions (`/admin/users/{id}`) | `users.manage` or `roles.manage` reads; editing needs `roles.manage` (and `administrators.manage` for an administrator account); own account read-only | `GET`, `PUT /admin/users/{userId}/permissions` | loading indicator; "This account has no permissions."; error with retry; forbidden state; read-only with the reason |
| Create account, review (`/admin/users/new`) | `users.manage`; changing the pre-filled set needs `roles.manage` | `GET /admin/roles`, `GET /admin/roles/{roleId}/permissions`, `POST /admin/users` | loading while the default is read; "This role allows no permissions."; error with retry (the account cannot be confirmed without the set); pending and one submission |
| Role change (account page) | `users.manage`; same rule | `GET /admin/roles/{roleId}/permissions`, `PUT /admin/users/{userId}/role` | as above |
| Role defaults (`/admin/users`) | `roles.manage` edits; the administrator role also needs `administrators.manage`; the ceiling is read-only for everyone | `GET /admin/roles`, `GET`, `PUT /admin/roles/{roleId}/permissions` | loading; "No roles."; error with retry; forbidden; pending; reload on conflict |
| Apply default dialog | `roles.manage` | `GET`, `POST /admin/roles/{roleId}/default-application` | loading; "No account would change."; error with retry; new list when it changed; pending |

"The interface reflects a change on next load" means: the session context returns the new set when the application loads, and a screen whose data is refused shows the forbidden state (D-024).

## Success Criteria *(mandatory)*

- **SC-001**: With three administrators, changing one changes no other.
- **SC-002**: No sequence of screen actions or API calls gives a student `ai.usage.read` or any code outside the student ceiling.
- **SC-003**: The set saved for a new account equals the reviewed set in 100% of creations.
- **SC-004**: A removed permission is refused on the very next request.
- **SC-005**: The last holder of `administrators.manage` or of a protected permission cannot be removed, demoted or disabled.
- **SC-006**: Every successful permission change appears in the audit log with before, after and reason.
- **SC-007**: After the upgrade, a comparison of every account's codes before and after shows no difference except `administrators.manage` on `SEED-ADMIN`.

## Use cases

UC-29 (manage users and permissions: every screen above), UC-18 and UC-19 (manager actions now checked per account), UC-01 (session context).

## Out of Scope

- Changing a ceiling from the interface.
- Notifications about permission changes.
- Any new permission code other than `administrators.manage`.

## Assumptions

- `RolePermission` today already is what each role grants, so it becomes the default set.
- The five protected codes are those of spec 006 FR-005.
- Ambiguous and provisional choices are listed in `decisions.md` and `pr-notes.md`.

## API Gaps

| ID | Requirements | Gap |
|---|---|---|
| API-GAP-PERM-01 | FR-001, FR-019 | Read the ceiling of a role together with its default. Planned: `allowed` in the role permissions response (contract 1.8.0). |
| API-GAP-PERM-02 | FR-010 | Read and replace one account's permissions. Planned: `GET` and `PUT /admin/users/{userId}/permissions`. |
| API-GAP-PERM-03 | FR-005 | Preview and apply a default to existing accounts. Planned: `GET` and `POST /admin/roles/{roleId}/default-application`. |
| API-GAP-PERM-04 | FR-008, FR-009 | Send the reviewed set at account creation and role change. Planned: optional `permissionIds` on `POST /admin/users` and `PUT /admin/users/{userId}/role`. |
