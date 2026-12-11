# DB Schema Test Review & Coverage (`001`, `002`, `003`)

- **Specs Covered**:
  - `src/specs/001-resolve-business-gaps/` (documentation-only gap closure DB-01–DB-18 in `docs/analysis-and-design/db/business-requirement.md`)
  - `src/specs/002-align-business-schema/` (initial 27-table `src/db/schema.sql` & original 53-case `src/db/schema_constraints_test.sql`)
  - `src/specs/003-align-updated-schema/` (45-table alignment in `src/db/schema.sql` preserving `RefreshToken`)
- **Group**: `db-schema`
- **Target Branch Baseline**: `origin/dev` (`6cf8657`)

---

## 1. Provenance & How Tests Run

### Git Provenance
| Spec / Follow-on | Key Commits | Scope & Test Impact |
| --- | --- | --- |
| `002-align-business-schema` | `7e6229c`, `1466d5e`, `f5546a3`, `ef022a7`, `22ffd33` | Created 27-table `src/db/schema.sql` and initial `src/db/schema_constraints_test.sql` (53 `expect_sqlstate` cases). |
| `001-resolve-business-gaps` | `2110dec` | Documentation-only amendment (`FR-001`, `FR-008`); 0 automated tests created. |
| `003-align-updated-schema` | `e403214` | Upgraded `src/db/schema.sql` to 45 tables (`UserRole`, `Student`/`Manager`/`Administrator`, `Organization`, `ScoringPolicyVersion`, `NotificationDelivery`, `RequestAssignment`/`RequestRevision`); `FR-001` prohibited editing test files, leaving `schema_constraints_test.sql` stale. |
| Post-003 tweaks | `ae003e7`, `80322e9`, `3f1d3ff` | Replaced `"User".status` with nullable `"User".is_active`, dropped composite FKs on `"Student"`. |
| `005-core-constraint-test` | `0c15913` | Rewrote `src/db/schema_constraints_test.sql` for 45 tables with 72 `expect_sqlstate` assertions. |
| Policy bootstrap include | `5cc4655` | Appended `\ir migrations/001_schema_migrations.sql`, `009_training_policy_runtime_role.sql`, `010_training_policy_sections.sql` to `src/db/schema.sql` (**45 -> 52 tables**), without updating `schema_constraints_test.sql`. |
| Secondary schemas & migrations | `001`–`025` | Added `ai_schema.sql`, `hub_schema.sql`, `registration_schema.sql`, `activity_discovery_schema.sql`, 41 migrations, 5 specialized `*_test.sql` scripts, and `src/server/tests/` PG suites. |

### Test Execution Commands
- **SQL constraint tests** (run manually against a scratch PostgreSQL instance; wrapped in `BEGIN; ... ROLLBACK;`):
  ```sh
  psql -X -v ON_ERROR_STOP=1 -d postgres -f src/db/schema.sql
  psql -X -v ON_ERROR_STOP=1 -d myHCMUS -f src/db/schema_constraints_test.sql
  ```
- **Server pure-unit & fake-backed tests** (`src/server/package.json` uses `node --test`; run via `tsx --test` when Node 22 encounters TypeScript parameter/type syntax in imported modules):
  ```sh
  cd src/server && npx tsx --test tests/unit/DbSchemaContract.test.ts tests/unit/DbConnection.test.ts
  ```
- **Server PostgreSQL integration tests**: Auto-skip unless explicit disposable DB env vars (`FUNCTION7_TEST_DATABASE_URL`, `REQUESTS_TEST_DATABASE_URL`, `DISCOVERY_TEST_DATABASE_URL`, `POLICY_TEST_DATABASE_URL`, etc.) are set.

---

## 2. Inventory of Previously Generated Specs & Tests

