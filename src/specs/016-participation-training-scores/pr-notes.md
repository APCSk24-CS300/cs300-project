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


## Increment B3 file import and scoped audit history

The session editor now uploads CSV or XLSX to a parsed draft before showing compatible operations. It renders server input outcomes and counts, supports repair and exclusion, and requires review of the final list before confirming. Destructive acknowledgement and the server's reason requirement use the existing draft revision. The import button requires the Manager to save or cancel pending manual edits first. Switching language reloads the saved session, including attendance changed since the editor opened.

B3 reuses `POST /activities/{activityId}/sessions/{sessionId}/previews`, the owned preview's GET/PATCH/DELETE and `POST /previews/{previewId}/confirm` below `/api/v1/manager/attendance-result`. It reads `GET /activities/{activityId}/history` for the read-only activity history panel. History accepts page and limit. Each entry shows session, operation, actor reference, timestamp, counts, reason and expandable registration references and list state/revision. The contract has no session or operation query parameters. OpenAPI remains 1.8.1 and B3 requires no production backend or migration changes.

- **Client regressions** — 93 passed across 13 files. Coverage includes both import formats, the parsed stage, operations, validation, repairs, exclusions, no-op/replay, destructive reasons, draft cancellation and expiry, stale recovery, language switching, and scoped paginated history. Existing proxy, imports, UC-22/24 and B2 manual regressions passed.
- **Server and PostgreSQL** — 15 passed, zero skipped on the disposable loopback PostgreSQL service. Both published templates staged successfully with exact `00127001` and no write before confirmation. The suite also covered write retirement, legacy evidence and official record preservation, audit filtering and rollback, and the existing verification and student-history readers.
- **Real browser** — The [B3 Chromium check](../../server/tests/helpers/function7B3Browser.cjs) passed with 116 revised Next proxy responses. It actually downloaded and used both templates. It exercised Vietnamese XLSX Create, English Add/Remove/Replace, a CSV no-op, repair and exclusion, cancellation, a 409 stale confirmation followed by fresh review, history and scope denial, reload, and activity progress. The independent PostgreSQL connection asserted the exact final student references, six committed audit deltas, and identical Participation and TrainingScore rows before and after.
- **Tasks and gates** — T013 and T019 complete. T018 and T028 retain their completed states. T005, T072 and T075 retain their open broader work, with the B3 portions validated. CHK028 and the owner release gates stay open. No task was reopened.

