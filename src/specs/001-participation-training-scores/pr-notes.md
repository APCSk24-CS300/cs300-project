# Function 7 implementation notes

## Increment 1

## Implemented and validated

Attendance & Result is available to managers at `/manager/attendance-result`. Attendance reuses the existing activity list, activity detail, session associations, import parser and audit log. The roster shows Confirmed registrations with Attended, Absent or No Information. Manual and CSV/XLSX input can be reviewed, repaired, excluded or cancelled. Confirmation takes explicit row IDs and writes effective changes, audit rows and the saved receipt in one PostgreSQL transaction. A stale business snapshot returns 409, an outdated revision returns 412 and a missing precondition returns 428. Identical authorized retries return the original receipt.

Eligibility Review is read-only. It counts distinct attended sessions with current Confirmed associations, applies the Activity Management minimum, and excludes active verified registrations from the workset. It reads the original Completed transition from the existing append-only audit and keeps Pending Verification through 120 elapsed hours, including equality. Legacy activities without a trustworthy transition surface a completion blocker. Unavailable attendance evidence and scoring configuration appear separately from the lifecycle. The test clock and fixture accounts are restricted to local and test use.

OpenAPI moved from 1.6.0 to **1.7.0** under the existing `/api/v1` prefix. The existing 77 paths and their component definitions compare equal to the previous canonical revision. Seven Increment 1 operations are live in the application. The remaining matrix operations carry `x-implementation-status: planned` and have no Increment 1 server routes. The type generator produced identical output on two consecutive runs.

## Migration and overlap record

| Migration | Change | Isolated validation |
| --- | --- | --- |
| `009_function7_previews.sql` | Adds the two Function 7 ImportSession resource values and both student own-read permissions | Applied and replayed with fixture data in PostgreSQL |
| `010_function7_attendance.sql` | Adds positive Attendance revision with default 1 | Applied and replayed. Existing and absent attendance row races exercised |
| `011_function7_verification.sql` | Adds nullable Participation invalidation instant | Applied and replayed. Read-only query uses it to exclude active verified candidates |

The isolated loopback cluster ran PostgreSQL 19 beta from a workspace-local executable. Tests created independent schemas in `function7_test` and applied the required baseline schema and migrations 001–007, then 009–011. The fixture supplies its own activities and did not run the migration 008 demo-data replacement. Existing Docker migration order remains documented in the DB README. Supabase packaging, runtime grants, shared migration announcement and shared apply time remain pending owner coordination.

Activity Management scope was reused through its repository. Registration and Activity Management share the Activity write lock used for attendance confirmation. Shared code changes also include upload metadata, the backend proxy, API errors, navigation, date formatting and localized pagination.

## Owner coordination

| Owner boundary | Evidence and outstanding work |
| --- | --- |
| Activity Management | Real tests exercised `ongoing → completed` through the existing Activity Management repository and verified the original audit timestamp. The team still needs to confirm the accountable owner and the authorized treatment of legacy Completed records lacking audit evidence. |
| Activity Registration | Existing RegistrationSession associations support attendance and eligibility. Flexible-window evidence and the upstream activity-start cutoff still need owner integration. Unsupported associations are visible as blockers. |
| Policy and criterion configuration | Resolve a unique activity criterion, designated semester, approved historical policy, fixed value and caps. Eligibility runs with the configuration blocker and no synthetic credit. |
| System Administration and academic data | Confirm authoritative Student Affairs faculty assignment and current or historical membership for UC-22. Office activity scope supplies no faculty authority. |
| Requests and shared awards | CHK028 remains open. Requests must confirm an authorized missing-score internal Appeal source compatible with the TrainingScore XOR and approved adjustment provenance. |
| Notifications | Confirm original completion recipient, durable scheduling and delivery retries with the UC-17 owner. |
| UC-08 locale | The feature uses Vietnamese by default and verified English presentation with a development language input. Shared preference integration remains open. |
| Requirements | Obtain alignment on the UC-24 source list against BR-SCO-08 and Vision NFR-REL-03. |
| API, DB, Reports and AI | Review version 1.7.0 and migration sequence. Roll out compatible active-participation predicates to existing Report and AI consumers before or with the later correction writer. |

Owner signoffs and shared deployment approvals have not been received. At demo, show No Information before entry, CSV/XLSX preview and confirmation, the audit receipt, and a scoring-blocked completed review. After integration, repeat the imports, auth, migration replay and read-only review checks on the integrated revision.

## Run the disposable local demo

Use a loopback PostgreSQL database named `function7_test` dedicated to these fixtures. If using the workspace-local cluster from this validation, start it from the repository root in its own PowerShell terminal.

```powershell
Push-Location src/server/node_modules/.function7-pg
.\package\native\bin\postgres.exe -D .\data -h 127.0.0.1 -p 55473
```

The local database already exists in that cluster. For a fresh isolated PostgreSQL instance, create an empty `function7_test` database locally and adjust the URL below. The fixture runner creates its own random schema in that database and applies the needed migrations before the app queries it.

In a second terminal from the repository root, start the real API.

```powershell
Push-Location src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
node tests/helpers/function7LocalDemo.ts
```

In a third terminal from the repository root, start the Next application with the real proxy.

```powershell
Push-Location src/client
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:8080/api/v1'
$env:ALLOW_DEV_BACKEND_TOKEN = 'false'
npm.cmd run dev -- --hostname 127.0.0.1
```