### 2.1 Spec Verification Scenarios (`001`, `002`, `003`)
| Spec | Artifact & Section | What Each Scenario Validates |
| --- | --- | --- |
| `001` | `spec.md` US1 AC1–AC3, SC-001–SC-004; `quickstart.md` | Manual verification that DB-01–DB-18 are resolved in `business-requirement.md` preserving original headings/hierarchy, marking provisional assumptions, with zero active contradictions or code/test edits. |
| `001` | `checklists/domain-rules.md` (`CHK001`–`CHK012`) | Requirements-quality audit of entity, cardinality, terminal-state, and role-separation rules. |
| `002` | `spec.md` US1–US3, SC-001–SC-004; `quickstart.md` (Cases `01`–`20`) | Initial 27-table verification: valid record insertion for every table, 20-case peer review classification, cross-record rule ownership (`contracts/schema-contract.md`, `entity-audit.md`). |
| `002` | `checklists/schema.md` (`CHK001`–`CHK030`) | Schema rule completeness checklist (FR-001–FR-012, boundary checks, FK/UK checks). |
| `003` | `spec.md` US1–US3, SC-001–SC-005; `quickstart.md` | 45-table alignment checks: coexisting `student` + `manager` roles without inheritance; repeat `Registration` after `cancelled`/`rejected` vs unique active attempt; cross-activity `Attendance` rejection; missing-score `Appeal` with `NULL` `score_id`; 1:1 `ScoreAdjustment` ↔ `ScoreChange`; durable `NotificationDelivery` retry/exhaustion without duplicate `(notification_id, channel)`; `AuditLog` attributes; byte-for-byte unchanged `RefreshToken`. |

### 2.2 `src/db/schema_constraints_test.sql` (Previously Generated 45-Table Baseline)
- **Table inventory (`L23–L60`)**: Asserts `pg_tables (schemaname='public')` matches the hardcoded `expected_tables` array (previously 45 names).
- **Seeded check (`L96–L102`)**: Confirms `schema.sql` seeded 7 rows in `"AppealStatus"`.
- **Valid Fixture Groups 1–4 (`L62–L293`)**:
  - Group 1 (`L62–L137`): Reference & identity rows (`Role`, `Permission`, `RolePermission`, `Faculty`, `Major`, `Department`, `Club`, `Organization`, `ActivityCategory`, `Semester`, `ScoreCriterion`, `User` `U1`–`U4`, multi-role `UserRole`, `Student`, `Manager`, `Administrator`, `ScoringPolicyVersion`, `SystemSetting`).
  - Group 2 (`L139–L192`): Activity & participation rows (`OrganizationMember`, `UserInterest`, `Activity` `A1`/`A2`, `ActivityManage`, `ActivityFollow`, `ActivitySchedule`, `ActivityEligibility`, `ActivityScore`, `Registration`, `Attendance`, `Participation`).
  - Group 3 (`L194–L271`): Appeals & scoring rows (`Appeal` approved recognition & pending_assignment participation_correction, `RequestAssignment`, `RequestRevision`, `RecognitionRequestDetail`, `AppealEvidence`, `Recognition`, `TrainingScore` for both participation & recognition sources, `ScoreChange`, `ScoreAdjustment`).
  - Group 4 (`L273–L293`): Comms & tokens (`ActivityAnnouncement`, `Notification`, `NotificationDelivery`, `ServiceLink`, `AuditLog`, `RefreshToken`).
