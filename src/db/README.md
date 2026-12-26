## Restricted local PostgreSQL for F7/F10

Use the [PowerShell launcher](../local-f7-f10.ps1) from this checkout with a local
Docker context and Docker Compose. Install backend and frontend dependencies with
`npm --prefix src/server ci` and `npm --prefix src/client ci` before starting the apps.

### Reuse the verified database

The existing project `myhcmus-f7-f10-local` owns the only container attached to
`myhcmus-f7-f10-local_postgres`. It publishes `myHCMUS` on `127.0.0.1:15432`.
Keep that container and its source mounts in the owning worktree. In this worktree,
configure the two app logins using the existing, ignored backend settings:

```powershell
$previousBackendEnv = 'path/to/the/owning/worktree/src/server/.env'
./src/local-f7-f10.ps1 -Mode Reuse -Action Configure -ConfigurationSource $previousBackendEnv
./src/local-f7-f10.ps1 -Mode Reuse -Action Status
./src/local-f7-f10.ps1 -Mode Reuse -Action Verify
```

`Configure` creates `src/server/.env` and, if needed, `src/client/.env.local`.
It carries over the DB and AI passwords and signing secrets without printing them.
If the ignored backend file is already provisioned, omit `-ConfigurationSource` to
validate it. Keep these files private. An existing backend file is never overwritten.
If the database is stopped, use `-Mode Reuse -Action Start` on the existing container,
wait for healthy status, then run `Verify`. `Verify` compares the live migration
ledger to the worktree's numbered basenames and checks database identity and role flags.
Reuse never runs Compose or migration SQL.

### Bootstrap a separate local database

```powershell
./src/local-f7-f10.ps1 -Mode Isolated -Action Bootstrap
./src/local-f7-f10.ps1 -Mode Isolated -Action Status
./src/local-f7-f10.ps1 -Mode Isolated -Action Verify
```

This project uses its own `myhcmus-f7-f10-db01-bootstrap_postgres` volume and
`127.0.0.1:15433`. The existing database can stay online. Bootstrap creates ignored
`src/db/.env.db01-bootstrap` and `src/server/.env.db01-bootstrap` files with fresh
credentials. Keep them for subsequent use. The standard Docker initializer applies the
numbered migrations only on first initialization. The
[local role SQL](local-foundation-runtime.sql) runs immediately afterward and is
specific to a fresh volume. If initialization fails after the volume is created,
inspect the isolated project and its logs before attempting recovery. The launcher
refuses another bootstrap against an existing project or volume.

### Start and stop the applications

In separate terminals, use the same configured mode for both applications:

```powershell
./src/local-f7-f10.ps1 -Mode Reuse -Action Server
./src/local-f7-f10.ps1 -Mode Reuse -Action Client
```

Use `-Mode Isolated` for the fresh database. Both modes use the same app ports.
The backend runs `npm start` with the standard `createApp()` entry point. The
launcher pins DB and AI host, port, database, role, password, and SSL settings
through the ignored profile. The app uses `app_runtime` and the AI pool uses
`ai_gateway`. Backend health is at `http://127.0.0.1:18080/health`.
Sign in at `http://127.0.0.1:13000/login` using an ordinary local account.
The frontend uses real mode and forwards through `/api/backend` to the local
versioned API. Development bearer-token fallback is disabled.

Stop the application processes with Ctrl+C. To pause the selected database, use
`-Action Stop` in the matching mode. `Start` resumes the same container and volume.
Use `Status` and `Verify` after restarting. Keep the owning Compose project,
container, and volume together.

### Restricted access checks

DB-01 reused the existing grants without local corrections. Its original 34-entry ledger uses
basenames and has no SQL checksums. The numbered Git tree is identical at `c287b33`
and `1be657a`. Migration and policy publication remain separate from `app_runtime`.
Existing authority checks use statement-trigger-protected lock columns. The runtime
retains sequence usage for supported writes, including audit and the registration
queue. Official publication, scoring evidence writes, managed Requests writes and
private payload reads stay outside the runtime boundary.

After verifying the target with the launcher, run the rollback-only acceptance SQL
from the repository root. Substitute `myhcmus-f7-f10-db01-bootstrap-db-1` for the
isolated target.

```powershell
Get-Content -Raw src/db/local-foundation-runtime_test.sql |
  docker exec -i myhcmus-f7-f10-local-db-1 psql -X -v ON_ERROR_STOP=1 -U postgres -d myHCMUS
```

The [acceptance SQL](local-foundation-runtime_test.sql) checks active RLS and grants,
protected history, scoped `FOR SHARE` locks, associated sequence access, denied DML
and payload access, and AI booked-session, registration and score views. Its temporary
fixtures exercise completeness under the actual `app_runtime` role and roll back.

### Protected scoring reader contract for DB-06/DB-08

`RequestScoringContext.mayRead` and
`TrainingEvidenceOccurrence.hasCompleteOccurrenceAccess` require SELECT and
inactive RLS. A SELECT policy can expose every required row while
`row_security_active` still returns true. The current gates therefore withhold for
both complete and filtered RLS visibility. When RLS is inactive and SELECT is
granted, the gates establish query visibility and the reader still has to validate
authoritative data. Zero visible rows can represent a proven empty scope, a filtered
scope, or missing inputs.

Keep the gates in place until the replacement has the following properties:

1. Authorize the subject and operation on the same transaction used to read the
   result. Bind the read to the authenticated owner or a verified, scoped delegate
   and to the supplied term and occurrence. Validate current authority in the
   reader boundary using a trusted identity and scope source.
2. Expose an explicitly scoped projection of approved request heads, effective
   decisions, exact assignment and approval audit links, and approved scoring
   provenance. Return only the keys and facts needed for scoring. Use an
   independently authorized inventory or a narrowly permissioned database operation
   that can attest coverage within that scope. An inventory counted through the same
   possibly filtering policy cannot establish coverage. Maintain separate payload ACLs.
3. Read under the existing score reader's snapshot and on its database connection.
   For comparisons used by writers, acquire existing ordered Activity and occurrence
   locks where applicable, then obtain coverage and comparison facts in one
   post-lock statement snapshot or an equivalent transaction design. Preserve the
   shared transaction through approval, evidence, score, audit, and replay writes.
4. Compare award claims, reviewed evidence and Recognition entitlements across
   sources and all applicable terms for the authorized occurrence. Resolve aliases
   and legacy linkages before accepting emptiness or materializing credit. Withhold
   on incomplete authority, insufficient visibility, missing lineage, or unchecked
   duplicates. Return an empty result only after establishing full scope coverage and
   zero relevant records. Keep unauthorized owners' data, counts and keys out of
   both successful and withheld responses.