1. Open `http://127.0.0.1:3000/login`. Sign in with `f7-manager@example.invalid` and `function7-demo`.
2. Open **Attendance and Results** in manager navigation. Select **Attendance fixture** and its first session. Student One is Attended, Student Two starts at No Information, and the cancelled student is absent from the roster.
3. Set Student Two to Attended and open the manual preview. Select the reviewed row and confirm. Check the saved message, audit reference and refreshed roster.
4. Upload [function7-attendance.xlsx](../../server/tests/fixtures/function7-attendance.xlsx) or a CSV whose header is `studentNumber,attendanceState` and row is `f7-s2,absent`. Check that a preview appears before saving. To exercise repair, add an invalid attendance value or another row with a conflicting value, then repair or exclude it. To exercise cancellation, cancel a separate review and check the roster remains unchanged.
5. Check Eligibility Review for the original completion time, deadline, eligible workset and scoring configuration blocker. The deadline should be 120 hours after completion. Use the clock-driven tests below to reproduce equality and Overdue.
6. Visit `http://127.0.0.1:3000/manager/attendance-result?lang=en` in development to repeat the English checks. The default development URL uses Vietnamese.
7. Sign in separately as `f7-other@example.invalid` with the same fixture password for an unassigned manager, or `f7-s1@example.invalid` for student navigation. The first account cannot access the activity roster and the second cannot open the manager route.
8. Sign in as `f7-auditor@example.invalid` with the fixture password and open `/admin/audit-logs`. Filter entity type `Attendance` and action `attendance.record` to inspect retained attendance changes.