- **72 `expect_sqlstate` Rejection Assertions (`L295–L371`)**:
  - Group 5 (`L296–L320`, 24 checks): Rejects invalid `Role.code` (`'reviewer'`), duplicate codes/PKs (`Role`, `Permission`, `RolePermission`, `Faculty`, `Department`, `ActivityCategory`, `ScoreCriterion`, `UserRole`, `UserInterest`), missing FKs (`RolePermission`, `Major`, `UserRole`, `Student`, `Manager`, `Administrator`), blank `Club.name`/`User.password_hash`, invalid `Organization.type`, inverted `Semester` dates, `ScoringPolicyVersion` `min > max`, `Student.enrollment_year <= 0`, NULL `User.email`, duplicate active `OrganizationMember`.
  - Group 6 (`L322–L340`, 18 checks): Rejects `Activity` capacity `0`/inverted registration dates/invalid status, non-manager `ActivityManage`, missing-student/duplicate `ActivityFollow`, inverted `ActivitySchedule` dates, duplicate `ActivityEligibility`, negative/duplicate `ActivityScore`, duplicate active `Registration`, `attempt_number = 0`, waitlisted without `queue_sequence`, confirmed without `confirmed_at`, missing activity FK, cross-activity `Attendance` composite FK, invalid `Attendance.status`, duplicate `Participation.registration_id`.
  - Group 7 (`L342–L371`, 30 checks): Rejects invalid `Appeal.type`, cross-student `participation_correction` FK, `approved` missing decision fields, `withdrawn` by non-submitter, duplicate active `RequestAssignment`, missing appeal `RequestRevision`, blank `RecognitionRequestDetail.title`, unsupported/oversize/zero-byte `AppealEvidence`, `Recognition` student mismatch FK, `TrainingScore` 0-source/2-source/negative/duplicate `(participation_id, criterion_id)`, missing-score/blank-reason `ScoreChange`, duplicate `ScoreAdjustment.change_id`, blank `ActivityAnnouncement.title`/`Notification.message`/`ServiceLink.name`/`SystemSetting.setting_value`/`AuditLog.entity_type`/`RefreshToken.refresh_token_id`, `Notification.read_at < created_at`, `NotificationDelivery` `'sent'` without `sent_at`/unsupported `'push'` channel, duplicate `ServiceLink.name`, missing-user `RefreshToken`.
- **Final fixture count check (`L373–L383`)**: Confirms 4 `User` and 2 `Activity` rows before `ROLLBACK;`.

### 2.3 Companion DB & Server Schema Tests (Post-003 Feature Groups)
- `src/db/hub_schema_test.sql`: 7 `expect_sqlstate` checks + 2 checks for `ServiceLink` URLs, CI-unique name, `display_order`, `version`, and `hub.services.*` permissions.
- `src/db/admin_schema_test.sql`: 8 `expect_sqlstate` checks + 4 `DO` blocks for `002_system_admin.sql` (`version`, single-role index, CI-unique category, `AuditLog` append-only trigger, `ImportSession`). Note: incompatible with `003+`.
- `src/db/activity_schema_test.sql`: 9 checks for `003`–`007` (nullable capacity, online schedule, `Organization` hierarchy, rich docs JSONB, `ActivityAttachment`).
- `src/db/notification_schema_test.sql`: 3 smoke checks for `008_notification_management` and `009_notification_attempt_timestamp` (column & index existence only).
- `src/db/permission_model_test.sql`: 16 assertions + 6 refusal checks for `008_permission_model`.
- `src/server/tests/unit/DbConnection.test.ts`: Verifies `db.pool` attaches an `'error'` listener so dropped idle connections do not crash Node.
- `src/server/tests/integration/requestsSchema.test.ts`, `function7MigrationsPg.test.ts`, `function7TrainingPolicyPg.test.ts`, `trainingPolicyPersistence.test.ts`, `activityDiscoveryPersistence.test.ts`, `profilePersistence.test.ts`: Feature-specific PG migration/persistence tests (all conditional on DB env vars).

---

## 3. Refinements Made to Existing Tests

### 3.1 `src/db/schema_constraints_test.sql`
1. **Updated `expected_tables` (45 -> 52 tables)** to match `src/db/schema.sql` + its `\ir`-included `001_schema_migrations.sql` and `010_training_policy_sections.sql` (`ActivityTopicCredit`, `TrainingAssessmentContext`, `TrainingPolicy`, `TrainingPolicyEvidence`, `TrainingPolicyRule`, `TrainingPolicySection`, `schema_migrations`).
2. **Fixed masked & colliding `expect_sqlstate` assertions**:
   - Line 310 (`User` duplicate email): changed `'U4'` -> `'U5'` so `UNIQUE(email)` (rather than existing PK `'U4'`) causes `23505`.
   - Lines 311–312 (`User` NULL email & blank password_hash): changed `'U4'` -> `'U5'` to avoid PK collision.
   - Line 331 (`ActivityScore` negative `base_points`): changed `'A1'` -> `'A2'` to avoid colliding with `'A1'`'s existing `ActivityScore` row.
   - Added non-colliding fixtures/targets for `RecognitionRequestDetail` blank title, `TrainingScore` negative `base_points` (using a second criterion `'C2'`), and `NotificationDelivery` `'sent'`-without-`sent_at` (using a second notification).