5. Acceptance under restricted roles must distinguish complete and partial visibility
   under active RLS, denied access, missing authoritative facts, a complete empty
   scope, and unauthorized owner/delegate access. Add cross-term duplicate,
   concurrent replay and revocation cases before activating a writer.

| Increment | Access work |
| --- | --- |
| DB-02 | Verify account permission and delegation, historical subject/faculty scope, and revocation. |
| DB-03 / DB-04 | Establish separate term/policy publication and Activity binding authority, plus authoritative required-session reads. |
| DB-05 | Authorize the historical assessment context and reviewed evidence writer, its state advances and append-only events. |
| DB-06 | Scope official history and score readers, including the protected projection above. Verify the official confirmation writer's exact locks, immutable versions, claims, receipts, notices and required sequence access when enabled. |
| DB-07 | Scope managed Requests by owner, assignment and faculty window. Authorize exact evidence revisions, staging, cleanup and retention separately from payload reads. |
| DB-08 | Apply the completeness contract to occurrence comparisons and approved scoring provenance. Review exact shared-effect grants and sequence usage alongside transactions and consumer acceptance. Function 13 dashboard and semester-summary compatibility remains S08/DB-08 work. |
| DB-09 | Reconcile and approve hosted packaging and grants separately. |

# Development seed data

## DB-02B faculty authority

The numbered chain adds `026_manager_faculty.sql` and
`027_student_semester_faculty.sql`. A current mapping can be revoked and regranted
with an incremented revision. The local publisher stores each transition and
academic correction in `AuditLog`. A certified row with a null faculty means
known absence. An absent student/semester row means unsupported history.

For the current numbered plan, migration 034
[installs or retains the local authority read boundary](migrations/034_policy_privilege_reconciliation.sql)
after both faculty migrations. The earlier DB-02B standalone access file is
retained for the historical setup. The restricted runtime can execute parameter-scoped projections.
The function owner has RLS-governed column reads and cannot log in. Neither the
runtime nor the AI role can change authority facts or read their provenance.

The controlled [FacultyAuthority service](../server/src/services/FacultyAuthority.ts)
requires the explicitly verified Student Affairs `Organization.organization_id`.
The separate [publisher](../server/src/services/FacultyAuthorityPublisher.ts) takes
an authorized publication connection and distinct operator sets for Manager
assignments and academic facts. Each command checks the actor's live Administrator
role, an explicit operator grant, a source reference, a reason and the expected
revision. Qualification of university issuers and the institutional source is a
release dependency. The migrations grant nobody `appeal.window.manage` by default.

UC-33 uses the certified disputed-semester faculty for the window, reviewer and
scoring checks. UC-26 keeps current-faculty window selection and Activity authority.
UC-25 keeps current-faculty routing, the first-submission term and Recognition
approval checks. Request assignment and reassignment use the controlled automatic
worker. Bare startup keeps the dependent providers and scoring writers gated.

## DB-03 semester and training policy

The local numbered ledger remains at 36. The shared resolver uses inclusive
Vietnam civil dates from `Semester` and distinguishes a unique match, no match,
overlap and unavailable data. Administrative lookups mark a current term only
for a unique match. A valid academic term can have no approved training policy.
For faculty authority, use the certified fact for the resolved semester.

The [controlled publisher](../server/src/services/SemesterPolicyPublisher.ts)
requires a separate publication connection, explicit operators with live
Administrator roles, and a trusted approval verifier for the exact proposal.
The database records actual publication time and the existing binding remains
immutable. The publisher and its audit entry commit together. The ordinary
configuration APIs and UI continue to manage `ScoreCriterion` and
`ScoringPolicyVersion` drafts and activation. That operation supplies a numeric
version and confers no semester-policy publication authority.

For DB-04, select the Activity's designated semester and its published
interpretation, then validate the exact criterion/version/semester tuple and a
compatible fixed occurrence rule. The base must match the rule, fit the version's
bounds and use unit weight. Both activation timestamps must be effective by
semester start. Continue using the existing evidence and interpretation paths for
reviewed points, measurements, outcomes, overrides and deferred context. Keep
historical amounts, provenance and score origins intact.

## Phase B controlled publication

[Activity policy publication](../server/src/services/ActivityPolicyPublisher.ts)
uses a separately composed connection and checks the organizer's live Activity
permission and assignment. The selected rule and its ActivityScore tuple must
match the approved semester policy.

[Activity eligibility](../server/src/services/ActivityEligibilityEvidence.ts)
uses actual completion, Confirmed registrations, session links and saved attendance.
Optional attendance counts toward the minimum. Every mandatory session must be
attended. Migration 028 stores the session flag and preserves unknown legacy
obligations. The controlled verifier still needs cutoff provenance and any
unresolved required sessions. A saved empty list can prove non-attendance.

[Semester policy publication](../server/src/services/SemesterPolicyPublisher.ts)
uses the complete institutional approval set and excludes inapplicable semester
designations. Migration 028 allows an audited initial binding for a uniquely
current semester using database time. Existing bindings stay immutable.

[Manual assessment and reviewed evidence](../server/src/services/TrainingAssessmentPublisher.ts)
uses certified semester faculty and the existing UC-22 lifecycle. The authorized
Manager's reviewed entry supplies internal provenance. Context corrections need
the current verification stamp. Numeric rule evidence, event audit and receipts
share the caller's transaction, including in UC-33.

## Phase C local configuration

From numbered release d3.2-v13 (046), normal F7/F10 uses app_runtime. The AI pool remains ai_gateway. No separate Publisher or Requests password is consumed.

| Setting | Purpose |
| --- | --- |
| PHASE_C_PUBLISHER_ENABLED | Explicit true to enable publication controls. |
| PHASE_C_REQUESTS_ENABLED | Explicit true to enable normal filing, review and routing. |
| STUDENT_AFFAIRS_OFFICE_ID | Verified active Student Affairs organization. |
| PHASE_C_APPROVED_POLICIES | Verified institutional approval JSON array; never invent approval facts. |
| D3_SCORING_SCOPE_KEY | Independently generated 32-byte hex key, identical in the database and Express environment. |

Fresh isolated launcher bootstrap generates and installs the key, and never overwrites an existing profile. Existing local/hosted deployments must use their already-provisioned key or coordinate provisioning before activating the new server. Never send key values in reports.

Hosted deployment requires Database owner review of the actual ledger/ACLs, backup, stopping old Requests/Publisher workers, applying the 043/044/045/046 hosted migrations in order, verifying private scope and then starting the new Backend. Do not run local numbered SQL or local foundation SQL on Supabase. Retire old logins only after confirming that no other database or application needs them; role retirement is cluster-wide. Rollback requires a coordinated database restore or separately reviewed forward fix, not merely restarting the old Backend.

## Administrator login

**Email: `admin@example.com`**  
**Password: `DemoPassword123!`**  
**User ID: `SEED-ADMIN` — Role: Administrator**

