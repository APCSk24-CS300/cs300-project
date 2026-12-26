# Data Model: System Administration

Sources: `src/db/schema.sql`, `src/db/hub_schema.sql` (pattern), `docs/api/openapi.yaml` v1.2.0. This feature reuses existing tables and adds one migration, `src/db/admin_schema.sql` (additive, idempotent, run after `hub_schema.sql`). Names below are the existing table names. `[NEW]` marks what the migration adds.

## Entities

### User (`"User"`)

| Field | Notes |
|---|---|
| `user_id` (text PK), `email` (unique), `full_name`, `phone_number`, `avatar_url`, `created_at` | existing |
| `is_active` (bool, nullable) | `NULL` or `TRUE` = active, `FALSE` = disabled (existing code treats `IS NOT FALSE` as active) |
| `password_hash` | bcrypt only |
| `version` int [NEW] | ETag source; incremented on every admin or profile write to the row |
| `must_change_password` bool [NEW, default false] | true for admin-created and import-created accounts; cleared by the password change |

Rules: email unique (case-insensitive); students need a student number and faculty (kept in `"Student"`); exactly one role (below).

### UserRole (`"UserRole"`)

`(user_id, role_id)` primary key, `granted_by_user_id`, `granted_at`. [NEW] unique index on `user_id` so an account has exactly one role. A role change replaces the single row and records the granting administrator.

### Role / Permission / RolePermission

`"Role"` has 3 seeded rows (`student`, `manager`, `administrator`), [NEW] `version`. `"Permission"` holds codes. `"RolePermission"` links them. [NEW] codes: `users.manage`, `roles.manage`, `audit.read`, granted to the administrator role. Existing `criteria.manage` and `reports.view` are also administrator-only. Replacing a role's permissions bumps `Role.version`.

Protected set (cannot be removed from the administrator role): `users.manage`, `roles.manage`, `criteria.manage`, `reports.view`, `audit.read`.

### Faculty (`"Faculty"`)

Read-only here (list for the wizard and filters).

### ActivityCategory (`"ActivityCategory"`)

`category_id`, `name` (unique, non-blank), `description`. [NEW] `is_active` (default true), `version`. Derived, read-only: `activityCount` = number of `"Activity"` rows with this `category_id`.

### ScoreCriterion (`"ScoreCriterion"`) and ScoringPolicyVersion (`"ScoringPolicyVersion"`)

Criterion: `criterion_id`, `code` (unique), `name`, `description`, `is_active`; [NEW] `version`.

Policy version: `criterion_id`, `semester_id`, `activation_at`, `weight`, `min_points`, `max_points`, `semester_cap`; [NEW] `version`, [NEW] `activated_at TIMESTAMPTZ` (NULL = draft; set when an administrator activates the version). This is where a criterion's "range" lives. A version is **used** once any `"ActivityScore"` or `"TrainingScore"` row references it. Used versions are immutable. [NEW] unique constraint on `(criterion_id, semester_id, activation_at)`: one version per criterion, semester and activation time (spec FR-021); several versions of one criterion may exist in a semester when their activation times differ.

Version status (derived from `activated_at` and `activation_at`, never stored): `draft` = `activated_at IS NULL`; `scheduled` = activated and `activation_at` in the future; `active` = the latest activated version of the criterion and semester whose `activation_at <= now`; `superseded` = activated, `activation_at <= now`, and a later activated version of the same criterion and semester also has `activation_at <= now`. Activating a version never changes awards already made, and until a scheduled version's time arrives the earlier active version stays in force.

### Semester (`"Semester"`)

Read-only here; scopes configuration and reports.

### ImportSession `"ImportSession"` [NEW]

| Field | Notes |
|---|---|
| `import_id` | generated id |
| `resource` | `users`, `user-role`, `score-criteria`, `activity-categories` |
| `status` | `validated` → `confirmed` or `cancelled`; `expired` when past `expires_at` (derived at read time) |
| `file_name`, `total_rows`, `valid_rows`, `invalid_rows` | summary |
| `rows` (JSON) | per row: number, status, action (`create`, `update`, `none`), errors (field, code, message), proposed values |
| `impact` (JSON) | affected semesters and record counts |
| `result` (JSON, null until confirm) | `created`, `updated`, `skipped`; confirm also returns one-time `credentials` for created accounts (not stored) |
| `created_by_user_id`, `created_at`, `expires_at`, `version` | owner and lifetime |

State transitions: `validated` → `confirmed` (once; repeat confirm returns the stored result), `validated` → `cancelled`, `validated` → `expired` (time). `confirmed` and `cancelled` are final. Confirm is one transaction.

### AuditLog (`"AuditLog"`)

Existing: `actor_user_id`, `entity_type`, `entity_id`, `action`, `reason` (not null), `before_values`, `after_values`, `occurred_at`. [NEW] a trigger rejects `UPDATE` and `DELETE`. Written in the same transaction as the change it records.

Action names used by this feature: `user.create`, `user.update`, `user.role.update`, `user.status.update`, `user.password.reissue` (the audit values never contain the password), `role.permissions.replace`, `category.create`, `category.update`, `category.deactivate`, `criterion.create`, `criterion.update`, `criterion.deactivate`, `policy.create`, `policy.activate`, `import.confirm` (one per applied row, linked to the import id).

### Report (not stored)

Computed on request from `Activity`, `Registration`, `Participation`/`Attendance` and `TrainingScore`. Shapes are in [contracts/admin-api.md](./contracts/admin-api.md).

## Relationships

- `User` 1—1 `UserRole` (after migration) —N `RolePermission` via `Role` → `Permission`.
- `ScoreCriterion` 1—N `ScoringPolicyVersion`; version N—1 `Semester`.
- `ActivityCategory` 1—N `Activity` (blocks removal).
- `ImportSession` N—1 `User` (creator); applied rows create audit entries linked by `entity_id`.

## Validation rules (from the spec)

- Account: valid email, unique email and student number, student needs faculty and student number, one role; cannot disable or demote self or the last active administrator.
- Role permissions: only known codes; protected set stays on the administrator role; `reason` required.
- Category: name 1 to 100 chars, unique ignoring case and outer spaces; cannot be deactivated while used by activities.
- Criterion: unique `code`; policy version: `min_points <= max_points`, `semester_cap >= 0`, `weight >= 0`, one version per criterion, semester and activation time, no edit once used.
- Import: CSV or XLSX only, limits from R9, every row validated, invalid rows never applied.

## Migration pre-flight and idempotency

`admin_schema.sql` runs in one transaction. Before changing anything it checks and stops with a readable list if: any user has more than one role; any category name differs only by case or spaces; any two existing `"ScoringPolicyVersion"` rows share the same `(criterion_id, semester_id, activation_at)` (the seeded versions are checked, so the new unique constraint cannot fail half-way). Every `ALTER`/`CREATE` uses `IF NOT EXISTS` or a `pg_constraint`/`pg_trigger` existence check, so running it twice changes nothing. It inserts new permission codes with `ON CONFLICT DO NOTHING` and grants them with an existence check. `admin_schema_test.sql` (manual, never run by Docker) checks: single-role index, versions default to 1, audit update/delete is rejected, the administrator role has all five protected codes and student/manager have none.

## Read-only lookups (D-021)

`"Semester"` (`semester_id`, `quarter_academic_year`, `starts_at`, `ends_at`) and `"Organization"` (`organization_id`, `name`, `type`, `is_active`) are only read, for the semester and organization selects. No column or migration changes; the database type `faculty` is exposed as `faculty_unit`.