For mock mode set `NEXT_PUBLIC_API_MODE=mock` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1`, restart Next, and sign in as `manager1@example.invalid` with `demo2026`. **Research Skills Bootcamp** has No Information rows and **IT year 2024 only** supplies an unavailable-evidence fixture. Mock file parsing covers CSV. XLSX was exercised through the real app and server tests.

## Validation commands

From `src/server` with the disposable URL above:

```powershell
node --test --test-reporter=spec tests/integration/function7AttendancePg.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7VerificationHttp.test.ts tests/integration/adminImports.test.ts tests/integration/managerImports.test.ts tests/integration/managerAccessMatrix.test.ts tests/unit/Function7Boundary.test.ts tests/unit/ParticipationVerificationService.test.ts tests/unit/openapiContract.test.ts tests/unit/ManagerScope.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
node --test --test-reporter=spec 'tests/**/*.test.ts'
```

- Targeted server suite passed 43 tests with no skips. The three Function 7 HTTP and persistence cases ran against real PostgreSQL. They covered rollback, concurrent absent/existing-row writes, current grants, scoped replay, CSV/XLSX, exact deadline boundaries and legacy evidence.
- Full server suite passed 660, failed two and skipped four. The failures are the two `activityPublic.test.ts` landing tests, which received 503 from the discovery path. The skips were three discovery persistence cases and one profile persistence case.
- Server TypeScript passed.

From `src/client`:

```powershell
npm.cmd run gen:api
npm.cmd test -- src/features/manager-participation src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts src/libs/navigation.test.ts src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/components/ui/table-pagination.test.tsx
npm.cmd run lint
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run build
npm.cmd test
```

- Targeted component, MSW, proxy, navigation and shared UI suite passed 52 tests. Client lint, TypeScript, production build and production CSS check passed.
- Full client suite passed 985 and failed four. The failing tests are in `admin-lookups.test.ts`, `LookupSelect.test.tsx` and two cases in `ConfigurationView.test.tsx`. Their older semester label expectations differ from the current quarter-based fixtures.
- Headless Edge exercised the normal real manager login and navigation, then Vietnamese manual confirmation and English XLSX confirmation. The flow displayed saved receipts and the read-only scoring blocker. An authorized auditor read both retained Attendance events through the real proxy.
- Later verification receipt, scoring, adjustment, correction, PDF, notification and owner integration cases were deferred. They have no passing test claims here.

## Changed path inventory

- API and feature documentation. `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/specs/001-participation-training-scores/{spec,quickstart,tasks,pr-notes}.md`
- Database. `src/db/README.md`, `src/db/migrations/{009_function7_previews,010_function7_attendance,011_function7_verification}.sql`
- Server integration points. `src/server/src/app.ts`, `src/server/src/middleware/ImportUpload.ts`, `src/server/src/repositories/ManagerActivityRepository.ts`, `src/server/src/services/import/parsers.ts`
- New server routes and controllers. `src/server/src/routes/{ManagerAttendanceRoute,ManagerParticipationReviewRoute}.ts`, `src/server/src/controllers/{ManagerAttendanceController,ParticipationReviewController}.ts`
- New repositories and services. `src/server/src/repositories/{AttendanceRepository,Function7PreviewRepository,ParticipationReviewRepository}.ts`, `src/server/src/services/{AttendanceService,Function7Access,Function7PreviewService,ParticipationReviewService}.ts`
- Server validation and fixtures. `src/server/tests/unit/{Function7Boundary,ParticipationVerificationService}.test.ts`, `src/server/tests/integration/{function7AttendanceHttp,function7AttendancePg,function7VerificationHttp,managerAccessMatrix}.test.ts`, `src/server/tests/helpers/{function7Fixtures,function7Http,function7LocalDemo,function7Postgres}.ts`, `src/server/tests/fixtures/function7-attendance.xlsx`
- Client integration points. `src/client/src/app/api/backend/[...path]/{route.ts,route.test.ts}`, `src/client/src/components/ui/Pagination.tsx`, `src/client/src/libs/{api-client,backend-path,backend-path.test,format,navigation,navigation.test}.ts`, `src/client/src/types/openapi.gen.ts`
- New client route, views and fixtures. `src/client/src/app/(protected)/manager/attendance-result/page.tsx`, `src/client/src/features/manager-participation/`, `src/client/src/features/participation-shared/locale.ts`, `src/client/src/mocks/handlers/{index,function7-attendance,function7-attendance.test,function7-verification,function7-verification.test}.ts`

A later verification increment can connect write eligibility to authoritative policy and shared award uniqueness, then test the original deadline and the three outcomes before enabling verification controls.

## Increment 1 hardening

| Finding | Disposition and evidence |
| --- | --- |
| R01 | Confirmed and fixed. US1.5 and FR-019 require stale Activity inputs to be rejected. Attendance previews now persist the reviewed Activity state and version inside the existing import context. Repair and first confirmation compare both under the lock. Previews created before these fields were recorded can be cancelled and recreated. Authorized exact retries still return committed receipts, and a fresh preview can record attendance after completion. The HTTP suite exercises the real Activity Management transition, a same-state version change, the legacy preview and post-completion recording. |
| R02 | Existing supported evidence was verified. Registration automatically links the sole scheduled session and stores explicit selections for multi-session activities. The minimum is an eligibility threshold and Registration allows a selection below it with a warning. Composite foreign keys bind both links to the same activity. Tests cover a selectable subset, fully represented required links, a single schedule, a missing-evidence case with no usable scheduled links, and historical attendance outside current associations. The current schema exposes neither a mandatory-session set nor an approved flexible-window evidence type. A partially missing mandatory set cannot be detected from links that also represent a legitimate selectable subset. That question remains with the owners. |
| R03 | Confirmed at the service boundary and in MSW. HTTP already accepted registration ID only for manual creation, student number for file rows, and either identifier alone for repair. Attendance normalization now rejects zero or two identifiers without resolving them to a student. Regression cases cover conflicting manual input, matching and conflicting repair identifiers, a CSV with both columns, and direct service callers. |
| R04 | Confirmed and recorded for T027. An isolated PostgreSQL probe incremented an attendance revision and then substituted an associated attended session while preserving both counts. The read-only review token stayed equal after each change, because the repository returns aggregate counts rather than identity-level evidence. The token and API retain their read-only behavior in this pass. |
| R05 | Rejected as an authorization gap. `User.is_active` is nullable, and the System Administration model explicitly treats NULL and TRUE as active. Shared account and identity repositories use the same rule. A real HTTP regression case covers NULL and the existing FALSE case still returns ACCOUNT_DISABLED. |

### Baseline and regression evidence

The untouched pre-increment commit `ad7ef4d` was extracted into an ignored workspace directory using `git archive`. Both copies used the workspace dependency installs. The server comparisons used the same disposable loopback PostgreSQL connection and the same default schema. The client comparisons used the same Vitest version and targeted the same three files.

| Existing failure | Classification | Equivalent baseline result |
| --- | --- | --- |
| `activityPublic.test.ts` landing path routing and anonymous landing | Environment-related pre-existing fixture gap | Both returned 503 in baseline and working tree. Baseline and working app composition fall back to the DB-backed discovery repository because these tests supply only the Activity Public fake. PostgreSQL reported no Activity table in that default schema. |
| `admin-lookups.test.ts` semester lookup | Confirmed pre-existing | Both runs failed the legacy `12026` and `1/2026` expectation. |
| `LookupSelect.test.tsx` semester labels | Confirmed pre-existing | Both runs rendered `Q1/2027` where the test expected `Semester 2 / 2026`. |
| `ConfigurationView.test.tsx` draft activation and overlapping range | Confirmed pre-existing | Both cases in both trees could not find the legacy `Semester 2 / 2026` option. |

Commit `5af2307` introduced quarter codes and labels before Increment 1. The repeated targeted client comparisons were 24 passed and four failed each. The two landing cases failed in both server comparisons, with six other Activity Public cases passing in both. Existing expectations stayed intact.

The four server skips are catalog persistence and HTTP persistence gated by `DISCOVERY_TEST_DATABASE_URL`, Group 11 migration replay gated by `DISCOVERY_MIGRATION_TEST_DATABASE_URL`, and profile persistence gated by `PROFILE_TEST_DATABASE_URL`. Those dedicated fixtures were outside this run. The Function 7 fixture URL was enabled and all seven Function 7 PostgreSQL/HTTP cases executed.

### Hardening validation and handoff

- Repeated the targeted commands above. Server **47 passed, zero failed or skipped**. Client **53 passed, zero failed or skipped**. The full server command returned **664 passed, two failed, four skipped** with the classifications above.
- The full client command (`npm.cmd test -- --reporter=json`) returned **986 passed, four failed, zero skipped**. The failures were the four confirmed pre-existing semester cases.
- Re-ran server and client TypeScript, client lint and the client production build. All passed.
- Changed `AttendanceService.ts`, `Function7Access.ts`, the Function 7 attendance MSW handler and its tests, the attendance messages and component test, and the three server integration files `function7AttendanceHttp.test.ts`, `function7AttendancePg.test.ts`, and `function7VerificationHttp.test.ts`. This note and the task checkpoint record the findings. Migration files and OpenAPI remain at the existing revision.
- T071 still owns the full ordered migration sequence, target PostgreSQL compatibility, runtime grants, replay and coordinated Supabase packaging. The disposable fixture continues to omit migration 008. Coordinate migration numbering and the current maximum-ID permission allocation with the DB and access owners before shared rollout.
- Completion audit reliability and retention remain Activity Management responsibilities. Mandatory-session and flexible-window evidence boundaries remain with Activity Management and Registration. MSW XLSX parity is outstanding. The development language input leaves the shared UC-08 preference integration pending.
- CHK028 and the scoring, Requests, Report and AI release gates remain open. Increment 2 can start with the staged Participation History fixture and evidence-reader tasks, subject to T010, T047 and T048 and their existing prerequisites. The hardening adds no verification or award dependency to fixture-backed history.

## Increment 2 — Student Participation History

T010 and T047–T052 completed the fixture and disposable PostgreSQL checkpoints. Participation History is available in student navigation at `/student/participation-history`, using the existing Function 7 locale adapter. OpenAPI stays at **1.7.0** and now identifies `GET /api/v1/participation/me`, `GET /api/v1/participation/me/{registrationId}` and `GET /api/v1/training-scores/me/semesters` as implemented. The generated types already matched. This increment required no migration.

- History is scoped to the authenticated student and their Confirmed registrations for Completed activities. Paging sorts by original completion descending, then registration ID descending, with unavailable completion times last. The filters match the activity ID or an associated semester. Details retain the designated scoring semester, and foreign or otherwise concealed registrations return 404. The semester lookup accepts either approved student own-read grant.
- Active Participation establishes Verified. Otherwise the approved attendance evidence and original Completed transition determine Pending Verification, Overdue or Not Eligible where supported. Pending includes the 120-hour boundary. Invalidated Participation loses current Verified status. Corrected supplements the outcome with scoped correction evidence. Missing completion or qualifying attendance evidence is unavailable. A reliably audited success with no Participation record surfaces a separate missing-record issue.
- T010 appends one authorized `function7.integrity.detected` AuditLog entry per fingerprint using a transaction-scoped lock. The fingerprint, target identifiers, first detection timestamp and evidence references are internal. The student sees the safe issue code. Concurrent HTTP tests checked deduplication and compared Attendance, Participation and TrainingScore before and after.
- The fixture evidence convention binds the audit event to a `Registration` entity and its registration ID. Reliable success requires `participation.verify`, matching activity and registration IDs, a recorded participation ID and one of `awarded`, `already_credited` or `requalified`. `attendance.correct` requires matching identifiers and a change between recognized attendance states. The PostgreSQL fixture includes an unchanged attendance event with different metadata and checks that it does not show Corrected. T027/T028 must confirm the writer contract when those producers are integrated. Controlled fixtures exercise the reader and carry no production verification or correction capability.

### Local acceptance for UC-23

Follow the three terminal commands in [Run the disposable local demo](#run-the-disposable-local-demo) to start PostgreSQL on `127.0.0.1:55473`, the real API on `127.0.0.1:8080` and Next on `127.0.0.1:3000`. Browser acceptance used `npm.cmd run dev -- --hostname 127.0.0.1 --webpack` with the same environment after Turbopack repeatedly reloaded the dev page. The fixture runner populates an isolated schema and supplies a relative clock anchor for Pending and Overdue. Stop the services after the session.

1. Open `http://127.0.0.1:3000/login` and use `f7-s1@example.invalid` with `function7-demo`. Open **Lịch sử tham gia** in student navigation. Inspect `PENDING`, `OVERDUE`, `VERIFIED` and `CORRECTED`. The corrected fixture shows Not Eligible with the Corrected indicator and excludes obsolete attendance from the detail tally.
2. Open `MISSING`, `UNSUPPORTED` and `LEGACY`. Check the missing-record message, unsupported attendance and unavailable completion respectively. Reload and reopen `MISSING` to exercise repeated reads. `ONGOING` is omitted from history and direct detail returns 404.
3. Select `Q1/2027`, then enter `F7-PENDING` as the activity ID. Open the only result and check that its scoring semester is `Q1/2027`. Use a valid nonexistent ID to see the filtered empty state.
4. Visit `/student/participation-history?lang=en` in development for the English preview. Vietnamese is the default. Sign out and sign in as `f7-s2@example.invalid` with the same password. This student sees their own `FOREIGN` fixture. The detail URL for a record owned by the first student returns 404 when requested using the second student's authentication.
5. For mock acceptance, use the mock startup settings from the demo section and sign in as `student1@example.invalid` with `demo2026`. Mock fixtures have their own activity IDs and controlled outcomes.

