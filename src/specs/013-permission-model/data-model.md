# Data model: account permission model

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Data model and role catalogue written. | D-001, D-005 to D-010, D-015, D-019 | data-model.md | Migration 008 | 3486ea3 |
| 2026-12-03 | Analyze round 1 fixes: default copied by trigger, unconfigured roles, permission codes cannot be renamed. | D-022, D-027, D-029 | data-model.md (Rules, Migration) | T004, T006 | c80757f |
| 2026-12-03 | Database phase: ceiling stored by code, repair inside the catalogue function. | D-031 | data-model.md (Tables, Rules, Migration) | T004 to T008 done | 421b673 |

## Tables

| Table | Change | Meaning |
|---|---|---|
| `"RolePermission"` (existing) | unchanged shape | the **default** set of each role (D-006) |
| `"RoleAllowedPermission"` (new) | `role_id` FK `"Role"`, `permission_code` TEXT, PK both | the **ceiling**; written only by migrations (D-031) |
| `"UserPermission"` (new) | `user_id` FK `"User"` ON DELETE CASCADE, `permission_id` FK `"Permission"`, `granted_by_user_id` FK `"User"` NULL, `granted_at` TIMESTAMPTZ NOT NULL DEFAULT now; PK (`user_id`, `permission_id`) | the **account set** |
| `"User"` | new column `permissions_initialized BOOLEAN NOT NULL DEFAULT FALSE` | TRUE once the account has received its set, so a re-run never refills an account that was emptied (D-019) |
| `"Permission"` | one row added: `administrators.manage` (next free id) | |

## Rules

- Account set ⊆ ceiling of the account's role. Default ⊆ ceiling. A database trigger refuses a row outside the ceiling in both `"UserPermission"` and `"RolePermission"`; the service refuses it first with `PERMISSION_NOT_ALLOWED_FOR_ROLE`.
- Authorization: an account holds a code when it is active, the code is in `"UserPermission"` for it, and the code is in the ceiling of its current role.
- The account set shares the account's version (`"User".version`); a default shares the role's version (`"Role".version`).
- A trigger on `"UserRole"` (insert, or change of role) replaces the account set with the role default and marks the account, when the role has a ceiling (D-022). The application then replaces it with the reviewed set in the same transaction.
- The ceiling triggers apply only to a role that has ceiling rows, so a database migrated before it was seeded can still be seeded (D-027).
- A trigger on `"Permission"` refuses to change the code of an existing row, once the catalogue has ceiling rows (D-029, D-031).
- Holder of a code, for the invariants: active account (`is_active IS NOT FALSE`) with role `administrator` and the code in its set.
- Invariants (checked at the end of the transaction, with all administrator rows locked in id order; a change may not take a count from one or more to zero, D-023): at least one holder of `administrators.manage`, `users.manage`, `roles.manage`, `criteria.manage`, `reports.view`, `audit.read`.

## Role catalogue

"✓" = in the set. Ceiling is fixed by migration 008; the default shown is the initial one, copied from today's `"RolePermission"` (D-005, D-007).

| Code | Student ceiling | Student default | Manager ceiling | Manager default | Administrator ceiling | Administrator default | Source |
|---|---|---|---|---|---|---|---|
| `registration.create` | ✓ | ✓ | | | | | seed |
| `appeal.submit` | ✓ | ✓ | | | | | seed |
| `ai.chat` | ✓ | ✓ | ✓ | ✓ | | | seed, AI schema |
| `hub.services.read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | hub schema |
| `activity.discovery.read` | ✓ | ✓ | ✓ | ✓ | | | discovery schema |
| `registration.review` | | | ✓ | ✓ | | | seed |
| `activity.manage` | | | ✓ | ✓ | | | seed (007) |
| `attendance.record` | | | ✓ | ✓ | | | seed |
| `score.submit` | | | ✓ | ✓ | | | seed |
| `score.adjust` | | | ✓ | ✓ | | | seed |
| `appeal.review` | | | ✓ | ✓ | | | seed |
| `ai.chat.manager_tools` | | | ✓ | ✓ | | | seed, AI schema |
| `activity.reports.view` | | | ✓ | ✓ | | | migration 003 (007) |
| `users.manage` | | | | | ✓ | ✓ | migration 002 (006), protected |
| `roles.manage` | | | | | ✓ | ✓ | migration 002, protected |
| `audit.read` | | | | | ✓ | ✓ | migration 002, protected |
| `criteria.manage` | | | | | ✓ | ✓ | seed, protected |
| `reports.view` | | | | | ✓ | ✓ | seed, protected |
| `hub.services.manage` | | | | | ✓ | ✓ | hub schema |
| `ai.usage.read` | | | | | ✓ | ✓ | seed, AI schema |
| `ai.flags.review` | | | | | ✓ | ✓ | seed, AI schema |
| `ai.settings.manage` | | | | | ✓ | ✓ | seed, AI schema |
| `ai.knowledge.manage` | | | | | ✓ | ✓ | seed, AI schema |
| `administrators.manage` | | | | | ✓ | never (D-010) | new, `SEED-ADMIN` only |

A default that was already edited before the upgrade is kept as it is, as long as it is inside the ceiling (D-008).

## Migration 008 (`src/db/migrations/008_permission_model.sql`)

In one transaction, idempotent, recorded in `schema_migrations`:

1. Repair of the permission-id clash (D-015, inside the function of step 3): if no row has code `users.manage` and permission 920 is `activity.discovery.read`, give 920 back to `users.manage` and move `activity.discovery.read` and its role grants to a new id.
2. Pre-checks, each stopping with a clear message: `activity.discovery.read` exists (when roles exist); no `"RolePermission"` row outside the ceiling.
3. Create the tables, column, triggers and the `administrators.manage` row (id 929, D-031); fill the ceilings.
4. Give every account with `permissions_initialized = FALSE` and a role the current default of its role; mark it.
5. Bootstrap (D-001): grant `administrators.manage` to `SEED-ADMIN` (or the account named by the setting `myhcmus.bootstrap_admin`) when no account holds it yet; one audit row. Stop if administrators exist and that account is not an active administrator.
6. Check the invariants; stop if one is broken.

Step 1, step 2 and steps 3 (ceilings) to 6 are one function, `apply_permission_catalogue()`, that the migration calls. On a database with no roles yet it does nothing; after seeding such a database run `SELECT apply_permission_catalogue();` (D-027).