3. **Added missing Spec 003 US1–US3 edge cases**:
   - **US1 AC2 repeat registration**: valid `cancelled` attempt 1 followed by valid `pending_approval` attempt 2 on `('A2', 'U3')`; plus invalid `decided_at` without `decided_by_user_id`, `confirmed_at < registered_at`, and retired `'approved'` status.
   - **US2 AC1/AC3 `score_correction` & `withdrawn` appeals**: valid `missing_score` (`activity_id` + `NULL` `score_id`), valid `incorrect_score` (`score_id` set), and valid `withdrawn` appeal; plus invalid retired `'submitted'` status (`23503`), `missing_score` missing `activity_id`, `incorrect_score` missing `score_id`, `recognition` with non-null `registration_id`, `reviewed_at < submitted_at`, and non-terminal appeal with decision `response`.
   - **US3 AC1 `NotificationDelivery` deduplication & exhaustion**: valid `'exhausted'` delivery; plus duplicate `(notification_id, channel)` (`23505`), `'exhausted'` with `attempt_count = 0`, `'exhausted'` with blank `last_error`, `'pending'` with `sent_at` set, and retired `'failed'` status.
   - **Historical & composite FK checks**: closed `OrganizationMember` + `starts_at >= ends_at` rejection; closed `RequestAssignment` + `assigned_at >= ended_at` rejection; `ScoreAdjustment` mismatched `(change_id, score_id)` FK (`23503`); `TrainingScore` duplicate `(recognition_id, criterion_id)` (`23505`); `ActivityFollow` by non-student `'U2'` (`23503`); `Attendance` retired `'present'` status; valid `image/jpeg` & `image/png` evidence.
4. **Added coverage for the 7 policy/migration tables bootstrapped by `schema.sql`**:
   - Verified seeded `TrainingPolicy` (`'hcmus-1028-2020-v1'`), 29 `TrainingPolicySection` rows, `TrainingPolicyRule`, and `schema_migrations`.
   - Valid fixtures & invalid checks for `schema_migrations`, `TrainingPolicy` (non-object JSONB + `training_policy_immutable()` trigger `P0001`), `TrainingPolicySection` (category mismatch), `TrainingPolicyRule` (`metadata->>'id'` mismatch), `Activity` policy classification (`MATCH FULL` partial FK `23503` + blank reason `23514`), `ActivityTopicCredit` (`academic_year` & `topic` CHECKs), `TrainingPolicyEvidence` (verified/pending attribution CHECKs & unique `(student_user_id, semester_id, policy_key, rule_key, occurrence_key)`), and `TrainingAssessmentContext` (`discipline` domain).

### 3.2 `src/server/tests/unit/DbConnection.test.ts`
- Clarified the test description and asserted `console.error` receives the emitted `Error` instance alongside recording it.

---

## 4. Additional Test Cases Added Against Current `dev`

Created `src/server/tests/unit/DbSchemaContract.test.ts` (`node:test`, zero PostgreSQL dependency, executes unconditionally in CI/local runs):
1. **52-table inventory parity**: Parses all `CREATE TABLE` statements in `src/db/schema.sql` plus its `\ir`-included migrations (`001_schema_migrations.sql`, `010_training_policy_sections.sql`) and verifies exact parity with `expected_tables` in `src/db/schema_constraints_test.sql`.
2. **`RefreshToken` contract preservation (`003` SC-004)**: Verifies `"RefreshToken"` preserves `refresh_token_id CHAR(60) PRIMARY KEY CHECK (btrim(refresh_token_id) <> '')` and `user_id TEXT NOT NULL REFERENCES "User"(user_id)`.
3. **Canonical role & appeal status domains (`001`/`003`)**: Verifies `schema.sql` restricts `Role.code` to `('student', 'manager', 'administrator')` and seeds all 7 `AppealStatus` codes.
4. **Constraint script hygiene**: Verifies `schema_constraints_test.sql` runs inside `BEGIN; ... ROLLBACK;`, uses non-colliding `'U5'` for the duplicate-email check, and references all 52 tables.
5. **Docker bootstrap integrity (`src/db/docker-init/00-myhcmus.sh`)**: Verifies all referenced SQL/shell files exist and execute in the documented order (`schema.sql` -> `ai_schema.sql` -> `seed.sql` -> `hub_schema.sql` -> `registration_schema.sql` -> `007` -> `activity_discovery_schema.sql` -> remaining migrations).
6. **Numbered migration hygiene (`src/db/migrations/*.sql`)**: Verifies every numbered migration wraps in `BEGIN; ... COMMIT;` and records its exact filename stem in `schema_migrations`.
7. **Training policy dataset parity**: Verifies all 29 sections in `010_training_policy_sections.sql` have matching entries in `012_ai_policy_knowledge.sql`, and all rule IDs match `docs/assets/training-score-rules.json`.

