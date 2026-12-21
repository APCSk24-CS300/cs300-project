# 011 – Admin reference data (Phase 1): plan and approved decisions

Branch `fix/admin-reference-data` (from `dev` at 2ab995a7). Source brief: "Phase 1 – Admin reference data (programs &
academic calendars, locations, organizations) + org-scoped roles". Step 0 audit approved on 2026-12-20.

## Approved decisions (Step 0)

| # | Topic | Decision |
|---|---|---|
| D-1 | Org-scoped roles | Reuse `OrganizationMember.scope_level` (`club` / `faculty` / `office`) and `ManagerActivityRepository.readScope()`. No new membership table, no `org_manager` / `org_viewer`, no viewer level in Phase 1. |
| D-2 | Faculty ↔ organization | Nullable unique `Organization.faculty_id` → `"Faculty"`. Faculty is not folded into Organization. Org 3 → `SEED-FAC-IT`, org 16 → `SEED-FAC-MCS`. `eligibleFaculties` keeps using `faculty_id`. |
| D-3 | Scoring term | New optional `scoringTerm` (resolved per student) next to `scoringSemester`. `"Semester"`, every `semester_id` and all Function 7 tables and logic are unchanged. The Term ↔ Semester link is an open team decision (docs-changes.md). |
| D-4 | Rollback | Forward-only, per the repo rules: `migration-plan-v14.tsv` + byte-identical Supabase companions with RLS and grants. A reviewed rollback SQL (`db/rollback/011_admin_reference_data_rollback.sql`) is kept out of the plan. Hosted: restore or forward fix. |
| D-5 | Org 17 | "Student Affairs Office" = Phòng Công tác Sinh viên. Id 17 and its activities stay. `name_vi` = "Phòng Công tác Sinh viên", `name_en` = "Student Affairs Office". The `name` column is unchanged. `SEED-DEP-AFFAIRS` is not deleted or merged; the correspondence is recorded in the backfill report. Org 4 "Student Union" = Hội Sinh viên trường, org 11 "HCMUS Youth Union" = Đoàn trường: kept separate, Vietnamese names added. |
| D-5a | Organization types | The type of org 17 stays `student_affairs_office`, because Function 7 finds the office by that type (`FacultyAuthorityRepository.ts:42`) and the scope default maps it to `office`. The CHECK is widened with the brief's new types (`office`, `union`, `association`, `center`, `external`) next to the four legacy ones; new rows use the new types. (Answer given on 2026-12-20.) |
| D-6 | Delivery | Four PRs from this branch, in order: (a) contract + DB + seed, (b) server, (c) admin UI, (d) consumers. (d) starts only after `fix/revamp-activity-ui` is merged into `dev`, and stays in the data layer. |
| D-7 | `Student.program_id` | Nullable, no backfill for real students (their scoring term resolves to null). Set only for seed and demo students (TT + their faculty). Profile-group change, listed in the PR. |
| D-8 | Departments and clubs | The `"Department"` (11) and `"Club"` (14) tables stay as they are; linking them to Organization is Phase 2. |
| D-9 | Location backfill | The four existing values are mapped (see the backfill section). `ActivitySchedule.location` stays required and keeps being written (composed label) so the ICS export, the AI tool registry and the calendar keep working. |
| D-10 | Contract | 1.14.0, existing `{ success, data }` / `ErrorResponse` envelope. |

## PR (a) contents

- Contract `docs/api/openapi.yaml` 1.14.0 and `docs/api/openapi-changes.md`; `src/client/src/types/openapi.gen.ts` regenerated.
- Migrations 047–051 (`src/db/migrations`), release `d3.2-v14` (`migration-plan-v14.tsv`, `migrate.sh`, preflight,
  extension postconditions), Supabase companions in `src/supabase/migrations`.
- Seed data is in migration 050 (reference data must also reach the hosted database, which never runs the seed files).
- `src/db/reference_data_test.sql` (rollback-only rules and fixtures test) and `src/db/rollback/…` (reviewed, out of plan).
- No server, client UI or mock changes: those are PRs (b)–(d). Mocks for the new endpoints come with the UI that calls them.

### Migrations

| File | Contents |
|---|---|
| `047_reference_programs_calendars` | `Program`, `AcademicYear`, `TermCalendar`, `Term`, `ProgramCalendar`, `ActivityEligibleProgram`, `Student.program_id`; calendar rules (deferred constraint triggers); permission `reference.manage` for administrators. |
| `048_reference_locations` | `Campus`, `Building`, `Room`, `ActivitySchedule.room_id`. |
| `049_reference_organizations` | `Organization.code`, `name_vi`, `name_en`, `faculty_id`, `created_at`, `updated_at`, `updated_by`, `version`; widened type CHECK; cycle and depth (≤ 4) trigger. |
| `050_reference_seed` | Programs, academic years 2024-2025 … 2026-2027, calendars, terms, program ↔ calendar mappings, campuses, buildings, rooms, organizations. |
| `051_reference_backfill` | Organization names and faculty links, session location → room, activity ↔ term report, demo student programs; report table `ReferenceMigrationReport`. |

Every new table gets `GRANT … TO app_runtime`, RLS and the policy `app_runtime_full_access` in the migration itself, so
the local and the hosted files are byte-identical (the hosted track is the same SQL; see README).

## Calendar rules (database and server)

The database enforces what SQL can check reliably; the server (PR b) repeats every rule to return field errors and adds
the warnings.

| Rule | Where |
|---|---|
| `start_date < end_date`; academic year `start < end`; codes unique | CHECK / UNIQUE |
| Term inside its academic year | deferred constraint trigger |
| Regular terms of one calendar do not overlap; a summer term may overlap | deferred constraint trigger |
| At most 3 regular terms and at most 1 summer term per calendar; `order` unique per calendar | trigger / UNIQUE |
| `end_date` may be null only when `end_date_confirmed = false` | CHECK |
| `conduct_evaluated` only on regular terms | CHECK |
| One mapping per (program, academic year, faculty or none); the calendar belongs to that academic year | unique index / composite FK |
| At least 1 regular term, gaps between regular terms, unconfirmed or missing end dates | warnings (server, admin UI) |

A missing `end_date` is allowed on an active calendar (DA_CNTT_2627 HK3, from the brief): the brief's "nullable only while
the calendar is a draft" conflicts with that seed row, so the rule is tied to `end_date_confirmed = false` instead.