Run the [B3 bootstrap and browser commands](quickstart.md#increment-b3-local-browser-acceptance). For targeted automated regressions use these commands.

```powershell
# From src/client
npm.cmd test -- src/features/manager-participation src/features/non-activity-scores src/features/student-training-scores src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/components/ui/table-pagination.test.tsx src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-non-activity.test.ts src/mocks/handlers/function7-training-scores.test.ts src/mocks/handlers/manager-imports.test.ts src/mocks/handlers/admin-imports.test.ts

# From src/server with FUNCTION7_TEST_DATABASE_URL set to the disposable fixture
node --experimental-transform-types --test tests/unit/AttendanceListService.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts tests/integration/function7VerificationHttp.test.ts
```


Client lint, `npm.cmd exec -- next typegen`, ordinary `npm.cmd exec -- tsc --noEmit`, and `npm.cmd run build` passed with the existing validators and production CSS check. The sandboxed build could not reach the existing Google Fonts URLs. The same build passed when permitted to fetch the public Geist fonts. Generating types from OpenAPI 1.8.1 to scratch output matched the committed generated file.

## Increment C1 read-only participation results

### Implementation

- **Preflight** — Ran under `src/` on `feat/functional-group-7` using the current B3 and Spec Kit migration working tree. The local `speckit-implement` 1.4.7 skill and Python prerequisite helper resolved the absolute feature directory and tracked `src/.specify/` templates and Constitution v2.0.1. The requirements checklist stayed 21/21 and plan review 36/37. CHK028 is the outstanding item. The local workflow registry is present and there is no `src/.specify/extensions.yml` pre- or post-implementation hook.
- **Eligibility** — Live Manager scope and Completed status precede evidence reads. For every actual configured session, only an explicitly saved list counts, including a saved empty list. For each Confirmed registration, match the student identity to each attendee membership and count distinct, explicitly linked sessions. Compare the result with the configured integer threshold, from one through the actual configured session count. A whole valid population with no qualifying students can yield an empty proposed list. Missing links, invalid identities, ambiguous registrations, duplicate or invalid attendance, absent sessions and invalid thresholds withhold the candidate set. Legacy row evidence and unsaved previews confer no attendance or eligibility. [Evaluation](../../server/src/services/ParticipationProposal.ts)
- **Contract** — The existing OpenAPI 1.8.1 operations `getActivityParticipationProposal`, `listParticipationListVersions` and `getParticipationListVersion` are mounted under `/api/v1/manager/attendance-result/activities/{activityId}`. The Manager UI uses `/proposal` through the Next proxy. An evaluated student below threshold with no prior confirmed membership has `difference: unchanged`, a non-null `proposedAttendedCount` and null `confirmedAttendedCount`. Only retained official members contribute to `unchangedCount`. Former official members can have a null proposed count when no current registration is available. This reuses the published row shape. Proposal reads report blockers and progress with null totals and empty items when evidence cannot support evaluation. The version collection accepts GET and rejects POST with 405. The 428/412/409 semantics remain active for existing attendance writes. [Canonical contract](../../../docs/api/openapi.yaml)
- **Consistency** — The read-only, repeatable-read transaction scopes access and reads the entire evidence set. SHA-256 covers ordered configured session IDs and configuration, each saved-list state and revision, attended identities, the full Confirmed population and qualifying links, the threshold and actual completion evidence. It also binds the designated scoring semester, observed ActivityScore and ScoringPolicyVersion records, and related Participation, TrainingScore, Appeal, Recognition, ScoreChange and ScoreAdjustment evidence. The ETag additionally binds the latest official version, its audit ID, evidence key and recorded review token. The result page, page size, unsaved preview data and current clock are outside the digest. A separate evidence key supports comparison with the latest confirmed input. [Evidence query](../../server/src/repositories/ParticipationReviewRepository.ts) · [Proposal service](../../server/src/services/ParticipationReviewService.ts)
- **Versions and deadlines** — Migration 013 adds the activity-scoped version number, predecessor constraint, confirmation actor/name/time, initial lateness, evidence key, review token, scoped audit reference and immutable JSONB snapshot. PostgreSQL rejects a version gap, duplicate identities, mismatched evidence membership, and update, delete or truncate. Historical reads use stored sessions, roster evidence and participant membership. Version reads are independent of current attendance. The activity deadline uses the unique audited actual transition time plus 120 elapsed hours. Equality is on time. Unknown actual completion leaves deadline unavailable. The initial overdue obligation ends once any first official version exists, including an empty one. Changed evidence with an official version gives Pending Reconfirmation. [Migration 013](../../db/migrations/013_function7_participation_versions.sql)
- **Manager view** — The current activity detail shows the separate progress, deadline and overdue state, a bilingual unconfirmed eligibility table, and explicit prerequisite messages. The prior manual, CSV/XLSX and scoped audit-history paths remain usable. [Results view](../../client/src/features/manager-participation/AttendanceParticipationResults.tsx)

### C1 validation commands

The targeted server run passed **27 tests with zero skips** on isolated loopback PostgreSQL. This includes direct replay of 013 on a populated schema, DB immutability, historical evidence after attendance deletion, distinct sessions, same-count identity changes, policy and award input drift, and retired attendance routes. The fixture omits destructive demo migration 008. [Version storage test](../../server/tests/integration/function7ParticipationVersionsPg.test.ts) · [HTTP tests](../../server/tests/integration/function7VerificationHttp.test.ts)

```powershell
# From src/server, with FUNCTION7_TEST_DATABASE_URL set to the isolated database
node --experimental-transform-types --test tests/unit/AttendanceListService.test.ts tests/unit/ParticipationVerificationService.test.ts tests/unit/openapiContract.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts tests/integration/function7ParticipationVersionsPg.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts
npm.cmd exec -- tsc --noEmit
```

The client run passed **95 tests across 13 files**. OpenAPI type generation matched the checked-in types byte for byte. ESLint, Next type generation, ordinary project type checking and the production build including the Tailwind CSS check passed. The type check directs incremental metadata to a writable cache because the existing root `tsconfig.tsbuildinfo` returned EPERM in the sandbox. The final standard build ran with permission to access the existing Turbopack cache and fetch the application's public Geist fonts after the sandboxed build hit cache and network restrictions.

```powershell
# From src/client
npm.cmd test -- src/features/manager-participation src/features/non-activity-scores src/features/student-training-scores src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/components/ui/table-pagination.test.tsx src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-non-activity.test.ts src/mocks/handlers/function7-training-scores.test.ts src/mocks/handlers/manager-imports.test.ts src/mocks/handlers/admin-imports.test.ts
npm.cmd run gen:api
npm.cmd run lint
npm.cmd exec -- next typegen
npm.cmd exec -- tsc --noEmit --tsBuildInfoFile node_modules/.cache/c1-client.tsbuildinfo
npm.cmd run build
```

### Real API, PostgreSQL and browser evidence

The real Next production client and Express API passed the headless Chromium acceptance. Four browser proxy proposal responses returned HTTP 200. Progress moved from 0/2 to 1/2 and then 2/2 after saving an empty second list. Deleting that list returned progress to 1/2 and withheld the candidate set. The Manager saw the blocked Vietnamese view, the unconfirmed English eligibility table, the initial deadline and both owner prerequisites. Repeated reads agreed across pages. An off-page identity swap changed the ETag from `9MlE-AQ8…` to `f9D0U0wV…` while the first page and eligible count of two stayed identical. Direct PostgreSQL comparison preserved four legacy Participation rows and one TrainingScore row exactly. The versions table stayed empty throughout. [Browser check](../../server/tests/helpers/function7C1Browser.cjs) · [Reproduction](quickstart.md#increment-c1-local-acceptance)

The isolated storage test inserted versions 1 and 2 through fixture SQL, with an empty version 2. Version 1 was still returned with identical fields at the API after its live list was deleted and after version 2 was inserted. The first current version suppressed initial overdue, and deleting a list changed the result state to Pending Reconfirmation while retaining its deadline and official version. The latest version and full proposal ETag both advanced when the isolated fixture added version 2. [Storage test](../../server/tests/integration/function7ParticipationVersionsPg.test.ts)

The existing B3 browser check passed against the C1 backend with 87 revised proxy responses. The browser downloaded and imported both templates, including the leading-zero student number, and exercised bilingual attendance editing, stale review, reload and scoped history. PostgreSQL confirmed the expected members, six audit deltas and identical Participation and TrainingScore rows. [B3 browser check](../../server/tests/helpers/function7B3Browser.cjs)

### Release gates and proposed C2

CHK028 remains open. `SCORING_CONFIGURATION_REQUIRED` reflects the missing owner-approved fixed historical policy and unique designated-semester activity binding. `AWARD_INTEGRATION_UNAVAILABLE` reflects the missing common Requests award guard and authoritative independent-credit provenance. Observed policy and award inputs are included in the local digest and confirmation readiness fails closed. Activity Management and Registration still own legacy completion provenance, required-session link completeness, responsible Manager and cutoff rules. The migration and grant rollout, compatible UC-23/24, Report and AI readers, and the shared notification and locale integrations remain release gates. [Owner gates](plan.md#cross-feature-release-gates) · [CHK028](checklists/plan-review.md#reviewer-disposition)

Propose C2 after owner alignment. Validate the historical policy contract and shared award identity in isolated fixtures. Develop authorized conditional confirmation and reconfirmation under the activity lock, with replay, atomic version/Participation/credit reconciliation, audit, and rollback and concurrency coverage. Coordinate affected readers, migration/grants and Requests evidence before enabling a production route. [Task checkpoint](tasks.md#increment-c1-checkpoint)

## Increment C2a scoring and award foundations

### Owner dependency readiness

| Dependency | Readiness | Repository evidence and remaining integration |
| --- | --- | --- |
| Activity Management | Implemented but requires integration | The Activity Management writer persists `scoring_semester_id`, uses the Activity lock and writes the actual database wall-clock completion to the transition audit in the same transaction. `ActivityManage` can have several assignees. Legacy actual completion and retention, accountable Manager and the approved single activity criterion still need owner evidence. [Repository](../../server/src/repositories/ManagerActivityRepository.ts) · [Activity migration](../../db/migrations/003_activity_management.sql) |
| Registration | Implemented but requires integration | The repository serializes activity registration changes with the Activity lock. `RegistrationSession` persists selected links with composite same-activity foreign keys. C2a uses explicit links, including in real PostgreSQL tests. Owner verification remains for completeness of required/flexible-window links and roster cutoff. A fixture or calendar fallback cannot establish those facts. [Repository](../../server/src/repositories/RegistrationRepository.ts) · [Registration service](../../server/src/services/RegistrationService.ts) · [Schema](../../db/registration_schema.sql) |
| System Administration and scoring policies | Missing authoritative owner evidence | UC-30 creates and activates semester-scoped versions with weight, range and semester-cap fields, and checks legacy award references. `ActivityScore` links an activity to multiple possible versions with activity-level base points. The approved fixed criterion value, aggregation maximum and single effective historical activity binding have no published implementation in the checkout. [Admin configuration](../../server/src/repositories/AdminConfigRepository.ts) · [Policy and ActivityScore schema](../../db/schema.sql) · [BR-SCO-19/20](../../../docs/analysis-and-design/business-rules.md#L112) |
| Academic semesters | Implemented and verified | The `Semester` table carries date boundaries and the Activity has an explicit scoring-semester FK. The administrator lookup evaluates calendar dates in Vietnam. Isolated SQL/HTTP verifies a cross-semester activity uses its designated term during delayed processing. An activity with a null designation remains blocked. [Admin lookup](../../server/src/repositories/AdminLookupRepository.ts) · [Activity migration](../../db/migrations/003_activity_management.sql) · [C2a integration tests](../../server/tests/integration/function7ActivityAwardsPg.test.ts) |
| Historical faculty | Missing authoritative owner evidence | `Student.faculty_id` represents the current row. No semester membership ledger or explicit verified Student Affairs faculty grant was identified. This gates affected UC-22 and Requests authorization. UC-21 activity scope uses the existing Manager assignment. [Student schema](../../db/schema.sql#L133) · [Faculty prerequisite](data-model.md#policy-and-faculty-prerequisites) |
| Requests and Appeals | Blocked by another functional group | The schema constrains missing-score Appeals to a valid Activity ID and constrains approved rows to reviewer, time and response evidence. The server mounts no Requests approval or award writer. CHK028 remains open and paired database tests use controlled fixture writers. [Appeal schema](../../db/schema.sql#L292) · [Server mounts](../../server/src/app.ts) · [Requests boundary](contracts/participation-training-scores-api.md#requests-integration-boundary) |
| External Recognition | Missing authoritative owner evidence | `RecognitionRequestDetail` stores internal/external classification and proposed target term. `Recognition` binds the submitting student and policy triple and `TrainingScore` binds its source to that same triple. Those FKs do not establish approval and consistency with the request target on their own. Requests must supply the real external decision/writer and semester provenance. [Recognition and score schema](../../db/schema.sql#L361) |
| TrainingScore and ScoreAdjustment | Implemented but requires integration | The existing XOR/FKs, source-plus-criterion uniqueness and adjustment-to-ScoreChange linkage persist evidence. Migration 014 adds the student/activity identity. The historical seed records five effective points with a five-to-six change and a +1 adjustment. Requests must certify how retained adjustments line up with effective values and their authorized scope before correction. [Schema](../../db/schema.sql#L392) · [Historical seed](../../db/seed_entities.sql) · [Migration 014](../../db/migrations/014_function7_activity_award_claims.sql) |
| UC-23 | Implemented but requires integration | The mounted owned list/detail now uses the latest official snapshot for evaluated population, membership and confirmed attendance. Real HTTP tests cover supported legacy outcomes and reads during Pending Reconfirmation. The real correction audit producer and transition parity remain with T027/T076. [Reader](../../server/src/repositories/ParticipationHistoryRepository.ts) · [Version/read test](../../server/tests/integration/function7ParticipationVersionsPg.test.ts) |
| UC-24 | Missing implementation within Function 7 ownership | The shared semester endpoint is real. The score summary and contribution drill-down use MSW, and the server aggregation consumes controlled evidence. A real owned proof-bearing repository and mounted reads remain under T055/T057. [Mounted routes](../../server/src/routes/StudentParticipationRoute.ts) · [Aggregation](../../server/src/services/StudentTrainingScoreService.ts) |
| Shared audit | Implemented and verified | `writeAudit` uses the caller's transaction and migration 002 protects update/delete. Attendance save/delete and integrity findings already use the shared log, and migration 013 validates the scoped confirmation reference for version fixtures. C2b must use that same transaction and establish the actual producer conventions. [Audit repository](../../server/src/repositories/AdminAudit.ts) · [Migration 002](../../db/migrations/002_system_admin.sql) · [Version audit constraint](../../db/migrations/013_function7_participation_versions.sql) |

### Implemented foundations and credit provenance

- The policy adapter resolves exactly one owner-published activity binding for `Activity.scoring_semester_id`. It checks the applied criterion/version/semester against an activated stored version scheduled and activated by the start of the designated term in Vietnam. It accepts exact storage-compatible fixed points and a positive criterion maximum. A missing, incompatible or ambiguous binding withholds readiness. The activity, owner response and database version drive resolution. Managers supply no policy value, processing time plays no part, and aggregate caps apply only in the score reader. The app has no owner source wired. [Policy adapter](../../server/src/services/Function7Policy.ts) · [Policy tests](../../server/tests/unit/Function7Policy.test.ts)
- Migration 014 records an immutable `(student_id, activity_id)` key with one linked score, applied policy, fixed amount, approval reference and explicit origin. An internal missing-score Appeal claim also needs its approved, matching Appeal and a lawful Participation-backed score under the existing XOR. The trusted shared entry point locks the Activity in the caller's `READ COMMITTED` transaction, checks for existing or questionable awards before invoking credit creation, and validates the inserted score before linking it. Both future writers must use the same entry point or an equivalent coordinated database guard. The real database race used two controlled writers and observed PostgreSQL blocking the second until the first committed. The second found the winning score and skipped credit creation. Raw service fixture points above the criterion cap remained intact. [Migration](../../db/migrations/014_function7_activity_award_claims.sql) · [Claim repository](../../server/src/repositories/ActivityAwardRepository.ts) · [Race test](../../server/tests/integration/function7ActivityAwardsPg.test.ts)
- The pure reconciliation primitive plans invalidation or reactivation only for a proven participation-derived claim and retains the same score ID. An independent internal Appeal claim survives loss of participation eligibility. External Recognition keeps its own source identity and remains outside internal activity claiming unless it asserts a conflicting internal relationship. Approved adjustment and ScoreChange records are retained. An adjustment-bearing participation claim that would change lifecycle is held for an owner decision on its effective amount. The UC-24 aggregation fixture counts compatible adjustments through effective points once and withholds a mismatched amount. [Credit effect primitive](../../server/src/services/ParticipationCredit.ts) · [Aggregation tests](../../server/tests/unit/Function7ScoreAggregation.test.ts)
- An existing Participation FK alone leaves credit unattributed. Migration 014 quarantines established duplicate Participation scores with metadata and no selected score. Read-time checks also withhold conflicting Recognition rows explicitly linked to an internal activity. No activities, participations, training credits, adjustments or approvals are reclassified or rewritten. Isolated populated and fresh-feature schemas passed direct replay, unique claims, rollback on invalid claim and equality checks for the retained database rows. Reviewed deployment must inventory real duplicate/unattributed rows and preserve the evidence for disposition. [Migration and preservation tests](../../server/tests/integration/function7ActivityAwardsPg.test.ts)

### CHK028 owner request

**Open.** The checklist asks who can confirm a lawful award or adjustment source for an approved internal Appeal under the Participation/Recognition XOR, including when no score exists. Requests owns that decision and the producer. Provide the following for joint review and an isolated paired-writer test. [CHK028](checklists/plan-review.md#reviewer-disposition) · [Requests contract](contracts/participation-training-scores-api.md#requests-integration-boundary)

1. The actual submission and approval code or internal contract with a mandatory valid Activity ID, Student ID and reviewer authority. Provide the audited evidence that establishes eligibility and permits use or creation of the matching Participation when a missing-score Appeal has no source. Supply the rejection behavior for absent/conflicting activity, student, Participation or policy evidence.
2. The same-tx integration for the shared Student + Activity claim, using the Activity's designated semester and approved historical policy. Show an actual race against participation, exact retry, existing-credit handling and requalification with one stable score. Show approved decision provenance beyond the Participation FK for an independent award and prove it survives participation invalidation.
3. The approved existing-score adjustment contract and writes for the ScoreChange/ScoreAdjustment linkage, reviewer/decision identity, effective amount and history. Include the retained five/six/+1 mismatch case, with the authorized resolution process for discrepancies. For external Recognition, show an approved external request, Recognition ID, matching student and policy/target semester and separate uniqueness. Confirm alignment with the older UC-25 internal Recognition and later-semester design.

### Proposal and reader integration

- Eligibility and scoring readiness remain independent. The existing HTTP shape supplies `SCORING_CONFIGURATION_REQUIRED` and `AWARD_INTEGRATION_UNAVAILABLE` as appropriate. Known quarantines carry `DATA_INTEGRITY_VIOLATION` while a valid eligible workset stays visible. The whole-activity ETag binds validated policy and meaningful claim/conflict evidence in the scoped repeatable-read transaction. Pagination, live clock and unsaved previews remain outside the digest. Empty claim storage preserves C1 digest compatibility. Official version GETs remain available with any readiness blocker. The versions collection's write attempt still returns 405. [Proposal service](../../server/src/services/ParticipationReviewService.ts) · [Evidence query](../../server/src/repositories/ParticipationReviewRepository.ts)
- UC-23 uses stored membership and evidence during Pending Reconfirmation. Before the first version, revised attendance yields pending/overdue or unavailable evidence and leaves supported already-official legacy Participation visible. The latest official population excludes unreviewed registrations from definitive outcomes. An eligible official member without active Participation is an integrity finding. Further rollout requires verifying the correction audit convention and actual official writer outcomes. UC-24 still needs a real owned reader linking active dependent credit, approved independent Appeals, external Recognition and approved adjustments. Staff and both AI projections still read legacy award joins and require compatible predicates before shared writer activation. [UC-23 projection](../../server/src/services/ParticipationHistoryService.ts) · [Staff score read](../../server/src/repositories/AdminReportRepository.ts) · [Local AI](../../db/ai_schema.sql) · [Supabase AI](../../supabase/migrations/20261130090000_ai_assistant.sql)

### C2b readiness criteria

C2b can proceed in an explicitly isolated test environment with a controlled historical policy source, fixture-approved claims and disposable data. Production remains gated. Before acceptance, the locked transaction must revalidate live Manager scope, reliable completion, complete saved attendance and qualifying links, all historical policy and award evidence, and the exact whole-activity token. Tests must prove stale requests, replay, unchanged evidence, concurrent writers, empty versions, audit failures and complete rollback across version, Participation, credit and adjustment effects. Readers must continue serving the latest committed result as new attendance changes, and must preserve independent credits through invalidation and requalification.

Before shared activation, resolve CHK028 and T065/T066/T068 with actual owner evidence, address ambiguous legacy sources and adjustment semantics, and coordinate the shared write guard, runtime grants, Supabase packaging, and UC-23/24, Report and AI projections. T071/T072/T075 remain open for target-environment validation and integrated UC-21 acceptance. PDF, notifications and other owner release tasks retain their existing scope. [Task disposition](tasks.md#increment-c2a-checkpoint)

### C2a validation commands

The serial server run on disposable loopback PostgreSQL 19 passed **72 tests with zero skips**. The real Express routes were tested against OpenAPI with database-backed fixtures. The UC-30 and Registration regression suites also exercise their HTTP contracts with test stores. Fixture migrations include 012/013 and explicitly apply/replay 014 on the new award cases. The fixture omits demo migration 008. A parallel exploratory run exposed migration 002's schema-unqualified catalog lookup for `activated_at` when disposable schemas coexist. The serial run avoids that owner migration issue. [Regression suite](../../server/tests/integration/function7ActivityAwardsPg.test.ts) · [Catalog lookup](../../db/migrations/002_system_admin.sql#L49)

```powershell
# From src/server, with a dedicated loopback function7_test database
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55474/function7_test'
node --experimental-transform-types --test --test-concurrency=1 `
  tests/unit/AttendanceListService.test.ts tests/unit/ParticipationVerificationService.test.ts `
  tests/unit/ParticipationCredit.test.ts tests/unit/ParticipationHistoryService.test.ts `
  tests/unit/Function7Policy.test.ts tests/unit/Function7ScoreAggregation.test.ts `
  tests/unit/Function7Boundary.test.ts tests/unit/openapiContract.test.ts `
  tests/integration/function7ActivityAwardsPg.test.ts tests/integration/function7AttendanceHttp.test.ts `
  tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts `
  tests/integration/function7ParticipationVersionsPg.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts `
  tests/integration/adminConfig.test.ts tests/integration/registration.test.ts tests/unit/ManagerActivityRepository.test.ts
npm.cmd exec -- tsc --noEmit
```

The client run passed **98 tests across 14 files**. Server and client type checking and client ESLint passed. API generation reproduced the existing types byte for byte. The client type check disabled incremental output after the sandbox returned EPERM for writing its cache. Browser and production-build evidence in the C1 checkpoint is from that checkpoint. [C1 browser evidence](#real-api-postgresql-and-browser-evidence)

```powershell
# From src/client
npm.cmd test -- src/features/manager-participation src/features/non-activity-scores `
  src/features/student-training-scores src/features/student-participation src/libs/backend-path.test.ts `
  'src/app/api/backend/[...path]/route.test.ts' src/components/ui/table-pagination.test.tsx `
  src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-non-activity.test.ts `
  src/mocks/handlers/function7-training-scores.test.ts src/mocks/handlers/manager-imports.test.ts `
  src/mocks/handlers/admin-imports.test.ts
npm.cmd run lint
npm.cmd run gen:api
npm.cmd exec -- tsc --noEmit --incremental false
```

## Increment C2b atomic participation confirmation

### Implementation and activation

- **Activation boundary** — The existing OpenAPI operation and schemas cover the writer. The Manager route factory mounts the conditional POST only when its server composition supplies `ParticipationVerificationService`. `src/server/src/app.ts` uses the default read-only composition. There is no request-controlled activation and the normal app reports `canConfirm: false` and returns 405 on the version collection POST. The C2b browser harness mounts the real route in a test-only loopback Express process with an explicitly disposable database, the real access middleware, and controlled policy and award fixtures. [Route and normal app](../../server/src/routes/ManagerParticipationReviewRoute.ts) · [Isolated composition](../../server/tests/helpers/function7LocalDemo.ts)
- **Transaction and locks** — `READ COMMITTED` starts with the Activity row lock shared by Attendance, Registration, Activity Management and cooperating award writers. Next, the transaction locks and revalidates the actor and activity scope, pins the stored semester/policy and applicable Participation, TrainingScore, ScoreChange, ScoreAdjustment and Appeal rows, and re-reads the full ordered evidence. The transaction applies Participation and credit changes, creates the scoped confirmation audit, writes the immutable version/snapshot and finally records the request receipt. A failure at any step rolls back those effects together. Confirmation time comes from the database after validation. Initial lateness is measured strictly after 120 hours from the actual completion, with equality on time. [Transaction service](../../server/src/services/ParticipationVerificationService.ts) · [Reconciliation repository](../../server/src/repositories/ParticipationRepository.ts)
- **Conditional requests and replay** — A missing strong `If-Match` yields `428 PRECONDITION_REQUIRED`, stale whole-activity evidence yields `412 PRECONDITION_FAILED`, and a matching review with an unmet prerequisite yields the applicable `409` code. The digest includes off-page identities, configured sessions, saved-list revisions, registration links, completion, historical policy, awards and latest version. Migration 015 keeps immutable request receipts bound to the scoped actor, activity, reviewed token and explicit request body. An exact authorized retry returns its original version and counts. A fresh confirmation of unchanged committed evidence adds only its technical replay receipt, with zero new domain effects or audit events. The reviewed token and post-reconciliation evidence digest are recorded separately. [Version and receipt repository](../../server/src/repositories/ParticipationListVersionRepository.ts) · [Migration 015](../../db/migrations/015_function7_participation_replays.sql)
- **Official reconciliation** — Initial confirmation can publish an empty list. Reconfirmation retains still-eligible identities, creates eligible Participation and credit when lawful, invalidates only dependent credit via the Participation lifecycle, and restores the original Participation and award on requalification. The writer preserves approved independent internal Appeal and external Recognition credit. It retains structurally supported adjustments with their original amounts and provenance, and holds a dependent credit lifecycle change when approved adjustment semantics are unresolved. Conflicting or unattributed legacy evidence blocks the write. Snapshots retain reviewed inputs, membership, credit IDs and dispositions, actor, timing and compact counters. [Award repository](../../server/src/repositories/ActivityAwardRepository.ts) · [Lifecycle and adjustment checks](../../server/src/repositories/ParticipationRepository.ts)
- **Manager and student reads** — The Manager sees the latest official version separately from the proposal and can open Confirm or Reconfirm only on authoritative backend readiness in real mode. The dialog captures the reviewed ETag. Uncertain responses can be retried with the same intent, and 412 reloads the proposal for explicit review. Activity operation history includes committed version events at the stored confirmation time. UC-23 serves the previous official outcome through Pending Reconfirmation, including after a live registration leaves Confirmed status. It uses the newly committed snapshot and correction marker after publish. UC-24 still needs its owned live reader. Report and AI compatibility remains an owner-coordinated release gate. [Manager results](../../client/src/features/manager-participation/AttendanceParticipationResults.tsx) · [UC-23 read](../../server/src/repositories/ParticipationHistoryRepository.ts)

The C2b changes span the review controller and route, policy and award repositories, reconciliation, version and history repositories, and the Manager result, history and proxy code. Migration 015 is the sole new schema migration. Configurable isolated setup, PostgreSQL and browser harnesses, and the Manager and proxy regression tests capture acceptance. [Controller](../../server/src/controllers/ParticipationReviewController.ts) · [Manager transport](../../client/src/features/manager-participation/attendance-api.ts) · [Proxy allowlist](../../client/src/libs/backend-path.ts) · [Database migration order](../../db/README.md)

### Verification and recovery

- **PostgreSQL and HTTP** — 76 tests passed with zero skips on localhost PostgreSQL 19. The tests exercise the real Manager controller and canonical envelopes, initial and empty versions, reviewed and unchanged replay, forbidden and out-of-scope callers, an off-page same-count stale review, a missing list, a saved-empty list, invalid links, missing policy, legacy ambiguity, held adjustment history, and the disabled normal composition. The database comparisons verify immutable versions, saved-list deletion leaving the latest version readable, preserved Recognition and Appeal credit, and score ID reuse. Applying 015 again on populated receipt storage preserved the records and one migration ledger entry. [PostgreSQL tests](../../server/tests/integration/function7ParticipationPg.test.ts)
- **Races and rollback** — Concurrent initial submissions report one publication. A replay and reconfirmation identify their respective committed results. The database tests observe waiting confirmation behind the actual attendance writer and a controlled Appeal writer, and behind concurrent changes to the approved policy and adjustment rows. They verify stale responses and one award identity during requalification. Fault injection after Participation, TrainingScore, AuditLog, version and receipt inserts showed complete rollback. An observer saw the previous committed state while the writer was paused after version insertion. A failed reconfirmation preserved the previous version, participation, credits, adjustments and the saved attendance. [Concurrency and rollback tests](../../server/tests/integration/function7ParticipationPg.test.ts)
- **Browser and client** — Headless Edge/Chromium passed against the Next production build, real proxy and final isolated backend. The three browser POSTs returned 412, 200 and 200. The UI refreshed the stale English review, confirmed Version 1, then reconfirmed in Vietnamese for Version 2. A separate PostgreSQL connection verified two versions, expected claims and retention of the original score. The client regression run passed 99 tests across 14 files, including uncertain response retry with the same body and If-Match, fresh review on 412, and B1–B3/C1 coverage. Client ESLint, ordinary server/client type checks and production Next/Tailwind CSS checks passed. OpenAPI type generation reproduced the existing types byte for byte. [Browser script](../../server/tests/helpers/function7C2bBrowser.cjs)
- **Recovery** — The pre-interruption server result and browser pass were recovered. The type check exposed `Map.groupBy` incompatibility with the server TypeScript target, which was replaced with typed grouping. The final server suites and browser were rerun after the late backend changes. The interrupted run left a dedicated browser schema and loopback processes, with zero open transactions observed in the original databases before the rerun. Using separate databases resolved the early migration 002 catalog interference. The initial production build hit a Windows EPERM on an existing `.next` cache file. The approved standard production build completed successfully. No shared database was used.

### C2b validation commands

```powershell
# From src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55475/function7_test_integration'
node --experimental-transform-types --test --test-concurrency=1 `
  tests/unit/AttendanceListService.test.ts tests/unit/ParticipationVerificationService.test.ts `
  tests/unit/ParticipationCredit.test.ts tests/unit/ParticipationHistoryService.test.ts `
  tests/unit/Function7Policy.test.ts tests/unit/Function7ScoreAggregation.test.ts `
  tests/unit/Function7Boundary.test.ts tests/unit/openapiContract.test.ts `
  tests/integration/function7ActivityAwardsPg.test.ts tests/integration/function7AttendanceHttp.test.ts `
  tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts `
  tests/integration/function7ParticipationVersionsPg.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts `
  tests/integration/function7ParticipationPg.test.ts tests/integration/adminConfig.test.ts `
  tests/integration/registration.test.ts tests/unit/ManagerActivityRepository.test.ts
npm.cmd exec -- tsc --noEmit
```

The client used the [C2a regression, lint, generation and type-check commands](#c2a-validation-commands), including the updated Manager and proxy tests. The exact demo, browser and `npm.cmd run build` commands are in the [C2b isolated quickstart](quickstart.md#increment-c2b-isolated-acceptance).

### Task disposition and Phase D boundary

T022 and local T027 are complete. T005, T020, T021, T025, T026, T032–T034, T064–T066, T068, T071, T072, T075 and T076 retain partial coverage or release gates. No task was reopened. CHK028 remains open under the original [Requests owner evidence request](#chk028-owner-request). The program still needs the authoritative Activity Management and Registration contracts, designated-term policy publication, Requests' lawful missing-score and adjustment handling, paired production-grade writers, reader compatibility and target migration/grant verification before any shared activation. [Task checkpoint](tasks.md#increment-c2b-checkpoint)

C2b is complete locally and Phase D can start separately with the isolated fixture. Phase D covers the latest official list and history selector, bilingual latest-only PDF, reminder and overdue delivery tied to the original deadline and first official version, and shared localization and mock parity. Those items have not started in C2b. Shared enablement and T075 require the applicable owner approvals and target-environment checks.

## Increment D1 official Participation List

- The Manager's Participation Results area opens a read-only bilingual dialog when an official version exists. It displays the activity and version, latest or historical status, confirmation time in Vietnam time, confirmer, total participant count, and the selected snapshot's student numbers, names and attended-session counts. The most recent version opens by default. A stored empty version has its own state. No confirmed version shows a separate message on the activity page. [Official Participation List](../../client/src/features/manager-participation/OfficialParticipationList.tsx) · [Results entry point](../../client/src/features/manager-participation/AttendanceParticipationResults.tsx) · [Activity refresh](../../client/src/features/manager-participation/AttendanceResultView.tsx)
- The dialog reuses `listParticipationListVersions` and `getParticipationListVersion` via the existing Next proxy. History and snapshot participants use independent server pagination. The API has no version search parameter, so the labeled filter applies to the current participant page and leaves the confirmed total from the snapshot unchanged. Refreshing history preserves an explicitly selected earlier snapshot, and returning to latest uses the newest collection entry. Version switches isolate requests so late responses from another version cannot replace the visible rows. The shared dialog handles Escape and focus return, and the shared states handle loading, failed reads and retry. The UI suppresses version detail after a scope denial. [Manager transport](../../client/src/features/manager-participation/attendance-api.ts) · [Canonical operations](contracts/participation-training-scores-api.md#attendance-and-verification)
- Official reads use immutable snapshots and remain available during Pending Reconfirmation, including after a saved Attendance List is deleted. No migration, route activation or writer change was needed. The default app still rejects the version collection POST with 405. MSW serves scoped, paginated stored versions and tests missing, single, multiple, empty, pending and deleted-attendance cases. Its confirmation route stays disabled. [MSW handlers](../../client/src/mocks/handlers/function7-attendance-lists.ts) · [Component tests](../../client/src/features/manager-participation/OfficialParticipationList.test.tsx)
- Chromium on the Next production build passed **12 proxied official GETs** and **three isolated confirmations**. The fixture moved from no version to Version 1, retained Version 1 after a same-count attendance change, and opened Version 2 by default after reconfirmation. The English and Vietnamese views switched between versions, filtered the selected page and read Version 2 after deleting a saved list. After completing attendance again, Version 3 rendered as a confirmed empty list. The real service returned 404 for out-of-scope and missing versions and 403 for the student. Separate PostgreSQL reads compared complete version, Participation, TrainingScore, claim and audit rows before and after opening, filtering and switching. The rows matched across read-only actions. [Browser acceptance](../../server/tests/helpers/function7D1Browser.cjs)
- The serial server run passed **26 tests with zero skips**, including the immutable GET contract and the C2b transaction regression suite. The client run passed **103 tests across 15 files**, including history and participant pagination, unavailable and forbidden responses, retry, rapid switch, history refresh, keyboard dismissal and bilingual states. Both project type checks, client ESLint and production Next/Tailwind checks passed. The sandboxed build hit a Windows cache permission error before the approved standard rerun passed. API generation reproduced the existing types byte for byte. [PostgreSQL read assertions](../../server/tests/integration/function7ParticipationVersionsPg.test.ts)

### D1 validation commands

```powershell
# From src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55475/function7_test_d1'
node --experimental-transform-types --test --test-concurrency=1 `
  tests/unit/openapiContract.test.ts tests/integration/function7AttendanceHttp.test.ts `
  tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts `
  tests/integration/function7ParticipationVersionsPg.test.ts tests/integration/function7ParticipationPg.test.ts `
  tests/integration/function7ParticipationHistoryHttp.test.ts
npm.cmd exec -- tsc --noEmit
```

The client used the [C2a regression, lint, generation and type-check commands](#c2a-validation-commands), which include the added popup test file through the Manager feature directory. The `npm.cmd run build` and browser commands are in the [D1 quickstart](quickstart.md#increment-d1-isolated-acceptance).

### D1 task disposition and D2 scope

T030 remains complete. The D1 slices of T005, T021, T033–T035, T072 and T075 passed. Those tasks still contain PDF or integrated acceptance work. No whole task was newly closed or reopened. CHK028 remains open. Authoritative Activity Management, Registration, policy and Requests integration, target grants and reader rollout remain the existing release dependencies. [D1 task checkpoint](tasks.md#increment-d1-checkpoint) · [Requests evidence request](#chk028-owner-request)

D1 completed the version viewer. Combined D2 covers latest-only PDF export and the initial verification notification workflow documented below.

## Combined D2 PDF export

- The existing `exportLatestParticipationList` operation serves `GET /api/v1/manager/attendance-result/activities/{activityId}/export`. The optional `language` selects Vietnamese or English and defaults to Vietnamese. The attachment uses `participation-list-{activityId}-v{version}.pdf`, `application/pdf`, `Content-Language`, `Cache-Control: no-store` and `nosniff`. The version and participant population are loaded from one immutable row in a scoped repeatable-read transaction. Rendering takes place after the read transaction. Before first confirmation the operation returns `409 INVALID_STATE`.
- The popup uses the authenticated Blob client and shared download helper. It shows preparation, successful download initiation, retry and authorization or missing-version feedback. The action remains latest-only with a pinned historical version and an active filter. MSW exercises the same scope, language, binary headers and latest version or empty selection with a labeled development PDF fixture.
- Chromium on the Next production build used the isolated C2b backend and PostgreSQL. It made 14 proxied version GETs, three confirmation POSTs and six successful PDF downloads. The proxied export returned 409 before first confirmation, 404 for the out-of-scope Manager and 403 for the student. Chromium saved Version 1 in both languages, retained Version 1 while Pending Reconfirmation, exported Version 2 with Version 1 and its filter still selected, retained Version 2 after deletion, and downloaded empty Version 3. Independent database reads found identical versions, participation, credits, claims and audit across read-only actions.
- `pdftotext -enc UTF-8 -layout` and `pdftoppm -r 115 -png` independently verified the Vietnamese and English downloads, the empty file, and the seven-page 130-participant Vietnamese render fixture. Visual inspection covered both Version 1 pages, the empty page and a continuation page with repeated headers. Both languages preserved the wrapped name “Nguyễn Thị Ánh Dương Phạm Trần Đỗ Hồ Huỳnh Võ Lê Hoàng Vũ Đặng”. Extraction confirmed the first and last student numbers and repeated headers across the large file. Keeping Noto Sans precomposed glyphs fixed a dropped dot-below accent discovered during extraction. The local PDFs and raster/text evidence are in `src/server/node_modules/.function7-pg/d2-evidence/`.
- Source changes cover the [review route](../../server/src/routes/ManagerParticipationReviewRoute.ts), [controller](../../server/src/controllers/ParticipationReviewController.ts), [scoped review read](../../server/src/services/ParticipationReviewService.ts), [PDF renderer](../../server/src/services/ParticipationExportService.ts), [shared PDFKit layout](../../server/src/services/export/pdfReport.ts), [popup](../../client/src/features/manager-participation/OfficialParticipationList.tsx), [API client adapter](../../client/src/features/manager-participation/attendance-api.ts), [Next path allowlist](../../client/src/libs/backend-path.ts), and [MSW handlers](../../client/src/mocks/handlers/function7-attendance-lists.ts). The existing OpenAPI operation, PDFKit, bundled Noto Sans, Next response-header allowlist and Blob transport required zero new runtime dependencies. [PDF unit and extraction tests](../../server/tests/unit/ParticipationExportService.test.ts) · [HTTP suite](../../server/tests/integration/function7VerificationHttp.test.ts) · [Chromium harness](../../server/tests/helpers/function7D1Browser.cjs)

## Combined D2 initial verification notices

- The bounded evaluation runner selects Completed activities without an official version. It locks Activity, queries version absence again and uses the same audited Completed predicate and 120 elapsed-hour interval as the revised reads. The reminder opens exactly 24 hours before the deadline and includes equality. Overdue opens strictly afterward. A runner recovering past the reminder window creates eligible overdue work. It reports missing, malformed, ambiguous or future completion evidence as unavailable. Attendance, configuration and reconfirmation do not supply a new anchor.
- The recipient source must return the single accountable Manager. The evaluation validates this identity against the active Manager role, `attendance.record`, current activity assignment and activity scope in the locked transaction. The source also supplies the optional locale. Vietnamese is the fallback and English is supported. The message contains the activity and Vietnam-time deadline. The existing `Notification.activity_id` carries activity context for the owner UI.
- Migration 016 adds `VerificationNotice`, keyed by the completion AuditLog identity and notice kind, with one referenced Notification. The marker, in-app Notification and pending email intent commit together. The shared Activity lock serializes with first confirmation, including an empty version. A confirmed version committed first suppresses creation. A legitimately queued notice committed first is retained. Retrying after failure or a lost acknowledgement observes the persisted record and does not create a second notification. The isolated test injects a pending-intent insert failure and verifies rollback of all three records before retry.
- Seven isolated PostgreSQL tests demonstrated due boundaries including audit microseconds, batch continuation, reassignment between notice kinds, missing evidence, concurrent scheduler workers, restart in a fresh Node process, an early empty confirmation, a later on-time confirmation and a late confirmation, unchanged records after attendance deletion and both orders of the confirmation race. The delivery rows were `pending`. The checkout has producers for shared Notification and NotificationDelivery storage. Activity Management has no authoritative accountable-assignee field or interface. UC-17 still needs its production scheduler, Manager presentation and link integration, and external email provider retry/dispatch. Shared locale comes from UC-08. There is no shared runner activation in this increment.
- Source changes cover the [notice service](../../server/src/services/ParticipationNoticeService.ts), [notice repository](../../server/src/repositories/ParticipationNoticeRepository.ts), [deadline and Vietnam-time helper](../../server/src/helper/verificationTime.ts), [attendance repository](../../server/src/repositories/AttendanceListRepository.ts), [version repository](../../server/src/repositories/ParticipationListVersionRepository.ts) and [migration 016](../../db/migrations/016_function7_verification_notices.sql). Migration 016 was applied and replayed in the disposable fixture and recorded once. Supabase packaging and grants remain under T071. [Notice integration tests](../../server/tests/integration/function7ParticipationNotices.test.ts) · [Migration inventory](../../db/README.md)

## Combined D2 validation and release gates

| Check | Result |
| --- | --- |
| Serial server suite on PostgreSQL 19 | 712 total. 708 passed, zero failed, four skipped. The skips were three Activity Discovery persistence cases and one Profile persistence case requiring their separate database settings. All Function 7 cases ran. |
| Final PDF HTTP and notice PostgreSQL suites | 13 passed, zero failed or skipped. |
| Focused PDF rendering and existing PDF report regression | Eight passed, zero failed or skipped. |
| Targeted Function 7 client and proxy tests | 83 passed across 10 files, zero failed or skipped. |
| Full client suite | 1,044 passed and six failed across 124 files, with zero skips. The six failures also reproduced in the `cf51b02` Git archive with the same dependencies. Four cover older semester label expectations and two cover Manager Reports mock expectations. The baseline reproduction had 29 passes and the same six failures. |
| API generation, server/client TypeScript, client ESLint, Next production build and CSS | Passed. The Windows sandbox denied access to the existing Turbopack cache, and the approved standard build retry succeeded. Client TypeScript passed with incremental cache writes disabled. |
| Chromium and independent PDF inspection | Six downloads, 14 official reads, three confirmations, three negative proxy checks, and four representative page renders inspected. |
| Normal application on a separate disposable database | Completed attendance with `hasProposal: true` and `canConfirm: false`. Confirmation returned `405 METHOD_NOT_ALLOWED` and export returned `409 INVALID_STATE` with zero versions. |

Commands and fixture setup are in the [Combined D2 quickstart](quickstart.md#combined-d2-isolated-acceptance). No shared database or external notification recipient was used. The normal app has no notification runner or confirmation writer mounted. [Task disposition](tasks.md#combined-d2-notification-checkpoint)

## E1 isolated reader and mock evidence

| Lifecycle evidence | Observed reader results |
| --- | --- |
| Before the first version with both lists saved | Manager proposal has two eligible students. UC-23 reports pending and withholds live attendance evidence. Staff verified count is zero and the AI score view is empty. The controlled personal calculation includes the approved 6.00 external Recognition in semester 1. |
| Version 1 with dependent and independent credit | UC-23 shows verified with one session. Both staff reports count two active Participation rows. Manager sees two awards. Admin averages 10.92 across three students, or 8.92 under the organization filter that excludes external Recognition. AI reports one confirmed-evidence session and Participation-linked amounts of 12.75 and 14.00. The personal calculation preserves the 12.75 source amount and applies the 10.00 criterion cap to the aggregate. |
| Attendance edit, Pending Reconfirmation and list deletion | The Manager proposal changes or becomes unavailable. Official reader results, stored versions and awards remain at Version 1. Corrected stays false on the versioned UC-23 record even if a scoped legacy correction audit is added. A current registration absent from the version receives an unavailable state. The existing versioned result survives an evaluated registration's live status change. |
| Reconfirmation to an empty Version 2, invalidation, Appeal and adjustment | UC-23 reports `not_eligible`, zero committed sessions, and Corrected for the original participant. Both staff verified counts fall to zero. Manager retains one award, Admin averages 5.00 across four students, and AI retains the independent 14.00. UC-24 fixture evidence retains the 6.00 external Recognition and the independent 14.00 effective amount, with the 1.25 adjustment shown once as provenance. System Administration still counts all three historical awards. |
| Requalification in Version 3 | UC-23 returns to verified and keeps the Corrected badge. The dependent credit reappears with the original `score_id`, without changing stored award values and policy bindings. Version 1 retains the same stored JSON. |
| Unsupported historical evidence and duplicate internal activity awards | The existing staff and AI legacy projections retain historical data where provenance is unresolved. The authoritative controlled score result withholds totals for both unresolved attribution and cross-term duplicate identity. Confirmation rejects both cases before creating a version. A confirmed member missing Participation gets the existing owned Missing Record response and one integrity finding. |
| Forced transaction rollback | A trigger paused the real writer at the replay insert after Participation, credit, audit and version writes in the transaction. Independent connections saw the entire prior state, including versioned UC-23 evidence, AI, report and score results. The trigger then raised an error. The transaction returned the canonical 503, retained the prior state and permitted a fresh successful retry. |

The cross-functional code changes are limited to `ManagerReportRepository` and `AdminReportRepository` predicates, and migration 017 for the two existing AI views. Staff report routes, data sources, scopes and formulas remain the existing ones. Manager attendance still comes from live `Attendance` and Manager credit is limited to Participation-linked rows. Admin credit includes Recognition under its existing filters. AI registration uses the official snapshot after publication and retains its legacy pre-version count. Its caller still binds the user ID. AI credit remains Participation-backed. System Administration's three `TrainingScore` existence queries retain historical awards. [Report and AI inventory](workflows.md#e1-official-result-readers) · [PostgreSQL tests](../../server/tests/integration/function7OfficialReadersPg.test.ts) · [Numbered SQL](../../db/migrations/017_function7_official_ai_readers.sql) · [Staged Supabase equivalent](../../supabase/pending/20261207090000_db_017_function7_official_ai_readers.sql)

The mock activity `UC21-E1-CONFIRM` supports the same API shape for whole-activity preconditions, initial confirmation, empty versions, Pending Reconfirmation, retention and requalification, unchanged receipt and exact actor-scoped replay. Both language dialogs and the latest-only download run through the existing client and handlers. The fixture PDF carries committed participants and session evidence and uses Helvetica transliteration for visible Vietnamese glyphs, with Unicode text for extraction. The real PDF keeps the D2 production font and Chromium coverage. Existing normal application proposal and confirmation gating remain in force. [Mock writer](../../client/src/mocks/handlers/function7-attendance-lists.ts) · [Mock lifecycle tests](../../client/src/features/manager-participation/OfficialParticipationList.test.tsx) · [D2 Chromium evidence](#combined-d2-validation-and-release-gates)

### E1 changed files

- Server readers and calculation. [ParticipationHistoryRepository.ts](../../server/src/repositories/ParticipationHistoryRepository.ts) · [ManagerReportRepository.ts](../../server/src/repositories/ManagerReportRepository.ts) · [AdminReportRepository.ts](../../server/src/repositories/AdminReportRepository.ts) · [StudentTrainingScoreService.ts](../../server/src/services/StudentTrainingScoreService.ts)
- Server validation. [function7OfficialReadersPg.test.ts](../../server/tests/integration/function7OfficialReadersPg.test.ts) · [function7ParticipationVersionsPg.test.ts](../../server/tests/integration/function7ParticipationVersionsPg.test.ts) · [Function7ScoreAggregation.test.ts](../../server/tests/unit/Function7ScoreAggregation.test.ts)
- Manager UI and client validation. [AttendanceParticipationResults.tsx](../../client/src/features/manager-participation/AttendanceParticipationResults.tsx) · [AttendanceResultView.test.tsx](../../client/src/features/manager-participation/AttendanceResultView.test.tsx) · [OfficialParticipationList.test.tsx](../../client/src/features/manager-participation/OfficialParticipationList.test.tsx)
- Fixtures and mock transport. [function7-verification.ts](../../client/src/mocks/db/function7-verification.ts) · [function7-attendance-lists.ts](../../client/src/mocks/handlers/function7-attendance-lists.ts) · [participation-pdf.ts](../../client/src/mocks/utils/participation-pdf.ts)
- Database. [017 numbered migration](../../db/migrations/017_function7_official_ai_readers.sql) · [Supabase equivalent](../../supabase/pending/20261207090000_db_017_function7_official_ai_readers.sql) · [Migration order](../../db/README.md)
- Feature evidence. [Tasks](tasks.md) · [Workflows](workflows.md) · [Quickstart](quickstart.md) · [Implementation readiness](implementation-readiness.md) · this PR record.

### E1 validation

| Command | Result |
| --- | --- |
| Serial focused server command in the E1 quickstart, with `NODE_OPTIONS=--experimental-transform-types` and PostgreSQL 19 on loopback | 184 passed, zero failed or skipped. Includes both new cross-consumer cases, all Function 7 PostgreSQL suites, existing Reports and Registration services, AI, configuration, import, shared identity, PDF, notices and OpenAPI regressions. |
| Focused client command in the E1 quickstart | 98 passed in 14 files, zero failed or skipped. Includes the dedicated mock write, Vietnamese and English dialogs, latest-only export and authenticated proxy headers, UC-23 history, and UC-22 non-activity transport regression. |
| `npm.cmd run gen:api`, server and client `tsc --noEmit`, client `eslint .`, and `npm.cmd run build` | Canonical OpenAPI stays at 1.8.1. API generation, type checks, lint, production build and compiled CSS checks passed. |
| `node --experimental-transform-types tests/helpers/function7LocalDemo.ts` and `npm.cmd run start -- --hostname 127.0.0.1 --port 3009`, followed by authenticated requests through the production proxy | Anonymous proposal returned 401. Both attendance lists saved through the proxy with conditional headers. The normal app returned `hasProposal: true`, `canConfirm: false`, confirmation 405, export 409 and zero official versions. |
| Mock PDF sample inspected with `python -B -X utf8 -` | Verified cross-reference offsets, two PDF pages and 41 original Vietnamese participant strings in `ActualText`. The installed `pdftotext` could not initialize its MiKTeX user directory in the sandbox. The real PDF visual and extraction checks remain covered by D2. |

The known D2 full-client baseline has four older semester-label expectation failures and two Manager Reports mock expectation failures. D2 reproduced all six against `cf51b02`. E1 used the focused regression set above. [Commands](quickstart.md#increment-e1-isolated-acceptance) · [Baseline record](#combined-d2-validation-and-release-gates)

### E1 owner and rollout gates

- **Requests and reviewer** — CHK028 still needs owner-approved missing-score Appeal evidence and the authorized paired writer. `ManagerReportRepository.trainingScores.awards`, `AdminReportRepository.trainingScores.awards` and `ai_my_score_v` exclude invalidated credit only when `ActivityScoreAwardClaim` identifies that exact score as claimed with `origin = 'participation'`. The existing exposure of unclaimed legacy score rows stays in those scoped projections. Requests and the reader owners need to decide whether each affected retained score is independently approved, participation-derived, or unresolved, and how to handle conflicting effective amounts such as the five/six/+1 fixture before rollout. A bare Participation FK, an unlinked approved Appeal, or an inferred amount provides insufficient attribution. [CHK028 evidence request](#chk028-owner-request)
- **Activity Management and Registration** — `ManagerActivityRepository.transition` already records locked wall-clock `completedAt`. Confirm accepted legacy audit provenance, the accountable Manager assignment beyond general activity scope and the completeness of selected/required session links. `RegistrationService.cancelByManager` presently uses the last session end. The Registration owner must align the activity-start cutoff and supply the real producer regression. [Release gates](plan.md#cross-feature-release-gates)
- **System Administration and policy** — Approve the authoritative publication of one criterion, designated semester, fixed value, cap and historical policy version. Existing policy metadata and activity links are verified inputs, with approved binding supplied through the owner adapter. [Policy adjustment boundary](data-model.md#policy-and-faculty-prerequisites)
- **UC-08, UC-17 and Activity Management** — Confirm the shared locale source, accountable recipient, scheduler, notice presentation and delivery/retry ownership. E1 revalidated the isolated D2 queue without dispatching external email. [D2 initial notices](#combined-d2-initial-verification-notices)
- **DB, Reports and AI** — Confirm reader-first rollout, underlying prerequisites 009–016, equivalent Supabase timestamp and grants for views, claims and snapshots. Test the owner-approved packaging and roles against the real target permissions before activating the shared writer. E1 used only disposable loopback PostgreSQL. The Supabase equivalent shares the same logical `schema_migrations` entry and remains outside the active migration directory. [E2 scope and acceptance](implementation-readiness.md#increment-e2-scope-and-acceptance)

Phase D is complete within its supported local scope. CHK028 stays open. The outstanding gates cover accountable Manager selection and legacy completion evidence, shared UC-08 preference, UC-17 runner and delivery integration, authoritative Activity/Registration, policy and Requests inputs, target migration packaging and grants, and reader compatibility. [Owner dependencies](workflows.md#owner-dependencies-and-release-gates)

## E2 recovery checkpoints

- The cached Compose image initialized a disposable PostgreSQL 18.7 instance. `db/migrate.sh` recorded 001–017 and skipped all 17 on the second run. API generation and the real-mode Next build passed. After the window closed, the PostgreSQL 18 container and Edge debugger remained reachable; the server and Next needed restarting. The PostgreSQL 19 fallback was stopped.
- The populated upgrade passed on PostgreSQL 18.7. Forcing 017 to fail with the claim relation absent rolled back the first view replacement and the ledger entry. Applying 012–017 and replaying both the numbered SQL and the pending counterpart preserved legacy rows and migration timestamps.
- The benchmark recovered both runs. Batching award evidence reduced the 250-participant proposal from 521 to 23 SQL calls and the median from 633 ms to 34 ms. New awards still use the existing per-award guard.
- The restricted application login passed both migration/security cases on PostgreSQL 18.7. A separate disposable database replayed all active timestamped Supabase SQL, then 009–017 and the pending 017 equivalent. The ledger held 17 logical entries. `ai_gateway` could read the two views and received SQLSTATE `42501` on the raw version table. The active Supabase grants still exclude `app_runtime` from the new attendance and version tables. Neither `anon` nor `authenticated` inherited access to the checked view and claim table.
- Both Chromium runs passed after restart. The normal B3 run captured 87 revised proxy responses, used both templates and committed six audit deltas. The controlled run captured 14 official GETs, four confirmations and six bilingual PDFs. It verified safe 412 handling, exact replay, an empty official version, requalification of the original award and retention of the independent claim.

### E2 validation and acceptance

| Check | Actual outcome |
| --- | --- |
| Fresh PostgreSQL 18.7 | The cached Compose database image ran the standard init script on a fresh instance. All numbered files 001–017 applied; `db/migrate.sh` then skipped 17 of 17. The 001–008 baseline includes demo replacement 008, which depends on seed lookups and a semester. The disposable app passed `/health`. The normal Compose service names and volumes were avoided by running the same database image and mounts in a dedicated container. |
| Populated migration and restricted runtime | Two test cases passed with `node --test --test-concurrency=1 --test-reporter=spec tests/integration/function7MigrationsPg.test.ts`. Tested 012–017 ledger writes/replay and atomic rollback, restricted legacy FKs, and an actual `LOGIN NOINHERIT` application role without superuser, role administration or RLS bypass. Tested account and scope revocation, missing permission, owner-only history, exact replay, PDF/export access, retired attendance writes and persisted notices. Version, claim and replay mutations, awarded points, audit and ledger writes outside the granted actions were denied. Required SQL row locks use narrow update-column grants in this fixture. |
| Supabase preparation | Applied 22 active timestamped files in order in a standalone PostgreSQL 18.7 database with local Supabase-style roles and an `extensions` schema. Applied numbered 009–017, replayed pending 017, and verified the same 17 ledger entries. AI gateway view reads succeeded with no raw snapshot grant. New table grants, final timestamp placement and managed-target checks remain open. [Target procedure](quickstart.md#e2-target-preflight) |
| Serial full server suite | `node --test --test-concurrency=1 --test-reporter=spec 'tests/**/*.test.ts'` with `NODE_OPTIONS=--experimental-transform-types` and explicit isolated database settings. 713 passed, zero failed, four skips for unrelated Activity Discovery and Profile persistence fixtures. The first run had two public-landing 503s because those cases used the default application database. Both passed with `DB_HOST`, `DB_PORT` and `DB_NAME` pointed at the initialized isolated database, including in the full rerun. |
| Client regression | Focused `npm.cmd test -- …` in the E2 quickstart scope passed 111 tests in 16 files, including locale fallback, navigation, UC-21 real/mock parity, UC-23, aggregation UI fixtures and proxy. The full `npm.cmd test` run before adding the two locale test cases passed 1,046 and reproduced the six known D2 baseline failures in semester labels and Manager Reports mocks. |
| Build and API | `npm.cmd run gen:api`, server `tsc --noEmit`, client `tsc --noEmit --incremental false`, `eslint .`, and the real-mode `npm.cmd run build` including the production CSS check passed. OpenAPI remains 1.8.1. Evidence is from the working tree on `cf51b02` plus the existing B1–E1 and E2 changes. |
| Browser attendance and normal app | `function7B3Browser.cjs` passed in the real Next production build and Express against PostgreSQL 18.7. Bilingual manual create, CSV/XLSX upload, add/remove/replace, repair, exclusion, cancel, stale review recovery, scope and scoped audit history passed. A complete proposal in the normal app still returned `canConfirm: false`, official POST returned 405, deprecated verification POST returned 404, and PDF returned 409 with zero versions. |
| Browser official workflow | `function7D1Browser.cjs` passed with isolated policy and Appeal adapters. From authenticated discovery, it measured the queue, confirmed and replayed Version 1, preserved official credit through Pending Reconfirmation and attendance deletion, downloaded Version 2 while viewing Version 1, published empty Version 3, and restored the same dependent award in Version 4. It compared committed rows and checked owned student history, participant and Manager scopes, and bilingual PDF text and headers. |

Full DB comparisons from the E1 integration suites ran on the final E2 revision. They cover approval provenance, Recognition, adjusted amounts, duplicate and unresolved awards, policy/history, and a forced rollback while concurrent readers observe the previous committed state. The isolated writer and the fixture grant recipe do not activate shared confirmation. [Commands](quickstart.md#increment-e2-isolated-acceptance) · [Owner register](implementation-readiness.md#deferred-owner-decisions-before-shared-activation)

Next logged an image-cache `EPERM` for a generated cache file in the workspace sandbox. Both browser scripts and their PDF and proxy assertions completed successfully. The E2 server, Next, dedicated Edge debugger and disposable PostgreSQL container were stopped after validation. The test and benchmark logs remain in the ignored fixture directory.

### E2 performance

Measured on Node 22.20.0 on Windows with an AMD Ryzen 9 7945HX and loopback PostgreSQL 18.7 in Docker. The benchmark used 81 completed activities and an activity with 350 confirmed registrations across three sessions. It reviewed 250 manual rows, parsed 350 rows each in CSV and XLSX, confirmed 250 participants, removed 20, and generated a 230-participant PDF. Three serial samples include local HTTP and contract validation for each repeated operation. Confirmation and batch measurements are single committed runs. Query counts include transaction and scope calls as recorded by the driver. [Benchmark](../../server/tests/helpers/function7E2Performance.ts)

| Operation | Observed milliseconds | SQL calls per sample |
| --- | ---: | ---: |
| Completed discovery page 2 | 14–17 | 11 |
| Activity detail | 37–48 | 14 |
| Session roster filter | 31–36 | 13 |
| 250-row manual review | 55–77 | 25 |
| 350-row CSV preview, 4,094 bytes | 55–58 | 25 |
| 350-row XLSX preview, 4,350 bytes | 62–66 | 25 |
| Whole-activity proposal, 250 eligible | 33–43 | 23 |
| Initial confirmation, 250 new awards | 1,832 | 1,797 |
| Reconfirmation proposal, 250 claims | 43–46 | 23 |
| Reconfirmation, 20 invalidations | 168 | 67 |
| Historical version page 2 | 13–21 | 12 |
| Latest Vietnamese PDF, 230 participants | 668–830 | 12 |
| Verification notice batch, 80 due | 1,160 | 1,441 |

The separate before/after comparison reduced proposed award reads from 521 to 23 queries and initial confirmation from 2,295 to 1,797 queries. Initial confirmation still spends most of its SQL calls on the guarded creation of each new award. Notification processing preserves one locked transaction per activity. Every measured HTTP request fell under the three-second Vision NFR-PER-01 threshold for this fixture. The single completed-queue browser run was ready in 287 ms against the two-second NFR-PER-02 threshold. Component tests cover visible loading feedback for NFR-PER-03, and the batched read addresses NFR-PER-08. These results characterize the isolated run rather than managed-target latency, concurrent load, system-wide error rates or click-to-paint performance. [Vision criteria](../../../docs/requirements/vision-document.md#performance-requirements)

### E2 files and migration disposition

- Award evidence batching. [ActivityAwardRepository.ts](../../server/src/repositories/ActivityAwardRepository.ts) · [ParticipationRepository.ts](../../server/src/repositories/ParticipationRepository.ts)
- Migration, runtime, browser, benchmark and locale checks. [function7MigrationsPg.test.ts](../../server/tests/integration/function7MigrationsPg.test.ts) · [function7E2Performance.ts](../../server/tests/helpers/function7E2Performance.ts) · [function7B3Browser.cjs](../../server/tests/helpers/function7B3Browser.cjs) · [function7D1Browser.cjs](../../server/tests/helpers/function7D1Browser.cjs) · [locale.test.ts](../../client/src/features/participation-shared/locale.test.ts)
- Migration inventory and acceptance records. [DB README](../../db/README.md) · [Tasks](tasks.md) · [Workflows](workflows.md) · [Quickstart](quickstart.md) · [Readiness](implementation-readiness.md)

E2 added no numbered migration. Existing 001–017 and the pending Supabase equivalent stayed in place. Shared database updates, external notification delivery, owner approval and writer activation remain deferred.

## M2/M3 isolated dev integration

Integrated E2 `5a67a9e6454ccf82cb3d2b317b6e037ceaf6e325` and pinned dev `de4ddf24ea22543b858b17ed65944de5b4e4cace` on `integration/function7-dev-de4ddf2` at `D:/Software/cs300-project-f7-integration`. The E2 validation above predates this merge. The committed Constitution v2.0.1 governs this integration.

| Conflicted paths | Resolution |
| --- | --- |
| `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/client/src/types/openapi.gen.ts` | Retained both parents' operations and component names. Published combined OpenAPI 1.10.0 and regenerated client types from the canonical file. |
| `src/client/package.json`, `src/client/package-lock.json` | Retained upstream Markdown packages and Function 7 `read-excel-file@9.3.20`. Verified the combined lock with `npm ci`. |
| `SideNav.tsx`, `DataTable.tsx`, `navigation.ts`, `navigation.test.ts`, `backend-path.ts` | Retained calendar, notifications, settings, shared UI animation and loading progress. Kept the Function 7 links, compact and expandable tables, development locale, and scoped proxy shapes alongside the pinned upstream routes. Existing authenticated multipart and conditional download forwarding remain in use. |
| `src/client/src/mocks/db/store.ts` | Runs both upstream account-permission migration and Function 7 fixture setup. Adds owned-read codes to the Student ceiling and provisions legacy mock accounts on introduction of an absent code. Existing explicit revocations persist on repeated reads. |
| `src/server/src/repositories/ManagerActivityRepository.ts` | Writes both the upstream organization change origin and the timestamp captured under the completion lock. Those values support the existing audit readers and the Function 7 proposal deadline. |
| `src/db/README.md` | Reconciles full-basename ordering, the two historical permission states, the AI schema prerequisite and the pending hosted package. |

Function 7 now shares the upstream effective-permission SQL. Transaction-time validation pins the current account grant and role ceiling alongside activity scope. A Student's own read is bounded by the active identity and account permission. UC-21 retains `attendance.record` and Manager scope. The existing mock-only UC-22 path retains `score.submit` and the shared account predicate. The normal server has no fixture policy provider. The HTTP regression observes `canConfirm: false` and rejects unsupported confirmation writes.

The lexical runner accepts shared 008 and 009 prefixes. The E2 upgrade bridge runs before pinned permission 008 so its initial account copy recognizes existing Student defaults. The new account catalogue runs before the historical Function 7 009 and introduces the two student-only codes when absent. The already published `009_function7_previews.sql` and pinned upstream migrations retain their original bytes. Its original role defaults work for newly created students under the upstream account trigger. A seed-after-009 target still requires a reviewed grant plan. Migration 017 originated in local commit `76e8cde6412877833fdc71b811757bfc4e7ad6ef`, appears on no fetched remote branch, and had only the recorded disposable E2 application evidence. The amendment appends the upstream `activity_id` in place. Migration 018 recovers the prior E2 upgrade order where upstream 009 overwrote the official registration evidence after 017 had been recorded. Both paths retain owners and ACLs, the existing legacy fallback and the origin-based score predicate. The three hosted equivalents stay pending.

| Validation | Result |
| --- | --- |
| Cached `pgvector/pgvector:pg18-trixie` Docker, standard initialization and `sh /myhcmus-db/migrate.sh` | PostgreSQL 18.7. Fresh initialization recorded 25 distinct migrations. Re-running the ledger process applied zero. |
| Exact populated E2 chain followed by combined runner, direct compatibility replay, and account checks | 17 baseline entries plus 8 new entries, then zero on rerun. Fingerprints for Activity (20 rows), Registration, Participation, TrainingScore and ParticipationListVersion stayed identical. Six Student-owned grants migrated. Revocation survived direct permission replay and a new Student received both read defaults. SQL verified `activity_id:text` in column 8 and the official snapshot dependency. |
| Isolated hosted-schema replay with `psql -v ON_ERROR_STOP=1`, pending SQL and `supabase/tests/ai_activity_search.sql` | Thirty active files applied, then the Function 7 prerequisites and all pending counterparts with direct replay. The existing `ai_gateway` role successfully queried the activity exclusion. `app_runtime` could select upstream account and ceiling tables. RLS was enabled and runtime SELECT was absent on `ParticipationListVersion`, `ActivityScoreAwardClaim` and `VerificationNotice`. |
| Server `node --test --test-concurrency=1 --test-reporter=spec` | 165 passed across 29 focused files, zero failed or skipped. Included live permission and ceiling revocation before confirmation, creator and owned scope, normal gating, official versions, credit and rollback, UC-24 aggregation, Manager and Admin Reports, AI, notifications and calendar. |
| Canonical YAML parse and comparison, `npm run gen:api` twice | 118 unique paths, 151 unique operation IDs, and 1,330 resolved local references. Matched every parent method/path/operation ID and component key. The two outputs had identical SHA-256 `980b1d99c64ebb63d89c38fa0e8cbe44df9385f48768e919790e1fa9e0a7566a`. |
| `npm ci` (client and server), both `npx --no-install tsc --noEmit`, `npm run lint`, `npm run build` | Passed. The Next production build and CSS gate passed. Next reported a multiple-lockfile root advisory. |
| Focused client Vitest | 84 passed across eight files covering live account permission mocks, creation defaults, navigation, proxy transport, and the existing UC-22/24 mock paths. |
| Full client `npm test` | The final full run before adding the single focused score revocation case had 1,245 passes and three failures. The two Manager Reports mock expectation failures reproduced on the archived E2 parent. The Settings text-size rule flagged the same fixed pixels in `ChatMarkdown.tsx` on the archived dev parent. The four previously failing semester-label cases passed the focused merged and dev runs. An intermittent mock avatar body-read error also reproduced on E2 and was absent from the final full run. |

The focused results and owner findings support the local integration checkpoint. Managed target grant and RLS review, reader-first packaging, notice integration, policy and Requests provenance still require the exact owner artifacts in the [deferred decision register](implementation-readiness.md#deferred-owner-decisions-before-shared-activation). CHK028 and existing task gates stay open. RES-000 continues to govern independent sequencing.

The staged compatibility paths pass `git diff --cached --check`. Comparing the complete merge to E2 also reports three blank lines at EOF inherited byte-for-byte from pinned dev in Settings PR notes, the client test setup and the remote schema migration.

M4 scope is full post-merge acceptance on the integrated revision. Re-run the real Express and Next browser lifecycle for Manager and Student, bilingual flows, uploads, stale and replay behavior, immutable history and latest-only PDF, report and AI comparisons, isolated grants and target packaging, and the performance baseline. Keep the production activation assessment separate from fixture acceptance. Track the three parent-baseline client failures with the affected teams. UC-22 F1 and full UC-24 remain future work.

## M4 post-merge acceptance

Validated integration merge `3585859a29a929eeca52716bd75894b0cc502a09` with the final M4 test coverage. No merge-induced runtime regression was identified. M4 changed only acceptance harnesses and tests to close coverage gaps. E2 and M2/M3 evidence above describe their respective earlier checkpoints. The Version 2 decisions were held for F0.

| Check | Actual result |
| --- | --- |
| Normal Express and production Next with headless Edge 158.0.4370.61 | `function7B3Browser.cjs` passed with 87 revised proxy responses and six scoped audit deltas. It verified real authentication, scoped UI, both templates, Vietnamese Create, English Add/Remove/Replace, invalid-row repair and exclusion, cancel, stale recovery, read-only official baseline and preserved leading zeros. A saved empty second list allowed a complete proposal with `canConfirm: false`. Conditional write was 405, deprecated verification and the real UC-22 preview path were 404, PDF was 409 and no version or award mutation occurred. `createApp` has no Additional Awards writer and the canonical contract has no such operation. |
| Controlled Express and production Next through the same Chromium engine | `function7D1Browser.cjs` exercised incomplete and stale evidence, V1 exact replay and unchanged-evidence no-op, Pending Reconfirmation, historical view, deletion, valid empty V3 and V4 requalification with original claims and independent credit. It checked 14 browser version GETs, four publishing operations, scope 404/403 and six actual localized PDF downloads with headers and content. A Student then signed in and opened the owned, corrected official record and attendance detail after filtering by semester and activity. The new assertion uses the existing production Vietnamese default. Express `/health` returned 200 with the fixture database up on each pass. |
| Live account grants and scope, UC-23 and shared readers | Serial Function 7 PostgreSQL/HTTP suites passed. They verified scoped completion ordering before pagination, whole-activity revisions, revoked drafts and roles/ceiling changes, disabled users, Student grant independence, owned and concealed results, semester/activity filters, corrected and missing records, supported legacy reads, and unchanged-evidence receipts. UC-23, Manager/Admin Reports, AI and controlled UC-24 kept source-specific totals and saw only prior committed state across the forced rollback. |
| Notice persistence, deadlines and UC-17 leases | The deterministic suite used both merged notification migrations. It verified the actual-completion 120-hour deadline, reminder at 96 hours, strict overdue, durable deduplication, authorized resolver, suppression for any committed first version, rollback of the notification/marker/intent, and application of a single valid upstream delivery lease. No worker or external delivery was started in the acceptance process. |
| Standard migration inventory and hosted rehearsal | `docker exec function7-m45-pg18 env MIGRATE_DB=myHCMUS sh /myhcmus-db/migrate.sh` showed 25 recorded basenames and applied zero on rerun. `ai_activity_search.sql` passed under `ai_gateway` on both local deployments. Hosted-style replay ran the 30 active timestamped files. Reused M2/M3 populated-upgrade, pending counterparts and account replay evidence because the migrations are byte-identical to that merge. |
| Full server `node --test --test-concurrency=1 --test-reporter=spec 'tests/**/*.test.ts'` | 841 cases, **836 passed**, zero failed and five skipped. All Function 7 persistence suites ran. Separate environment settings were missing for three Activity Discovery persistence cases, one Profile persistence case and the separate calendar performance benchmark. |
| Full client `npm test -- --reporter=json --silent=true --outputFile=node_modules/.m45-client.json` | 1,249 cases, **1,245 passed**, four failures, zero skipped. Two Manager Reports mock expectations and the intermittent Profile mock avatar body-read error reproduced on E2. The fixed-size ChatMarkdown Settings assertion reproduced on pinned dev. Semester label cases passed. No unrelated assertion or behavior was changed to remove these failures. |
| Production build and types/contract | The real-mode `npm run build` and CSS gate passed, and `npx --no-install tsc --noEmit` passed on the final server tests. Reused M2/M3 client TypeScript, lint, canonical OpenAPI validation and byte-identical API generation because their source inputs are unchanged. Next logged its multiple-lockfile advisory. |

### M4 performance compared with E2

Used the E2 harness on Windows with Node 22.20.0, AMD Ryzen 9 7945HX and loopback PostgreSQL 18.7 Docker. Both runs used 81 completed activities, 350 registrations and three sessions. The HTTP/contract timing covers three serial samples per repeatable operation. Confirmation and notice batch are single live executions. Driver call counts include transaction and scope calls. Both files represent 350 data rows. The M4 workbook was 4,114 bytes versus 4,350 at E2.

| Operation | E2 ms | M4 ms | SQL calls, both runs |
| --- | ---: | ---: | ---: |
| Completed queue page 2 | 14-17 | 13-17 | 11 |
| Activity detail | 37-48 | 33-39 | 14 |
| Session roster filter | 31-36 | 30-35 | 13 |
| 250-row manual review | 55-77 | 56-84 | 25 |
| 350-row CSV | 55-58 | 57-61 | 25 |
| 350-row XLSX | 62-66 | 60-77 | 25 |
| Proposal, 250 eligible | 33-43 (median 34) | 34-44 (median 35) | 23 |
| Initial confirmation, 250 new awards | 1,832 | 1,744 | 1,797 |
| Reconfirmation proposal | 43-46 | 43-44 | 23 |
| Reconfirmation, 20 invalidations | 168 | 162 | 67 |
| Historical version read | 13-21 | 14-22 | 12 |
| Latest PDF, 230 participants | 668-830 | 636-798 | 12 |
| Notices, 80 due | 1,160 | 1,156 | 1,441 |

The first M4 Chromium queue was ready in 303 ms versus 287 ms at E2. The final controlled browser repeat measured 305 ms. Every measured HTTP sample was below the three-second Vision NFR-PER-01 limit, and the queue sample was within the two-second NFR-PER-02 limit. Loading/progress was observed in the browser and the client suite retains loading tests (NFR-PER-03). The unchanged proposal query count confirms batching survived the merge (NFR-PER-08). Initial guarded individual award writes still dominate SQL calls. These isolated measurements do not validate managed-target latency or concurrent load. [Vision requirements](../../../docs/requirements/vision-document.md#performance-requirements)

## M5 technical reassessment and M6 handoff

The user-supplied standalone Version 2 report was found and read. The [technical source inventory](m5-source-handoff.md) records the runtime/schema distinction, immutable policy metadata conflicts, the evidence and award identity limits, and precisely what Q08, Q10, Q12 and Q13 still need. The hosted-style policy schema contains six tables with RLS and SELECT-only application access. Standard numbered PostgreSQL contains none of those extra tables. An isolated rolled-back SQL test accepted an internal Manager submission reference and denied an `app_runtime` update. Existing deployment grant and reader-first conditions remain explicit. No Version 2 business rule, application behavior, table structure or applied migration changed.

M4/M5 provide a validated local checkpoint for the separate M6 operation. CHK028 and all applicable owner-dependent task gates stay open. The full production authorization and shared release decision remain pending. RES-000 and the revised roadmap are recorded in [readiness](implementation-readiness.md#next-checkpoint-and-f0-prerequisites). No F0 rebaseline or later implementation was begun.


## F0 scoring rebaseline

F0 records the Resolution V2 architecture, additive OpenAPI 1.11.0 changes and regenerated client types. E2 and M4 acceptance stays attributable to its original revisions. Revised scoring acceptance and owner gates remain open. See [implementation readiness](implementation-readiness.md#f0-disposition-and-f1-scope).

## F1 policy foundation checkpoint

- Passed 113 focused tests with zero failures or skips, and server TypeScript validation. R01–R29 independently cover all 74 rules. A01–A40 and C01–C14 use controlled normalized inputs. The legacy policy and criterion aggregation regressions passed.
- U12 passed on disposable PostgreSQL 18 for numbered fresh and populated upgrade, hosted-style schema compatibility, replay, drift rejection, unchanged evidence, immutable definitions/bindings and restricted binding writes. The payload is the original policy key, 29 sections and 74 rules.
- OPEN combinations remain review-only when encountered. These include same-event 4.2/4.3 overlap, mixed competition roles, ambiguous cross-section identity, legacy fractions and unresolved provenance. No automatic orientation deductions or historical owner facts are inferred.
- Deferred F2/G/H lifecycle, writer, owned reader and browser cases retain their original scope. Managed-target U12 and Q08/Q10/Q12/Q13/CHK028 remain owner-gated.

## F2a evidence foundation checkpoint

Numbered 021 and pending hosted 20261207093000 add review and receipt, current state and immutable event history. Local PostgreSQL 18 passed nine tests including the parent case, with zero failures or skips. Normalized L01–L07 and L11–L19 cover stable identities, immutable corrections, revocation, typed zero/unknown, replay, races, rollback and live faculty revalidation. Local numbered/hosted parity and server TypeScript validation passed. Full import/repair, HTTP/UI, production authority and managed grants remain gated or assigned to later slices.

## F2b UC-22 checkpoint

- Passed five isolated PostgreSQL HTTP tests, including the parent case, with canonical OpenAPI 1.11.0 response assertions. Manual, CSV and XLSX produced equivalent ready rows and committed receipts. Repair, exclusion, authority failures, exact replay, conditional requests, corrections and revocations were exercised.
- Passed 48 focused component, MSW and proxy tests and both TypeScript checks. Legacy criterion mock operations retain their wire semantics. L01-L12 and L15-L22 have direct or carried-forward coverage. L13/L14 retain the F2a concurrent-write and rollback results.
- INT-01/03/08 remain open for production policy, faculty and managed evidence access. Existing F1/F2a acceptance carries forward. No new migration applies to this checkpoint.

## G owned score checkpoint

- Passed 10 focused server tests, including real isolated PostgreSQL HTTP with canonical OpenAPI 1.11.0 response validation. Covered U01-U05 and U07-U09 and parameterized O01-O04. Verified prior interpretation retention, duplicate cross-term detection, linked evidence and adjustments counted once, and unavailable legacy totals withheld.
- Passed 21 focused bilingual UI, MSW legacy compatibility and proxy allowlist tests. Server and client TypeScript checks passed. Equal-value occurrences over a rule cap show the effective rule subtotal and leave individual attribution unspecified.
- Base rule mappings and approved external effects remain controlled. U06 paired owner acceptance and INT-01/04/07 remain gated; U10-U12 retain earlier evidence or their assigned later increments. This checkpoint adds no migrations or grants.
- Final G alignment verified O01-O04 through the shared occurrence rule and isolated F2 confirmation/G reads. Competing cross-rule submissions serialize on the student occurrence; an equivalent cross-semester claim is held. A reviewed reassignment requires selecting revocation and replacement together. The focused checks preserve v2.1 behavior and v2.2 approved additive groups. Passed 14 server tests and seven affected client tests, both TypeScript checks, and OpenAPI response validation. No schema or historical binding change.


## H1 activity scoring checkpoint

- Numbered 022 and pending hosted 20261207094000 have identical SQL. Isolated PostgreSQL 18 verified application on both tracks, populated replay and preservation of bindings, scores and official versions. Restricted users cannot read the sidecars by default. Binding and score-link immutability and historical revision mismatch checks passed.
- H01?H03, H11, H13, H15?H16 and U10 passed through the real UC-21 HTTP contract and persisted G reader. Tests exercised the three modes, exact replay, forced link-write rollback, unchanged confirmation, latest PDF while reconfirmation was pending, stable score identity, alias deduplication and the distinction between a compatible adjustment and a Q13 amount conflict.
- Passed 31 focused PostgreSQL/HTTP cases, including four notice persistence and lock-order checks, existing UC-21 award and PDF checks, the affected F2 occurrence guard and G read/contract checks. Passed 17 focused UC-21 frontend tests and both TypeScript checks. Existing E2/M4/M6/F1/F2/G acceptance remains attributable to its original checkpoints.
- T025/T032 activity adaptation, T034 mode presentation and T055 real base mapping are complete locally. H2 Additional Awards and owner gates remain open, including Q08/Q10/Q12/Q13, CHK028 and INT-01/02/03/04/05/07/08. Shared application composition still has no confirmation writer.


## H2 Additional Awards checkpoint

- H04?H10, H12, H14, H17?H18 and U10 passed locally. H18 uses a controlled activity-specific cap fixture. O01?O04 were exercised through additive roles and achievements, stable contestant correction, and overlapping writer tests. Covered exact replay, forced payload rollback, valid fallback, an unregistered organizer and withheld required-session eligibility.
- Passed 16 focused server cases on isolated PostgreSQL and 39 frontend, MSW and proxy checks. Server and client TypeScript and canonical OpenAPI 1.11.0 responses passed. Published rosters and PDFs survive award-only edits and draft changes. Committed reconfirmation changes the applicable attendance proof atomically with its audit. Independent awards and base records survive.
- Numbered 021/022 and their existing hosted equivalents are sufficient. T032/T034 local work and the Additional Awards portions of T005/T055 are complete. Q08/Q10/Q12/Q13, CHK028 and applicable owner gates stay open for I. Earlier acceptance evidence carries forward.


## I final integration checkpoint

- Full server run on the H2 baseline had 970 passes, one failure and six skips. The notice subprocess required the Node TypeScript transform inherited via `NODE_OPTIONS` and passed on targeted retry. U12, skipped in the full command because its dedicated database variable was unset, passed separately. Five unrelated optional database cases remained skipped. The isolated UC-21 through UC-24 suites exercised their required PostgreSQL paths.
- Full client run had 1,249 passes and five failures. The UC-22 English navigation label capitalization regression was fixed. All 15 focused navigation and UC-22 tests passed afterward. The four M4 parent-reproduced failures were retained: two Manager Reports mock assertions, the Profile mock avatar upload and the Settings check for ChatMarkdown sizing.
- Both TypeScript checks, scoped client lint (24 files), canonical response checks, byte-identical OpenAPI 1.11.0 type regeneration, real-mode production build, CSS checks and `git diff --check` passed.
- Numbered initialization applied 29 migration files and ledger replay applied zero. The disposable hosted-style run executed the active migration chain and all six pending files with the required numbered compatibility prerequisites. Both paths retained 29 policy sections and 74 rules, one ledger row each for 020–022, denied default app-runtime rule-link writes and anonymous evidence reads, and passed the AI search probe. U12 exercised populated upgrades, replay, drift and immutable metadata. H1/H2 tests exercised rollback and score/roster preservation. Existing Reports and official AI reader checks passed with their established metrics.
- Existing E2 performance harness, with 350 registrations and a one-row XLSX, measured the 250-participant proposal at 43–54 ms, reconfirmation at 160 ms and PDF at 686–802 ms. Existing local HTTP fixtures returned UC-22 previews in 18–37 ms and confirmation in 11–30 ms, and UC-24 summaries in 16–49 ms and contribution details in 17–21 ms. These are local samples to response headers, with no production performance signoff.
- Real-mode Chromium through the Next proxy and isolated PostgreSQL passed the existing D1 harness. It verified four confirmations, six bilingual and historical PDF downloads, Pending Reconfirmation, restricted access, and corrected owned UC-23 history. Additional Awards, UC-22, and UC-24 used real API/PostgreSQL plus focused bilingual UI fixtures.
- Local reference evidence covers policy parity, stable historical interpretation, O01?O04, manual and file evidence, award replacement and revocation, draft and committed reconfirmation, and fail-closed authority. Shared release criteria remain open, including INT-01 through INT-08, Q08/Q10/Q12/Q13 and CHK028. No new migration or owner approval was introduced.