---

## 5. Observed `dev` Discrepancies & Defects (Not Modified on This Branch)

| Area | File & Location | Observed Discrepancy / Defect |
| --- | --- | --- |
| Server PG test helpers | `src/server/tests/helpers/function7Postgres.ts:48-49` and 4 PG tests (`function7TrainingPolicyPg.test.ts:73`, `function7TrainingEvidencePg.test.ts:76`, `function7TrainingEvidenceHttp.test.ts:42`, `function7OwnedPolicyScoreHttp.test.ts:34`) | `pool.query(base.slice(...))` sends `schema.sql` lines 540–542 (`\ir migrations/...`) over the PG wire protocol, failing with SQLSTATE `42601` whenever PG test env vars are enabled (`function7TrainingPolicyPg.test.ts:120-122` also conflicts with `5cc4655`). |
| Permission test script | `src/db/permission_model_test.sql:44` | Hardcodes 5-permission `student` ceiling, omitting `participation.read_own` & `score.read_own` added by `009_account_function7_access.sql`. |
| Activity test script | `src/db/activity_schema_test.sql:98-99,118` | Check 5 (`notification_one_per_announcement`) silently skips with `RAISE NOTICE` on a Compose DB because `008_semester_quarter_labels.sql` deletes seeded activities/notifications. |
| Notification test script | `src/db/notification_schema_test.sql` | Only checks column/index existence; executes 0 constraint assertions for `target_type`, `event_key` uniqueness, `claim_token`/`claimed_until` pair, or `010_notification_preferences.sql`. |
| Dropped composite FK | `src/db/schema.sql:36,133-138` | `Major` keeps `UNIQUE (major_id, faculty_id)`, but commit `3f1d3ff` dropped `Student`'s `FOREIGN KEY (major_id, faculty_id)` to `"Major"`, allowing cross-faculty major assignments. |
| Multi-role vs single-role | `src/db/schema.sql` vs `002_system_admin.sql:90` | Base `schema.sql` permits multi-role `UserRole`, while `002_system_admin.sql` adds `UNIQUE (user_id)` on `"UserRole"`. |
| User / Appeal / Semester constraints | `src/db/schema.sql:82-88,116,313-321` | `"User".is_active` is nullable with no default; `Appeal.issue_type` is unconstrained when `type <> 'score_correction'`; `Semester.quarter_academic_year` lacks `UNIQUE` and `^Q[1-4][0-9]{4}$` check. |
| Migration idempotency & date drift | `010_training_policy_sections.sql`, `021_function7_training_evidence.sql`, `008_semester_quarter_labels.sql:87-94` | `010` and `021` lack `IF NOT EXISTS`/`OR REPLACE` guards for direct `psql -f` replay; `008_semester_quarter_labels.sql` offsets `CURRENT_TIMESTAMP + 27 days`, which will exceed seeded semester end (`2027-01-31`) after `2027-01-04`. |
| AI pool error handling | `src/server/src/connections/aiDb.ts` | Creates a `pg.Pool` without an `'error'` event listener (unlike `db.ts`). |
| Untested secondary schemas | `ai_schema.sql`, `registration_schema.sql`, `008_calendar_participation_windows.sql`, `010_notification_preferences.sql` | No PostgreSQL constraint test scripts exist yet for AI tables/`ai_gateway` role privileges, `RegistrationSession`/`RegistrationParticipationWindow`, or `NotificationPreference`. |