### Increment 2 validation

From `src/server`, set `FUNCTION7_TEST_DATABASE_URL` to the disposable URL in the demo section. For the full suite set `DB_HOST=127.0.0.1`, `DB_PORT=55473`, `DB_NAME=function7_test`, `DB_USER=function7_test` and `DB_SSL=false` in the process environment.

```powershell
node --test --test-reporter=spec tests/integration/function7ParticipationHistoryHttp.test.ts tests/integration/function7AttendancePg.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7VerificationHttp.test.ts tests/integration/adminImports.test.ts tests/integration/managerImports.test.ts tests/integration/managerAccessMatrix.test.ts tests/unit/Function7Boundary.test.ts tests/unit/ParticipationVerificationService.test.ts tests/unit/openapiContract.test.ts tests/unit/ManagerScope.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
node --test --test-reporter=spec 'tests/**/*.test.ts'
```

- **Targeted server** passed 49, failed 0 and skipped 0. Real PostgreSQL ran the UC-23 ownership, authorization, OpenAPI response validation, filters, paging, deadline, evidence and integrity cases alongside Increment 1 attendance transaction, retry, scope and import cases. Server TypeScript passed.
- **Full server** passed 666, failed 2 and skipped 4. The two established `activityPublic.test.ts` landing tests still return 503. The discovery catalog and HTTP persistence cases, Group 11 discovery migration replay and profile persistence still skip because their separate fixture URLs are absent. See the [baseline classifications](#baseline-and-regression-evidence).
- **Real app proxy** authenticated both fixture students and returned the expected owned lists/details, concealed foreign detail, deadline outcomes, combined filter results and semester lookup. The fixture schema used migrations 001–007 and 009–011. Migration 008 and full ordered upgrade, replay and target PostgreSQL compatibility remain part of T071.
- **Browser acceptance** used headless Edge with the real login form. Student navigation opened UC-23. The browser displayed Vietnamese history and the missing-record dialog, then the English history and filtered scoring-semester detail. The sandbox blocked Google Fonts during the webpack dev run, which used the existing fallback.

From `src/client`:

```powershell
npm.cmd test -- src/features/student-participation src/mocks/handlers/function7-history.test.ts
npm.cmd test -- src/features/student-participation src/features/manager-participation src/mocks/handlers/function7-history.test.ts src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts src/mocks/db/store.test.ts src/libs/navigation.test.ts src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/components/ui/table-pagination.test.tsx src/components/layout/SideNav.test.tsx src/components/layout/AppShell.test.tsx
npm.cmd run gen:api
npm.cmd run lint
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run build
npm.cmd test -- --reporter=json --outputFile=../server/node_modules/.function7-pg/client-inc2-final.json
```

- **Fixture checkpoint** passed 4, failed 0 and skipped 0 before real wiring. **Targeted client** passed 78, failed 0 and skipped 0 with the real-route navigation entries and bilingual label. Coverage includes localized screen states, detail, retry, pagination, mock DTO contracts, side navigation, transport and Increment 1.
- **Full client** passed 991, failed 5 and skipped 0. Four failures were the established semester-label cases. The fifth was the confirmed pre-existing intermittent profile avatar multipart case. Client lint, TypeScript, production build and production CSS check passed.
- Repeated `npm.cmd test -- src/mocks/handlers/profile.test.ts --reporter=dot` in the archived pre-Increment-1 commit `ad7ef4d` with the same dependencies. The first two runs passed 17/17. Run three reproduced `Body is unusable` in the same negative case at `profile.test.ts:238`, with 16 passed and one failed. An earlier full client run also hit one intermittent missing Follow button in `ActivityDiscoveryView.test.tsx`. The affected discovery suite passed 11/11 in targeted current and archived runs, and the final full run cleared it. That earlier discovery failure remains unclassified.

### Increment 2 changed paths

- Contract and checkpoints. `docs/api/{openapi.yaml,openapi-changes.md}`, `src/specs/001-participation-training-scores/{tasks,pr-notes}.md`
- Server additions. `src/server/src/controllers/StudentParticipationController.ts`, `src/server/src/routes/StudentParticipationRoute.ts`, `src/server/src/repositories/ParticipationHistoryRepository.ts`, `src/server/src/services/{Function7IntegrityService,ParticipationHistoryService,StudentScoreSemesterService}.ts`, `src/server/tests/helpers/function7HistoryFixtures.ts`, `src/server/tests/integration/function7ParticipationHistoryHttp.test.ts`
- Server integrations. `src/server/src/app.ts`, `src/server/src/repositories/ParticipationReviewRepository.ts`, `src/server/src/services/ParticipationReviewService.ts`, `src/server/tests/helpers/{function7Http,function7LocalDemo}.ts`
- Client additions. `src/client/src/app/(protected)/student/participation-history/page.tsx`, `src/client/src/features/student-participation/{ParticipationHistoryView.tsx,ParticipationHistoryView.test.tsx,history-api.ts,messages.ts}`, `src/client/src/mocks/handlers/{function7-history.ts,function7-history.test.ts}`
- Client integrations. `src/client/src/app/(protected)/manager/attendance-result/page.tsx`, `src/client/src/features/participation-shared/locale.ts`, `src/client/src/components/icons/NavIcons.tsx`, `src/client/src/components/layout/{SideNav.tsx,SideNav.test.tsx}`, `src/client/src/libs/{navigation.ts,navigation.test.ts}`, `src/client/src/mocks/{db/seed.ts,db/store.ts,handlers/index.ts}`

### Remaining gates and handoff

Registration and Activity Management still own mandatory-session completeness and flexible-window evidence, and Activity Management owns the reliability and retention of the original completion audit. T027 still requires identity-level revision coverage and locked revalidation. T063 owns shared UC-08 localization. XLSX attendance in MSW remains deferred. T071 owns coordinated migration numbering, runtime grants, permission allocation, full migration order including 008, and target PostgreSQL and Supabase validation. CHK028 and the scoring, Requests, Report, AI and notification gates stay open.

The next verification increment can use the supported history read and integrity interfaces with controlled evidence. Before enabling verification writes, resolve T025 policy configuration and T026 shared award identity, confirm the T027/T028 audit producer interface, and validate the T027 evidence fingerprint and transaction boundary. UC-23 acceptance does not require enabling those writers.

## UC-22 demo checkpoint · 2026-12-05

T044 and T046 are complete for the component and mock contracts. T045 has a working fixture checkpoint and stays unchecked until real integration passes. The manager menu shows **Điểm rèn luyện ngoài hoạt động** in mock mode for managers with `score.submit`. Browser MSW applies the fixture's Student Affairs assignment independently of activity scope. The real-mode route displays an unavailable state.

### Start and demonstrate

```powershell
Set-Location D:/Software/cs300-project/src/client
$env:NEXT_PUBLIC_API_MODE = 'mock'
$env:NEXT_PUBLIC_API_BASE_URL = 'http://localhost:8080/api/v1'
npm.cmd run dev
```

1. Sign in with `manager1@example.invalid` and `demo2026` at [the Vietnamese demo login](http://localhost:3000/login?redirectTo=%2Fmanager%2Fnon-activity-training-scores) or [the English demo login](http://localhost:3000/login?redirectTo=%2Fmanager%2Fnon-activity-training-scores%3Flang%3Den). Both links open `/manager/non-activity-training-scores` after login. The English link uses the existing development language preview.
2. Select Information Technology, Semester 1 · 2026–2027, and SERVICE. Enter student `23127001` with a cumulative count of `4`. The initial count is `2`, so preview shows `+5` at `2.5` points per occurrence. Select the row, enter a reason, and apply it.
3. Save the CSV below and preview it in the same semester. Repair row 2 to `0` to form a single selectable group citing rows 1 and 2. Exclude row 3. If step 2 was applied, the reduction shows `4 → 0` and `-10`. Select the group, check its explicit reduction acknowledgement, enter a reason, and apply. Preview `0` again to see the count is now `0` with zero impact. Use **Cancel preview** to discard a review.
4. Select Semester 1 · 2025–2026 to see the missing-policy state. Semester 2 · 2025–2026 accepts fixture student `23127003` based on verified historical membership and rejects `23127004` because historical membership is unavailable.

```csv
studentNumber,criterionId,occurrenceCount
23127001,SERVICE,0
23127001,SERVICE,3
unknown,SERVICE,1
```

Mock counts persist across interactions in the same browser page. A fresh page starts with fixture values. The demo supports CSV, and real integration retains the canonical CSV/XLSX contract. The shared mock session restore displayed a service-unavailable state on hard reload in the headless browser. Both language walkthroughs passed from a fresh sign-in.

### Evidence and blockers

- Focused Vitest run passed 29 tests across the UC-22 component and route, MSW OpenAPI response contracts, navigation, SideNav, and the existing attendance and participation-history MSW regressions. Component tests exercised repair, exclusion, reduction acknowledgement, cancellation, duplicate submit prevention, stale refresh, expiry, and bilingual states. UC-22 MSW tests exercised scoped choices, historical transfer and missing evidence, unavailable policy, row grouping, revision preconditions, replay, signed effects, pagination, and expiry.
- Client TypeScript and changed-file ESLint checks passed. Browser smoke passed mock sign-in and navigation in English and Vietnamese. It applied an English manual increase and verified the updated count through CSV review and cancellation. The Vietnamese route displayed a localized deduction. No full suite was run.
- T036 and T041 remain unchecked. The client mock verifies signed arithmetic and preview rules. The planned server test target and the T025 approved semester policy and T040 authoritative faculty prerequisites for T041 are still pending. T045 real acceptance also requires T005, T037–T039, T042 and T043, including transport, persistence, and integration verification.
- System Administration and academic data still own Student Affairs assignments and verified faculty evidence. The scoring-policy owner still owns approved semester and criterion values. Shared UC-08 wiring remains with T063. CHK028 remains open for the Requests owner, and the existing release gates remain in force.

## UC-24 demo checkpoint · 2026-12-05

T058 and T060 are complete. T059 has passed the fixture-backed browser checkpoint and stays open for real acceptance. T053 and T056 are complete against controlled contribution evidence. Mock mode enables the UC-24 sidebar link for students with `score.read_own`. The real-mode route displays a localized unavailable state. The view uses the existing student semester operation, and each MSW score request is scoped to the authenticated student.

### Start and demonstrate

Use the mock startup settings in the UC-22 section. Sign in as `student1@example.invalid` with `demo2026`. Open the [Vietnamese demo login](http://localhost:3000/login?redirectTo=%2Fstudent%2Ftraining-scores) or the [English demo login](http://localhost:3000/login?redirectTo=%2Fstudent%2Ftraining-scores%3Flang%3Den). Both open `/student/training-scores` after sign-in. English uses the existing development language preview.

1. Select **Q3/2026**. The total is **36.50 / 100**, with Community service capped at 25, Academic engagement at 11.50 of 30, and Campus involvement at zero of 20.
2. Open **Community service**. Inspect the **+19.75** effective participation award and its already-included **+1.25** approved adjustment, **+29.50** approved recognition and **−18.50** non-activity correction. The source rows retain their historical policy version. The correction shows the occurrence count changing from 4 to 3. Open **Campus involvement** to see an empty contribution list.
3. Switch to **Q1/2027**. The semester total is unavailable. Duplicate and invalid-source findings display opaque review references. A separate configuration warning identifies missing approved policy or a criterion maximum.

### Evidence and blockers

- 42 focused client tests passed across the UC-24 component, canonical MSW responses, navigation and SideNav, with attendance, participation history and non-activity mock regressions. Client TypeScript and changed-file ESLint passed. Headless Edge confirmed both language walkthroughs from fresh mock sign-in, active navigation, score and contribution displays, Escape dismissal and the withheld-total state.
- Eight focused server aggregation tests and server TypeScript passed. The standalone service uses exact integer hundredths, retains signed source amounts, applies criterion maxima before the 0–100 semester bound, validates effective approved adjustments, preserves independent credit, and withholds affected totals for unsupported or inconsistent evidence. The browser checkpoint uses separately controlled MSW response fixtures.
- T054 real HTTP coverage, T055 owned PostgreSQL reads and T057 endpoint wiring remain open. T059 acceptance requires real reads and the applicable transport and schema checkpoints. Approved historical policy and cap bindings, owner-verified source and adjustment evidence, Requests alignment including CHK028, shared UC-08 localization and the existing release gates remain in force. The checkpoint includes no migrations or deployment.

## UC-21 verification demo checkpoint · 2026-12-05

T033–T035 have a tested mock verification checkpoint on the existing Attendance & Result route. The confirmation names the full eligible outstanding workset. Success refreshes the review, and the last verification opens a scoped receipt with individual outcomes. Mock review and receipt use the existing OpenAPI 1.7.0 operations. Real mode retains read-only Eligibility Review and its scoring blockers.

### Demo walkthrough

Use the mock startup settings in the UC-22 section. Sign in as `manager1@example.invalid` with `demo2026`. Use the [Vietnamese demo login](http://localhost:3000/login?redirectTo=%2Fmanager%2Fattendance-result) or the [English demo login](http://localhost:3000/login?redirectTo=%2Fmanager%2Fattendance-result%3Flang%3Den). The route is `/manager/attendance-result`; `?lang=en` uses the existing development preview.

1. Select **UC-21 demo · Pending review**. Show three eligible outstanding registrations, then choose **Verify participation** and **Confirm verification**. The refreshed review shows zero outstanding. Open **View verification receipt** and show Awarded, Already Credited, and Requalified in the individual results.
2. Select **UC-21 demo · Overdue follow-up**. Show the original completion and deadline, one previously verified registration, and one outstanding registration. Choose **Verify outstanding participation**, confirm, and open the receipt. It shows one processed registration and a late result against the same original deadline. The prior registration stays verified.
3. Select **UC-21 demo · Scoring configuration unavailable**. The review still lists an eligible outstanding registration and displays the configuration blocker. Verification is unavailable for this fixture.

Mock verification state persists in the browser’s mock store. Start in a fresh private window to repeat the three scenarios from their initial worksets. The fixture clock anchors are seeded once per mock store. The receipt button identifies the last confirmation in the selected view.

### Focused evidence and remaining work

Run these from `src/client`:

```powershell
npm.cmd test -- src/features/manager-participation src/features/non-activity-scores src/features/student-participation src/features/student-training-scores src/mocks/handlers/function7-verification.test.ts src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-history.test.ts src/mocks/handlers/function7-non-activity.test.ts src/mocks/handlers/function7-training-scores.test.ts src/mocks/handlers/manager-activities.test.ts src/mocks/db/store.test.ts --reporter=dot
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd src/features/manager-participation/ParticipationReviewView.tsx src/features/manager-participation/ParticipationReviewView.test.tsx src/features/manager-participation/participation-review-api.ts src/features/manager-participation/review-messages.ts src/mocks/db/function7-verification.ts src/mocks/db/manager-activities.ts src/mocks/db/store.ts src/mocks/handlers/function7-verification.ts src/mocks/handlers/function7-verification.test.ts
```

- 53 focused tests passed across 12 files. The MSW checks covered OpenAPI contracts, the full reviewed workset regardless of filtering/paging, scoped paged receipts, stale and missing preconditions, identical replay, deadline equality, late supplemental processing, configuration blockers, and the existing Function 7 mock reads. Component checks exercised the Attendance & Result activity picker, both languages, cancel and confirm interactions, duplicate-click protection, workset refresh, receipt display, and real-mode control absence. Client TypeScript and changed-file ESLint passed.
- The local login route responded over HTTP. The headless Edge renderer did not respond to automation, so browser walkthrough completion is unverified. The interaction results above come from the component and MSW checks.
- T033, T034 and T035 remain unchecked. Correction, PDF export, real verification and score writes, T027/T032 integration, shared UC-08 and owner policy/award gates remain pending. CHK028 remains open.

## UC-21 Increment B1 · 2026-12-06

OpenAPI 1.8.1 separates revised `COMPLETION_UNAVAILABLE` from legacy `COMPLETION_ANCHOR_UNAVAILABLE`. The planned official-result contract defines a page-independent proposal digest and 428/412/409 semantics, including an off-page identity change with identical totals. Official confirmation remains unmounted. The active B1 contract comprises Completed queue/detail, session roster and state, draft create/read/update/cancel/confirm, manual list deletion, and operation history. The reviewer accepted 36/37 requirements items. CHK028 and the release gates stay open.

Migration 012 adds a session list head, attendee membership, the separate attendance-list import resource and audit indexes. PostgreSQL tests applied it in newly initialized disposable schemas and over populated legacy Attendance, Participation and TrainingScore evidence, then replayed it after list writes. They checked historical values, revision retention, a single migration record, stale and concurrent requests, and rollback when audit insertion fails. The local server used embedded PostgreSQL 19 on loopback. Demo migration 008, release-engine parity, Supabase packaging/grants and shared rollout remain open.

From `src/server` with the disposable URL in [B1 quickstart](quickstart.md#increment-b1-local-api-acceptance):

```powershell
node --test --test-reporter=spec tests/unit/AttendanceListService.test.ts tests/unit/AdminAudit.test.ts tests/unit/Function7Boundary.test.ts tests/unit/ParticipationVerificationService.test.ts tests/unit/openapiContract.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts tests/integration/managerImports.test.ts tests/integration/adminImports.test.ts tests/integration/managerAccessMatrix.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

The server run passed 55 tests with zero skips. Server type checking passed. The real app passed health, fixture login, manager scope, actual completion, draft save/replay, deletion and history. The deprecated writer returned 409 and the planned official confirmation route returned 404. Legacy attendance, Participation and score history remained intact in the populated upgrade case.

From `src/client`, `npm.cmd run gen:api`, `npm.cmd run lint` and `npm.cmd test -- src/features/manager-participation src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts` passed. The targeted client run passed 14 tests. Plain `tsc --noEmit` encountered four stale `.next/dev/types/validator.ts` diagnostics for former pages. The same four diagnostics reproduced with the HEAD-generated API types substituted in the TypeScript compiler host. Type checking passed with fresh `next typegen` output and the stale development validators excluded.

T002, T011, T012, T014–T017 and T028 completed. T005 and T071 have B1 evidence and remaining integration scope. Proposed B2 covers the attendance UI, real proxy paths, accessibility and revised UI and mock parity, with production cutover coordinated with consumers. Activity Management/Registration evidence, policy and Requests, downstream read compatibility, notifications, localization and final real acceptance remain gated by the plan.


## Increment B2 manual Manager workflow

The real Next Manager routes are `/manager/attendance-result`, `/manager/attendance-result/[activityId]` and `/manager/attendance-result/[activityId]/sessions/[sessionId]`. The queue uses B1 filtering, ordering and pagination. URL state retains the search, filters, page, layout and language through navigation. Detail uses configured session cards and reports current server-supported result status. The session editor uses scoped registration search, visible-page selection, local edits, authoritative server review, destructive acknowledgement and reason, stale recovery, cancellation and exact confirmation retry. Both template downloads contain a single `studentNumber` column. The disabled import entry and scoped audit-history UI are reserved for B3.

- **Client transport** — `attendance-api.ts` uses the OpenAPI 1.8.1 types and the shared transport. The Next allowlist admits the mounted B1 queue, detail, session, preview, delete and audit paths. Proxy checks cover authorization forwarding, `ETag`, `If-Match`, `Location` and propagation of 428, 412 and 409. The legacy read surface remains available. The B2 editor calls the revised routes.
- **Client checks** — From `src/client`, `npm.cmd run lint`, `npm.cmd exec -- next typegen`, `npm.cmd exec -- tsc --noEmit` and `npm.cmd run build` passed. Normal Next development regeneration replaced the stale route types reported at B1. Both development and production validator trees stayed included in the ordinary type check. The production CSS check passed.
- **Client tests** — 65 passed across 7 files, including the real transport shapes in component/MSW tests, proxy paths and headers, legacy attendance and manager/admin imports. Run `npm.cmd test -- src/features/manager-participation src/libs/backend-path.test.ts "src/app/api/backend/[...path]/route.test.ts" src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/manager-imports.test.ts src/mocks/handlers/admin-imports.test.ts`.
- **B1 regression on real PostgreSQL** — 10 passed, zero skipped. From `src/server` with the disposable loopback URL, run `node --experimental-transform-types --test tests/unit/AttendanceListService.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts`. This reran the migrated attendance service, populated cutover, actual completion ordering, manual and file API, concurrency, audit rollback and legacy evidence checks.
- **Real browser and PostgreSQL** — `node tests/helpers/function7B2Browser.cjs` passed with Chromium, Next running in real mode, the actual B1 API and the isolated PostgreSQL fixture. It recorded 89 revised proxy responses, including 409 for an externally superseded draft and 422 for a missing deletion reason. It verified sign-in, the Vietnamese queue and English workflow, configured session navigation, manual create/add/remove/bulk remove, submitted reasons, saved-empty progress, reload persistence, stale recovery, scoped denial and whole-list deletion. An independent database connection asserted membership after each write and compared all fixture Participation and TrainingScore rows before and after.
- **Evidence and gates** — T018 is complete. T005, T013 and T019 have completed B2 portions and remaining shared or B3 coverage. T075 and CHK028 stay open. The browser fixtures provide local test evidence. Activity Management/Registration, Requests, historical scoring policy, Notification and Report/AI rollout, localization and migration/grant owner gates remain in [the plan](plan.md#cross-feature-release-gates).

See [B2 startup and acceptance commands](quickstart.md#increment-b2-local-browser-acceptance) and [implemented workflows](workflows.md#current-uc-21-implementation).


## Selective recovery from stash 027a62e

The stash contains 25 changed paths against first parent `84ffc36`. The second parent matches the first parent's tree and there is no third parent for untracked files. HEAD is `84ffc36`. The approved Phase A, B1 and B2 working tree is the recovery baseline.

| Classification | Stash paths | Recovery decision |
| --- | --- | --- |
| Already incorporated | `src/client/src/libs/backend-path.ts` | The revised allowlist already exposes the B1 activity-scoped history route. |
| Superseded by revised UC-21 | `docs/api/openapi-changes.md`, `docs/api/openapi.yaml`, `src/client/src/types/openapi.gen.ts` | Keep OpenAPI 1.8.1 and its generated types. The stash added the earlier per-session history route. |
| Superseded by revised UC-21 | `src/client/src/features/manager-participation/AttendanceResultView.tsx`, `attendance-api.ts`, `attendance-messages.ts` | The earlier picker, per-row attendance state, active old import and per-session history panel target the previous contract. The B2 editor already offers CSV/XLSX downloads using only `studentNumber`. |
| Superseded by revised UC-21 | `src/client/src/mocks/handlers/function7-attendance.ts`, `function7-attendance.test.ts` | The stashed history behavior records individual legacy attendance rows. Revised list operations use their existing B2 mocks. |
| Superseded by revised UC-21 | `src/server/src/controllers/ManagerAttendanceController.ts`, `src/server/src/repositories/AttendanceRepository.ts`, `src/server/src/routes/ManagerAttendanceRoute.ts`, `src/server/src/services/AttendanceService.ts` | B1 already provides activity-scoped attendance-list audit events. Legacy readers and retired-writer responses retain their current routes. |
| Missing and still required | `src/client/src/features/non-activity-scores/NonActivityTrainingScoresView.tsx`, `NonActivityTrainingScoresView.test.tsx`, `messages.ts` | Recovered localized confirmation time and optional audit reference on the existing UC-22 receipt. |
| Requires selective merging | `src/client/src/features/student-training-scores/TrainingScoresView.tsx`, `TrainingScoresView.test.tsx`, `messages.ts` | Recovered semester and signed-in student context plus compact, keyboard-operable contribution rows and retry. Kept Vietnamese criterion labels, Escape dismissal and the existing real-mode gate. |
| Requires selective merging | `src/client/src/components/ui/DataTable.tsx` | Added opt-in compact density and inline detail rows. Preserved B2's ReactNode column headers, default density and row click behavior. |
| Requires selective merging | `src/client/src/features/manager-participation/AttendanceResultView.test.tsx`, `src/client/src/libs/backend-path.test.ts`, `src/server/tests/integration/function7AttendanceHttp.test.ts` | Recovered template coverage on the B2 UI and scoped history assertions on the B1 API. The proxy test rejects the old history path. |
| Requires selective merging | `src/specs/001-participation-training-scores/pr-notes.md` | Record current recovery and evidence here. Retain the historical walkthrough as historical evidence. |
| Unrelated or obsolete | `src/server/tests/helpers/function7LocalDemo.ts` | The stash removed an older Administrator audit fixture. Retain the fixture and current B2 browser setup. |

The UC-22 and UC-24 presentation recovery uses existing data and feature gates. B3 remains the revised import and activity audit history UI increment. CHK028 and the shared owner gates retain their existing status.


### Recovery validation

- From `src/client`, `npm.cmd test -- src/features/manager-participation src/features/non-activity-scores src/features/student-training-scores src/libs/backend-path.test.ts "src/app/api/backend/[...path]/route.test.ts" src/components/ui/table-pagination.test.tsx src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-non-activity.test.ts src/mocks/handlers/function7-training-scores.test.ts` passed 74 tests in 10 files. The two recovered component suites also passed after restoring the existing pagination label.
- `npm.cmd run lint` and `npm.cmd exec -- tsc --noEmit` passed. Regenerating OpenAPI 1.8.1 types to a scratch file matched the checked-in types after newline normalization.
- From `src/server`, `node --experimental-transform-types --test tests/unit/AttendanceListService.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts` passed 10 tests on the isolated PostgreSQL fixture with zero skips. The run covered live audit scope and exclusion, and confirmed that the legacy writers remain retired.
- The existing [B2 acceptance script](../../server/tests/helpers/function7B2Browser.cjs) passed with real Chromium, the Next proxy, B1 API and isolated PostgreSQL. It captured 89 revised responses and verified manual attendance, stale recovery, scope, persisted lists and unchanged official participation and credits.

- Compared before-and-after hashes for the working tree. All 41 pre-existing untracked files and 34 unaffected tracked modifications match byte-for-byte. The stash still resolves as `refs/stash` at `027a62e`.