This active demo account has the Administrator profile and administrative permissions.

## Running the seed

Apply `schema.sql` to a PostgreSQL server, then run the activator:

```sh
cd src/db
psql -v ON_ERROR_STOP=1 -d postgres -f schema.sql
psql -d myHCMUS -f seed.sql
```

Add your connection flags (`-h`, `-p`, `-U`) as needed. `schema.sql` creates and connects to `myHCMUS`. All three subscripts are resolved relative to `seed.sql`, so the activator can also run from any working directory using its absolute path. `activities.csv` is not required at runtime.

`seed.sql` runs these three subscripts in order within one transaction:

1. `seed_lookups_and_junctions.sql` inserts lookup/reference values and defines a temporary helper containing all junction-table inserts.
2. `seed_entities.sql` creates all non-AI entity fixtures, including demo accounts, the 100 embedded original activities, schedules, registrations, participation, appeals, scores, and notifications. The activator then calls the junction helper and removes it. The helper also checks that all 45 core tables contain data and that all 100 original activities were inserted.
3. `seed_ai.sql` adds fixtures for the seven AI tables when the AI schema is installed; otherwise it skips them.

The CSV remains a source reference; changes to it must also be reflected in the embedded rows in `seed_entities.sql`. A separate completed demo activity provides coherent historical registrations, attendance, participation, recognition, appeals, and score adjustments. The 100 original activities also receive schedules, managers, eligibility, and scoring policies.

Run once against a fresh schema. The seed uses one transaction with error stopping: a conflict or invalid row rolls back the entire seed. It does not delete or overwrite existing application records. No semester or creator command-line variables are required. The seeded semester covers September 2026 through January 2027.

Demo accounts (all use `DemoPassword123!`, stored as a bcrypt hash):

| Email | Role |
| --- | --- |
| **admin@example.com** | **Administrator** |
| manager@example.com | Manager |
| student1@example.com | Student |
| student2@example.com | Student |
| student3@example.com | Student |

Evidence rows contain sample storage metadata; matching files are not uploaded. The refresh-token row is a synthetic identifier, not an issued login token. Email delivery rows are pending demo intents.

For AI table fixtures, apply `ai_schema.sql` before `seed.sql` on a server with pgvector installed. `seed_ai.sql` then supplies examples for all seven AI tables; otherwise it skips them. The AI schema supplies its own default settings, and seed permissions work with either installation order. The knowledge chunk uses a synthetic 768-dimensional embedding and is inactive; replace it through the indexing pipeline before enabling it. AI usage, requests, consent, and flags are synthetic historical fixtures.

## Numbered migrations (constitution 2.0.1, Principle VII)

Numbered schema changes live in `src/db/migrations/NNN_<feature>.sql`. Each file records its genuine execution and timestamp in the transaction that applies its changes. Fix published migrations by adding a new file.

- `sh db/migrate.sh` applies the [D3.1 local plan](migration-plan-v1.tsv), the [D3.2 extension](migration-plan-v2.tsv), the [UC-21 snapshot repair](migration-plan-v3.tsv), the [handbook policy](migration-plan-v4.tsv), its [localization](migration-plan-v5.tsv), the [AI policy binding view](migration-plan-v6.tsv), [published activity points and handbook AI knowledge](migration-plan-v7.tsv), the [confirmed-section policy check](migration-plan-v8.tsv), [private scoring reconciliation](migration-plan-v9.tsv), [backend RBAC](migration-plan-v10.tsv), [scoring activation](migration-plan-v11.tsv), [Shared Publisher](migration-plan-v12.tsv), [Shared Requests](migration-plan-v13.tsv), and the [required Topic A/B sessions update](migration-plan-v14.tsv), the [admin reference data](migration-plan-v15.tsv), [AI flag review and administration](migration-plan-v16.tsv), [student assistant lookups](migration-plan-v17.tsv), [student usage bars](migration-plan-v18.tsv) and [Activity Discovery search](migration-plan-v19.tsv) from a local socket or loopback. It uses libpq variables and `MIGRATE_DB` (default `myHCMUS`). The plans pin the source bytes with LF normalization, record release progress separately and validate the supported origin before executing pending files. Reuse the command to resume and pass `verify` to check the completed release. Hosted migrations have a separate release process.
- The plan accepts fresh installs, the 41-entry F7/F10 and 43-entry DEV baselines, and their recorded upgrades. When upgrading the earlier Shared Runtime line, the runner preserves its v6–v10 receipts as d3.2-shared-v6 through d3.2-shared-v10 and applies the missing DEV releases. Previously applied migration basenames and timestamps carry over.
- Numbered v20–v27 follow dev v19 in this order. [Trusted policy storage and binding seals](migration-plan-v20.tsv), [rule-bound evidence](migration-plan-v21.tsv), [declarative F7 effects](migration-plan-v22.tsv), [declarative Request effects](migration-plan-v23.tsv), [lifecycle](migration-plan-v24.tsv), [completion](migration-plan-v25.tsv), [verification notices](migration-plan-v26.tsv) and [cleanup barrier](migration-plan-v27.tsv). Full basenames identify the SQL even when numeric prefixes repeat. Each existing v14–v27 receipt must agree with its predecessor and have matching ledger entries dating from before or at completion. Scoring-only fork receipts v14–v23 are incompatible with this line.
- A fresh database runs `schema.sql`, `ai_schema.sql` (optional), `seed.sql`, `hub_schema.sql`, `registration_schema.sql`, `MIGRATE_STAGE=base sh db/migrate.sh`, `activity_discovery_schema.sql`, then `sh db/migrate.sh`. Both Compose initializers use the same order on an empty volume.
- For standard Compose, set distinct `F7_F10_RUNTIME_PASSWORD` and `F7_F10_AI_PASSWORD` values in the ignored `db/.env`. Set matching `DB_PASSWORD` and `AI_DB_PASSWORD` values in the ignored `server/.env`. Keep the PostgreSQL bootstrap credentials in `db/.env`. The isolated F7/F10 launcher already generates separate credentials. The fresh runtime initializer promotes the verified `009` placeholder once.
- Use `migration-plan_test.sh` only inside a disposable cluster without a network connection to other databases. The schema fixture test requires a scratch database with `schema.sql` plus migrations `001`, `019` and `033`. Neither test runs during initialization.
- The files uploaded to activities are not in the database: the server keeps them in `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY` (Compose volume `activity_attachments`). A database backup does not contain them.

For scoped workflows, provision a dedicated 32-byte hexadecimal
`D3_SCORING_SCOPE_KEY` after `035`. Run
[`configure-scoring-scope.sql`](configure-scoring-scope.sql) as the local migration
owner with the key supplied through its environment. Configure the same key
in the authenticated Express process alongside the restricted runtime and
shared runtime settings. Keep the key separate from JWT and login secrets.
The numbered release records schema readiness before these deployment
credentials are installed. The scoped workflows require the matching key.

| File | Content |
|---|---|
| `001_schema_migrations.sql` | the `schema_migrations` table |
| `002_system_admin.sql` | System Administration (spec 010), formerly `admin_schema.sql` |
| `003_activity_management.sql` | Activity Management columns, tables, indexes, permission `activity.reports.view` (spec 011), formerly `activity_schema.sql` |
| `004_activity_organization_hierarchy.sql` | `Organization.parent_organization_id`, `OrganizationMember.scope_level`, level back-fill (spec 011 D-053, D-054) |
| `005_activity_organization_parents.sql` | data: the PROVISIONAL parents of the seeded organizations (D-082) |
| `006_activity_rich_content.sql` | `Activity.description_doc` and `ActivityAnnouncement.body_doc` (JSONB, optional; the plain-text columns stay, spec 011 D-046) |
| `007_activity_attachments.sql` | table `ActivityAttachment` (file records; the bytes live in the server's storage directory, spec 011 D-050, D-051) |
| `008_calendar_participation_windows.sql` | stores confirmed registration-owned calendar intervals (UC-15/16) |
| `008_function7_legacy_permission_ceiling.sql` | prepares the approved Student ceiling before 008 copies legacy E2 role defaults on upgrade |
| `008_notification_management.sql` | adds notification event and target metadata (UC-17) |
| `008_permission_model.sql` | installs role ceilings, account sets, guards and the initial copy of role defaults, including `administrators.manage` (UC-29) |
| `008_semester_quarter_labels.sql` | replaces seed activities and FK-dependent records with 14 adapted policy examples and six mock activities; stores start-date quarter codes |
| `009_account_function7_access.sql` | registers Student-owned read codes, defaults and first-time account grants before legacy 009 |
| `009_ai_registration_activity_id.sql` | appends the activity identifier to the AI registration view |
| `009_function7_previews.sql` | extends the import resource discriminator and provisions Student-owned read defaults |
| `009_notification_attempt_timestamp.sql` | records delivery attempts and retry lease metadata |
| `010_function7_attendance.sql` | adds a revision for stale attendance preview detection |
| `011_function7_verification.sql` | adds nullable participation invalidation metadata |
| `012_ai_policy_knowledge.sql` | table `TrainingPolicySectionText` (title, summary, keywords of the 29 policy sections), view `ai_training_section_v`, and `INSERT`/`UPDATE` on `AiKnowledgeChunk` for `ai_gateway` so the server can index the policy for the AI assistant (spec 019). Supabase copy: `supabase/migrations/20261207090000_ai_policy_knowledge.sql`. Re-running `ai_schema.sql` revokes these grants: run `psql -f migrations/012_ai_policy_knowledge.sql` again afterwards |
| `012_function7_attendance_lists.sql` | adds list and attendee membership tables, isolated list previews and audit indexes. Preserves all legacy evidence and begins with no saved lists |
| `013_function7_participation_versions.sql` | adds immutable activity-scoped Participation List versions with confirmation audit references, predecessor ordering and reproducible evidence snapshots. Applies after 012 and starts with empty version storage |
| `014_function7_activity_award_claims.sql` | adds immutable student/activity award claims and quarantines established duplicate Participation-backed awards without changing score or participation rows. Applies after 013. Shared writer activation and runtime grants require coordinated Requests rollout |
| `015_function7_participation_replays.sql` | adds immutable, actor-scoped confirmation request receipts referencing committed official versions, including unchanged confirmations. Applies after 014 and starts empty |
| `016_function7_verification_notices.sql` | adds one durable marker per audited completion and notice kind. Each marker references the existing Notification and commits with its pending email intent. Applies after 015 and starts empty. The shared runner and deployment grants remain owner-gated |
| `017_function7_official_ai_readers.sql` | uses confirmed session evidence and excludes only proven invalidated participation credit. Retains the upstream final `activity_id` view column |
| `018_function7_ai_registration_upgrade.sql` | restores official registration evidence when upstream 009 followed an already recorded local E2 017 |

The runner follows the versioned plan and records each complete basename in the transaction that applies the SQL. Shared numeric prefixes are intentional. Keep previously recorded basenames, especially the seed-replacement 008. The standard seeded Docker flow applies 001–007, the discovery schema and the remaining planned migrations. The combined AI lookup migration requires the baseline AI schema. Use a disposable database for fresh setup, and run schema fixtures serially because migration 002 checks catalogs across schemas.

The original hosted SQL rehearsal applied the 30 then-active timestamped files first, then the Function 7 compatibility catalogue before the original 009 and its 010?016 prerequisites in numbered order. The pending catalogue and AI reader SQL stays in `supabase/pending/`. Migration 018 is useful for a pre-merge E2 AI reader upgraded in the opposite order. Runtime grants and RLS for the Function 7 relations require separate target approval. [M2/M3 acceptance](../specs/016-participation-training-scores/pr-notes.md#m2m3-isolated-dev-integration)

### Admin reference data (D3.2-v15, specs/020-admin-reference-data)

Migrations 047-051 are release `d3.2-v15` (extension phase). They are additive: no existing column or row is removed,
`"Semester"` and every `semester_id` stay as they are, and `"Department"` / `"Club"` are not changed.

| File | Content |
|---|---|
| `047_reference_programs_calendars.sql` | `Program`, `AcademicYear`, `TermCalendar`, `Term`, `ProgramCalendar`, `ActivityEligibleProgram`, nullable `Student.program_id`; deferred calendar rules (terms inside their year, regular terms never overlap, at most 3 regular and 1 summer term); permission `reference.manage` for administrators |
| `048_reference_locations.sql` | `Campus`, `Building`, `Room`, nullable `ActivitySchedule.room_id` (`location` stays required: the composed label or the legacy text) |
| `049_reference_organizations.sql` | `Organization.code`, `name_vi`, `name_en`, `faculty_id` (unique, faculty organizations only), `version`, `created_at`, `updated_at`, `updated_by`; the type CHECK keeps the four legacy types and adds `office`, `union`, `association`, `center`, `external`; cycle and depth (at most 4 levels) rule |
| `050_reference_seed.sql` | data: the 7 programs, academic years 2024-2025 to 2026-2027, 8 calendars (DA_CNTT_2526 is a draft) and their terms from the student handbooks, CV 821/KHTN-ĐT and the CTĐA plan, the program ↔ calendar mappings (Khoa CNTT override for its đề án programs from 2025-2026), both campuses with their official addresses and coordinates, and only the buildings and rooms the data names (DH, A01, B02) |
| `051_reference_backfill.sql` | data: organization names, codes and faculty links (matched by the current name), faculty organizations for faculties without one, the offices and centres of the brief, session location → room (functions `reference_fold`, `reference_match_room`), the activity ↔ term report, the program TT for seed and demo students only; every outcome is written to `"ReferenceMigrationReport"` (owner-only) and printed as NOTICE lines |

Every new table gets `GRANT … TO app_runtime`, RLS and the policy `app_runtime_full_access` inside its migration, and the
Supabase browser roles lose their default privileges, so the hosted companions (`supabase/migrations/20261220100000_047_…`
to `…100400_051_…`) are byte-identical copies (checked by `server/tests/unit/NumberedMigrationPlan.test.ts`).

- Apply locally: `sh db/migrate.sh` (an existing database at d3.2-v14 upgrades in place). Check: `sh db/migrate.sh verify`
  and `psql … -f db/reference_data_test.sql` (rollback-only rules, seed and backfill checks).
- Read the report: `SELECT kind, outcome, source, target, note FROM "ReferenceMigrationReport" ORDER BY kind, outcome;`
- Roll back (local only, reviewed, not in any plan): `psql … -f db/rollback/011_admin_reference_data_rollback.sql`. It
  refuses to run once anything outside the reference data depends on it. Hosted: restore or a reviewed forward fix.
- Hosted: the database owner applies the five companions after 046, in order, after a backup, then runs
  `reference_data_test.sql` against it. Do not run the local numbered plan on Supabase.

### AI flag review and administration (D3.2-v16, specs/005-ai-assistant-safety)

Migration `052_ai_flag_history.sql` is release `d3.2-v16` (extension phase). It adds `AiFlag.redacted_history` (at most
20 redacted turns) and lets `app_runtime` read the review queue, record a review (status and reviewer columns only) and
delete expired flags, with read access to `AiRequestLog` and `AiToolCall`. `ai_gateway` keeps INSERT only on `AiFlag`.
A database without the AI schema records the migration and changes nothing. The hosted companion
`supabase/migrations/20261222100000_052_ai_flag_history.sql` adds the matching RLS policies.

Migration `053_ai_admin_monitoring.sql`, in the same release, adds `AiUserQuota.pause_cleared_at` (flags before it no
longer count toward a pause) and lets `app_runtime` change per-user limits (`AiUserQuota` SELECT, INSERT, UPDATE), read
the usage bars (`AiUsageWindow` SELECT) and change `ai.*` settings (`SystemSetting` INSERT, UPDATE). Hosted companion:
`supabase/migrations/20261222110000_053_ai_admin_monitoring.sql`.

- Apply locally: `sh db/migrate.sh` (an existing database at d3.2-v15 upgrades in place). Check: `sh db/migrate.sh verify`.

### Student assistant lookups (D3.2-v17, specs/005 FR-010, FR-013)

Migration `054_ai_student_lookups.sql` adds two narrow read-only views for `ai_gateway`: `ai_my_participation_v`
(the student's verified or invalidated participations, with activity title and category) and `ai_my_request_v` (kind,
status, semester, activity and dates of the student's own requests). They hold no free text (claims, reasons, evidence)
and no other person's ids or names; the assistant's repository always filters by the verified user id. A database
without the AI schema, or without the source tables, records the migration and changes nothing for the missing part.
Hosted companion: `supabase/migrations/20261222120000_054_ai_student_lookups.sql`.

- Apply locally: `sh db/migrate.sh` (an existing database at d3.2-v16 upgrades in place). Check: `sh db/migrate.sh verify`.

### Student usage bars (D3.2-v18, specs/005 FR-018)

Migration `055_ai_student_limits.sql` raises the default student bars to 200,000 units per 5 hours and 1,000,000 per
week (a question with lookups costs about 14,000 units, so 40,000 allowed about 3). Only `SystemSetting` rows that still
hold the old defaults (40000 and 200000) change; a value an administrator chose is kept. Per-user limits in
`AiUserQuota` (for example the demo row `seed_ai.sql` gives `SEED-STUDENT-1`) and the manager and administrator limits
are not touched. Hosted companion: `supabase/migrations/20261222130000_055_ai_student_limits.sql`.

- Apply locally: `sh db/migrate.sh` (an existing database at d3.2-v17 upgrades in place). Check: `sh db/migrate.sh verify`.

### Activity Discovery search (D3.2-v19, #186)

Migration `056_activity_discovery_fold.sql` adds `discovery_fold(text)`, an immutable function that lowercases text and
folds Vietnamese diacritics, so the discovery search matches "ngay hoi" to "Ngày hội". It grants `EXECUTE` to
`app_runtime` when that role exists. The hosted database already has the function from
`supabase/migrations/20261202103100_activity_discovery_details.sql`, so there is no new hosted companion.

- Apply locally: `sh db/migrate.sh` (an existing database at d3.2-v18 upgrades in place). Check: `sh db/migrate.sh verify`.

### Function 10 Requests preflight

Increment B uses `023_function10_requests.sql` for authorized disposable development. The collision check found no previous 023 in the integration tree, other local worktrees or cached `origin/dev` migration inventory. The existing 29 numbered SQL files through 022 are preserved. Shared reservation, order, packaging and grants still require Database approval and the managed-target ledger. The local migration enables RLS on the additive relations and installs no runtime policies or grants. The active hosted equivalent is `20261213001900_023_function10_requests.sql`. [Local migration](migrations/023_function10_requests.sql) · [Increment A notes](../specs/018-requests-system/pr-notes.md#t002--additive-schema-preflight) · [Increment B notes](../specs/018-requests-system/pr-notes.md#increment-b--2026-12-07)

| Track | Ordered prerequisites and evidence |
| --- | --- |
| Numbered | Use the baseline and discovery initialization order above, including the AI schema where the 009/017/018 view prerequisites are used. Retain the account catalogue and notification migrations. Preserve 012 attendance lists → 013 official versions → 014 award claims → 015 confirmation replays → 016 verification notices → 017/018 AI compatibility. Then use 019 policy schema/metadata, 020 immutable semester bindings, 021 review/state/event lifecycle, and 022 Activity policy and score-rule links, in that order. [Runner](migrate.sh) · [Function 7 final ledger evidence](../specs/016-participation-training-scores/pr-notes.md#i-final-integration-checkpoint) |
| Hosted | Use the active timestamped Function 7 chain, including 012 attendance lists, 013 official versions, 014 award claims, and 017/018 AI readers, then 019–022 and 023 Requests. The original rehearsal used the pending compatibility files where active counterparts were absent. For a previously staged target, reconcile the ledger before selecting an equivalent for each logical migration. [Active migrations](../supabase/migrations) · [Pending migrations](../supabase/pending) |

Function 7's disposable final rehearsal initialized 29 numbered files, applied zero on ledger replay and verified one ledger entry each for 020–022 on both tracks. Hosted policy metadata has RLS and `app_runtime` SELECT. Reused hosted-style evidence shows missing runtime SELECT on official versions, award claims and verification notices under the active baseline, denied default rule-link writes, and denied anonymous evidence reads. For the managed target, obtain ledger and relation ownership, RLS policies, schema and per-table/column/sequence privileges, including the narrow privileges required for row locking. Verify with the intended restricted role before activating affected operations. [Hosted policy grants](../supabase/migrations/20261205180400_training_policy_sections.sql) · [Restricted rehearsal](../specs/016-participation-training-scores/pr-notes.md#m2m3-isolated-dev-integration)

The local managed tables can reference genuine legacy anchors without changing them. The local workflow exercises unanchored requests, including the independent UC-33 identity. Database must approve the managed head, compatible projections and separate UC-33 identity for shared use. Migration 014 requires an approved matching legacy Appeal for an internal award. Migration 022 limits its rule link to a participation-origin claim. The internal Appeal mapping and effect lineage remain blocked.

### Permissions since 008

- `RoleAllowedPermission` is the allowed set of a role (changed only by a migration), `RolePermission` its default for new accounts, `UserPermission` the set of one account. Authorization reads only the account set.
- A migration that adds a permission must add it to the allowed set, the default, the accounts that need it, and the list in `apply_permission_catalogue()`; a grant in `RolePermission` alone reaches new accounts only, and is refused without an allowed row.
- The code of a permission cannot be changed. Running `activity_discovery_schema.sql` again after 008 is therefore refused.
- The upstream catalogue can bootstrap after seeding via `SELECT apply_permission_catalogue();`. For Function 7, install the Student role before the numbered 009 catalogue as the standard seeded Docker and hosted SQL paths do. An alternative seed-after-009 rollout needs an explicit, reviewed grant plan for the two owned-read codes. Readers deny access without the live account grant and ceiling.
- The first holder of `administrators.manage` is `SEED-ADMIN`; elsewhere set `PGOPTIONS="-c myhcmus.bootstrap_admin=<user_id>"`.
- Check script: `permission_model_test.sql` (scratch database, rolls back).

The files `admin_schema.sql` and `activity_schema.sql` no longer exist: their content moved into 002 and 003 with the same effect (only the header comments, two "run this migration first" messages and the `schema_migrations` insert were added).

## Admin schema (System Administration)

Migration `migrations/002_system_admin.sql` (formerly `admin_schema.sql`) adds what the administrator area needs (spec `src/specs/010-system-admin`). It is additive and safe to run more than once. Run it through `migrate.sh` (see "Numbered migrations" above).

It stops before changing anything if an account has more than one role, two category names differ only by case or spaces, or two policy versions share criterion, semester and activation time. What it adds:

- `version` (default 1) on `"User"`, `"Role"`, `"ActivityCategory"`, `"ScoreCriterion"` and `"ScoringPolicyVersion"`, used for `ETag` / `If-Match`.
- `"User".must_change_password`, `"ActivityCategory".is_active` and an identity on `"ActivityCategory".category_id`, `"ScoringPolicyVersion".activated_at` (NULL means draft; existing seeded versions are marked activated once, when the column is created).
- Unique indexes: one role per account (`"UserRole"(user_id)`), category names ignoring case and spaces, and one policy version per criterion, semester and activation time.
- Table `"ImportSession"` for the two-step CSV/XLSX import.
- A trigger that rejects `UPDATE` and `DELETE` on `"AuditLog"`.
- Permissions `users.manage` (920), `roles.manage` (921) and `audit.read` (922). The administrator role gets these three plus the existing `criteria.manage` and `reports.view`; no other role gets them.

`admin_schema_test.sql` checks these rules. Run it on a scratch database that has migrations 001 and 002 only (after 003 the `ImportSession` resource check accepts `activities`, which the test expects to be refused). It is never run by Docker.

## Activity schema (Activity Management)

Migration `migrations/003_activity_management.sql` (formerly `activity_schema.sql`) adds what the manager's activity area needs (spec `src/specs/011-activity-management`). It is additive and safe to run more than once, and runs after migration 002.

It stops before changing anything if `"ImportSession"` does not exist, an activity has a non-positive capacity, or a person has two notifications for one announcement. What it adds:

- `"Activity"`: `second_semester_id`, `scoring_semester_id` (backfilled from `semester_id`), `topic` (`a`, `b`, `neither`), `cancellation_deadline` (backfilled: 72 hours before the first session), `waitlist_enabled`, `min_attended_sessions`, `version` (for `ETag` / `If-Match`) and `updated_at`. `capacity` may now be NULL, which means unlimited; code that reads `capacity` must treat NULL as unlimited.
- `"ActivitySchedule"`: `access_mode` (`online`, `offline`, `hybrid`), `access_link`, optional `capacity`; `location` may be NULL for online sessions.
- Table `"ActivityEligibleYear"` (enrollment years; no rows means every year). `"ActivityEligibility"` (faculties) is unchanged.
- A unique index so a person gets one notification per announcement, and indexes for the reports and the announcement list.
- The `"ImportSession"` resource check also accepts `activities` (manager activity import; the administration code does not use it).
- Permission `activity.reports.view`, granted to the manager role only (the id is the next free one). `reports.view` stays administrator-only.

`activity_schema_test.sql` checks these rules (including migrations 004 and 005) and ends with `ROLLBACK`. Run it on a development database only (it is never run by Docker).

## Notification schema (UC-17)

Migration `migrations/008_notification_management.sql` adds UC-17 inbox targeting and event deduplication:

- `Notification.event_key` and a unique partial index on `(recipient_user_id, event_key)` prevent repeat or retry processing from creating duplicate recipient notifications.
- `Notification.target_type` is restricted to activity, registration, waiting list, request, appeal, participation verification or announcement targets.
- `Notification.target_id` identifies the authorized related status/context.
- Recipient-created and recipient-unread indexes support paginated inbox reads.

Run migrations in name order through `migrate.sh`; migration 008 must run after 007.

Migration `migrations/009_notification_attempt_timestamp.sql` adds the latest
email-attempt timestamp and a time-limited claim token to the delivery outbox.
The claim fields let multiple worker instances safely process retries without
sending the same attempt twice. Run migration 009 after 008 with the same
`migrate.sh` workflow before deploying the notification delivery worker.

## Lookup table values

The following tables list every lookup/reference row supplied by `seed_lookups_and_junctions.sql`. Identity IDs are shown for a fresh schema; PostgreSQL assigns them, and the seed resolves references by code or name. Empty optional values are shown as `—`. `seed time` means the transaction timestamp. Existing permission and appeal-status rows are preserved on conflict, so their descriptions/names can differ if previously populated.

### `Role`

| `role_id` | `code` | `name` | `description` |
| --- | --- | --- | --- |
| 1 | student | Student | — |
| 2 | manager | Manager | — |
| 3 | administrator | Administrator | — |

### `Permission`

| `permission_id` | `code` | `description` |
| --- | --- | --- |
| 1 | registration.create | Register for activities |
| 2 | registration.review | Review registrations |
| 3 | activity.manage | Manage assigned activities |
| 4 | attendance.record | Record attendance |
| 5 | score.submit | Award training scores |
| 6 | score.adjust | Adjust training scores |
| 7 | appeal.submit | Submit requests and appeals |
| 8 | appeal.review | Review assigned appeals |
| 9 | criteria.manage | Manage scoring criteria |
| 10 | reports.view | View administrative reports |
| 900 | ai.chat | Use the AI assistant |
| 901 | ai.chat.manager_tools | Use event-planning tools |
| 902 | ai.usage.read | View AI usage |
| 903 | ai.flags.review | Review AI flags |
| 904 | ai.settings.manage | Manage AI settings |
| 905 | ai.knowledge.manage | Manage AI knowledge |

### `Faculty`

| `faculty_id` | `code` | `name` |
| --- | --- | --- |
| SEED-FAC-IT | IT | Faculty of Information Technology |
| SEED-FAC-MCS | MCS | Faculty of Mathematics and Computer Science |

### `Major`

| `major_id` | `faculty_id` | `name` |
| --- | --- | --- |
| SEED-MAJ-CS | SEED-FAC-MCS | Computer Science |
| SEED-MAJ-SE | SEED-FAC-IT | Software Engineering |

### `Department`

| `department_id` | `code` | `name` |
| --- | --- | --- |
| SEED-DEP-AFFAIRS | AFFAIRS | Student Affairs Office |
| SEED-DEP-CAREER | CAREER | Career Services Center |

### `Club`

| `club_id` | `code` | `name` |
| --- | --- | --- |
| SEED-CLUB-1 | CLUB-1 | Academic Skills Club |
| SEED-CLUB-10 | CLUB-10 | Robotics and AI Club |
| SEED-CLUB-11 | CLUB-11 | Student Union |
| SEED-CLUB-12 | CLUB-12 | Student Volunteer Network |
| SEED-CLUB-13 | CLUB-13 | University Sports Club |
| SEED-CLUB-2 | CLUB-2 | Arts and Culture Club |
| SEED-CLUB-3 | CLUB-3 | Business and Economics Club |
| SEED-CLUB-4 | CLUB-4 | Computer Science Club |
| SEED-CLUB-5 | CLUB-5 | English Speaking Club |
| SEED-CLUB-6 | CLUB-6 | Environmental Research Group |
| SEED-CLUB-7 | CLUB-7 | Green Campus Club |
| SEED-CLUB-8 | CLUB-8 | International Student Club |
| SEED-CLUB-9 | CLUB-9 | Photography Club |

### `Organization`

| `organization_id` | `name` | `type` | `is_active` |
| --- | --- | --- | --- |
| 1 | Academic Skills Club | club | true |
| 2 | Arts and Culture Club | club | true |
| 3 | Business and Economics Club | club | true |
| 4 | Career Services Center | department | true |
| 5 | Computer Science Club | club | true |
| 6 | English Speaking Club | club | true |
| 7 | Environmental Research Group | club | true |
| 8 | Faculty of Mathematics and Computer Science | faculty | true |
| 9 | Green Campus Club | club | true |
| 10 | International Student Club | club | true |
| 11 | Photography Club | club | true |
| 12 | Robotics and AI Club | club | true |
| 13 | Student Affairs Office | student_affairs_office | true |
| 14 | Student Union | club | true |
| 15 | Student Volunteer Network | club | true |
| 16 | University Sports Club | club | true |

### `ActivityCategory`

| `category_id` | `name` | `description` |
| --- | --- | --- |
| 1 | Academic Workshop | Activities in the academic workshop category. |
| 2 | Arts and Creativity | Activities in the arts and creativity category. |
| 3 | Career Development | Activities in the career development category. |
| 4 | Community Service | Activities in the community service category. |
| 5 | Cultural Event | Activities in the cultural event category. |
| 6 | Environmental Sustainability | Activities in the environmental sustainability category. |
| 7 | Health and Wellbeing | Activities in the health and wellbeing category. |
| 8 | Leadership and Personal Development | Activities in the leadership and personal development category. |
| 9 | Sports and Recreation | Activities in the sports and recreation category. |
| 10 | Technology and Innovation | Activities in the technology and innovation category. |

### `AppealStatus`

| `appeal_status_id` | `code` | `name` |
| --- | --- | --- |
| 1 | pending_assignment | Pending Assignment |
| 2 | pending_review | Pending Review |
| 3 | under_review | Under Review |
| 4 | additional_information_required | Additional Information Required |
| 5 | approved | Approved |
| 6 | rejected | Rejected |
| 7 | withdrawn | Withdrawn |

### `Semester`

| `semester_id` | `quarter_academic_year` | `starts_at` | `ends_at` |
| --- | --- | --- | --- |
| 20261 | 12026  | 2026-09-01 | 2027-01-31 |

### `ScoreCriterion`

| `criterion_id` | `code` | `name` | `description` | `is_active` |
| --- | --- | --- | --- | --- |
| 1 | SEED-COMMUNITY | Community engagement | Demo community-service scoring criterion. | true |
| 2 | SEED-ACADEMIC | Academic development | Demo academic-development scoring criterion. | true |

### `ScoringPolicyVersion`

| `policy_version_id` | `criterion_id` | `semester_id` | `activation_at` | `weight` | `min_points` | `max_points` | `semester_cap` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 | 20261 | 2026-09-01T00:00:00+07:00 | 1.0 | 0.0 | 10.0 | 30.0 |
| 2 | 2 | 20261 | 2026-09-01T00:00:00+07:00 | 1.0 | 0.0 | 10.0 | 30.0 |

### `ServiceLink`

| `service_id` | `name` | `url` | `description` | `display_order` | `is_active` |
| --- | --- | --- | --- | --- | --- |
| 1 | HCMUS | https://hcmus.edu.vn | University website | 1 | true |
| 2 | Student Portal | https://portal.hcmus.edu.vn | Student academic services | 2 | true |

### `SystemSetting`

| `setting_key` | `setting_value` | `updated_by_user_id` | `updated_at` |
| --- | --- | --- | --- |
| app.name | myHCMUS | SEED-ADMIN | 2026-09-01T08:00:00+07:00 |
| seed.dataset_version | 2026-11-v1 | SEED-ADMIN | seed time |
| semester.current_id | 20261 | SEED-ADMIN | 2026-09-01T08:00:00+07:00 |

### Optional AI settings in `SystemSetting`

When `ai_schema.sql` is applied, it also adds these defaults with no updater user; `updated_at` defaults to that schema transaction's time. They are defined by `ai_schema.sql`, rather than the development seed, and existing values are preserved.

| `setting_key` | `setting_value` |
| --- | --- |
| ai.enabled | true |
| ai.monthly_budget_usd | 5.00 |
| ai.budget_alert_percent | 80 |
| ai.limit.5h.student | 200000 |
| ai.limit.week.student | 1000000 |
| ai.limit.5h.manager | 80000 |
| ai.limit.week.manager | 400000 |
| ai.limit.min_units | 500 |
| ai.limit.project_rpm | 8 |
| ai.limit.project_rpd | 200 |
| ai.model.chat | gemini-2.5-flash |
| ai.model.classifier | gemini-2.5-flash-lite |
| ai.model.embedding | gemini-embedding-001 |
| ai.price.gemini-2.5-flash | {"in_per_1m": 0.30, "out_per_1m": 2.50} |
| ai.price.gemini-2.5-flash-lite | {"in_per_1m": 0.10, "out_per_1m": 0.40} |
| ai.notice.version | 1 |

## Junction table fixtures

All non-AI junction inserts live in `seed_lookups_and_junctions.sql`. Its temporary helper runs after the entity inserts so all referenced rows exist. It also links the three base system settings to `SEED-ADMIN` as their updater.

| Table | Rows | Seeded relationships |
| --- | --- | --- |
| `RolePermission` | 17 | Student: `registration.create`, `appeal.submit`, `ai.chat`. Manager: `registration.review`, `activity.manage`, `attendance.record`, `score.submit`, `score.adjust`, `appeal.review`, `ai.chat`, `ai.chat.manager_tools`. Administrator: `criteria.manage`, `reports.view`, `ai.usage.read`, `ai.flags.review`, `ai.settings.manage`, `ai.knowledge.manage`. |
| `UserRole` | 5 | Admin → administrator; manager → manager; three students → student. Granted by `SEED-ADMIN`. |
| `OrganizationMember` | 16 | `SEED-MANAGER` coordinates every seeded organization from September 1, 2026, with no end date. |
| `UserInterest` | 6 | Every seeded student has interests in Academic Workshop and Community Service. |
| `ActivityManage` | 101 | `SEED-MANAGER` manages every seeded activity. |
| `ActivityEligibility` | 202 | Both seeded faculties are eligible for every seeded activity. |
| `ActivityScore` | 101 | Every activity offers 5 base points under the `SEED-COMMUNITY` semester policy. |
| `ActivityFollow` | 6 | Every seeded student follows `ACT001` and `ACT008`. |
| `Attendance` | 2 | For the completed demo activity, student 1 attended and student 2 was absent. |
| `RequestAssignment` | 3 | All three seeded appeals are assigned to `SEED-MANAGER` by `SEED-ADMIN`; reviewed assignments are closed and the participation correction remains open. |

AI associations, including `AiConsent` and `AiUsageWindow`, remain with all other AI data in `seed_ai.sql`.

### Organization hierarchy and scope level (spec 011, D-053, D-054, D-082)

Migrations 004 and 005 add `Organization.parent_organization_id` (nullable, no self-parent), `OrganizationMember.scope_level` (`club`, `faculty`, `office`; NULL grants no management scope), an index on the parent, a back-fill of the scope level for active manager memberships from the organization type, and the parents of the seeded organizations (a PROVISIONAL mapping matched by name, only where no parent is set). Re-running them never overwrites a parent that was changed later. `activity_schema_test.sql` check 7 covers all of this.

## Activity Discovery schema alignment

Run the Activity Management schema from Functional Group 11 after `registration_schema.sql` when that feature is present, then run `activity_discovery_schema.sql`. Discovery keeps its legacy conversion in a separate idempotent migration; it normalizes topics, moves year eligibility into `ActivityEligibleYear`, and consolidates session access and minimum-attendance fields. Conflicting or open-ended year ranges stop with a clear error before legacy columns are removed. Supabase history: `20261202103200_activity_discovery_group11_alignment.sql` follows the two previously applied detail migrations. The schema reference fetched for this reconciliation is `origin/feat/activity-management` at `4bcd8c61e3a2d6578404f6906e172903cba6907d`.


### Supabase migration order after deploy merge

Deploy's applied versions are `20261130074049_initial_schema`, `20261130080000_service_hub`, `20261130090000_ai_assistant`, and `20261201000000_app_runtime_access`. Activity feature migrations follow in order: `20261202103000_activity_registration_details`, `20261202103100_activity_discovery_details`, `20261202103200_activity_discovery_group11_alignment`, and `20261202103300_activity_eligible_year_runtime_access`. Do not edit or reorder migrations already applied to the hosted database.

The active Function 7 migrations for semester policy (020), Activity bindings
(022), and participation invalidation (011), together with the earlier Activity section
columns, precede 20261213120000. The access/scoring chain through 038 precedes
20261214090000 (Discovery points) and 20261214090100 (AI handbook knowledge).
Hosted backend RBAC 043 → scoring activation 044 → Shared Publisher 045 → Shared Requests 046 follows those files. Hosted 046 includes its own reviewed-evidence lock policy. On a fresh hosted track, timestamp order then puts the four `20261217150[2-5]00` scoring companions before the `20261220` Topic A/B and reference-data releases. The scoring companions require 046 and each preceding scoring companion. The reference-data chain requires Topic A/B to precede reference 047–051 in the dev release sequence. Hosted targets already at dev v15 require an owner-reviewed application of the older-timestamp scoring companions, with target ledger checks and a rehearsal on a disposable hosted-shaped restore. Use the hosted release mechanism to record genuine application. Check the earlier AI dependencies as part of that review.

### Activity replacement in migration 008

`supabase/migrations/20261204120000_db_008_semester_quarter_labels.sql` mirrors
`db/migrations/008_semester_quarter_labels.sql`. This is a destructive demo-data reset:
it deletes every existing activity and recursively deletes referencing database rows
using the database's actual foreign keys (including composite registration/session keys).
Accounts, unrelated requests/scores, lookup IDs, and table definitions are preserved.
External attachment/evidence files are outside PostgreSQL and require separate storage cleanup.

The replacement contains the 14 examples in `docs/assets/training-score-policy.md`
(from the accompanying JSON) plus six original mock activities. All 20 are explicitly
labelled mock fixtures, published, assigned a manager, and have a two-hour offline
session with open registration. Sessions occur 8–27 days after application. Dates,
locations, capacities, and registration windows are illustrative; official A/B credit
and numeric score awards are not asserted. Each session must fit an existing semester;
missing active lookups or semester coverage abort and roll back the transaction.

The same transaction stores each semester's start-date quarter as `QnYYYY` in the
existing `CHAR(6)` field; the client renders `Qn/YYYY`. The migration history guard
prevents a direct rerun from deleting registrations made after the initial reset.
Do not apply both copies separately as distinct logical migrations.
