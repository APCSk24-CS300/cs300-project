# Quickstart: Participation and Training Scores

Phase A reviewed the design before application changes. The local checks cover B1 API and B2 browser acceptance against isolated PostgreSQL. Full UC-21 acceptance follows the remaining work in Phases B–D.

## UC-21 design checkpoint

From the workspace root in PowerShell run the read-only prerequisites and diff checks.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .specify/scripts/powershell/check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks
git diff --check
```

Verify that OpenAPI 1.8.1 parses, has unique operation IDs and resolved references, and preserves other use cases and the legacy UC-21 wire schemas. Review the [traceability](tasks.md#requirement-coverage), [cutover model](data-model.md#legacy-and-cutover) and [owner gates](plan.md#cross-feature-release-gates).

## Increment B1 local API acceptance

Start the [disposable loopback PostgreSQL fixture](pr-notes.md#run-the-disposable-local-demo), then run this from the workspace root in a separate terminal.

```powershell
Set-Location src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
node tests/helpers/function7LocalDemo.ts
```

From another terminal, use the fixture login and exercise the real routes.

```powershell
$b1 = 'http://127.0.0.1:8080'
Invoke-RestMethod "$b1/health"
$login = Invoke-RestMethod "$b1/api/v1/auth/login" -Method Post -ContentType application/json -Body '{"email":"f7-manager@example.invalid","password":"function7-demo"}'
$auth = @{ Authorization = "Bearer $($login.data.token)" }
$activities = "$b1/api/v1/manager/attendance-result/activities"
$activity = "$activities/F7-ACT"
$session = "$activity/sessions/1"
Invoke-RestMethod "$($activities)?limit=10" -Headers $auth
Invoke-RestMethod $activity -Headers $auth
Invoke-RestMethod "$($session)?view=registered" -Headers $auth
$draft = Invoke-WebRequest "$session/previews" -Method Post -UseBasicParsing -Headers $auth -ContentType application/json -Body '{"operation":"create","registrationIds":[]}'
$draftHeaders = $auth.Clone()
$draftHeaders['If-Match'] = [string]$draft.Headers['ETag']
$confirm = "$b1$($draft.Headers['Location'])/confirm"
Invoke-RestMethod $confirm -Method Post -Headers $draftHeaders -ContentType application/json -Body '{"confirmed":true}'
Invoke-RestMethod $confirm -Method Post -Headers $draftHeaders -ContentType application/json -Body '{"confirmed":true}'
$current = Invoke-WebRequest $session -Headers $auth -UseBasicParsing
$deleteHeaders = $auth.Clone()
$deleteHeaders['If-Match'] = [string]$current.Headers['ETag']
Invoke-RestMethod "$session/delete-list" -Method Post -Headers $deleteHeaders -ContentType application/json -Body '{"confirmed":true}'
Invoke-RestMethod "$activity/history" -Headers $auth
```

The first save returns `saved_empty` and the exact retry returns its original receipt. Deletion returns `missing` and history shows two committed changes. For authorization, imports, stale writes, rollback and migration evidence run the B1 tests from `src/server` with the same disposable URL.

```powershell
node --test --test-reporter=spec tests/unit/AttendanceListService.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts
```

## Increment B2 local browser acceptance

Start the isolated PostgreSQL service from [the B1 demo instructions](pr-notes.md#run-the-disposable-local-demo). In three terminals, start the disposable fixture, start the real-mode client, and launch a Chromium browser with a separate test profile. The B2 fixture option creates historical participation and score rows so browser acceptance can verify they survive attendance edits.

```powershell
# Terminal 1, from src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
$env:FUNCTION7_B2_FIXTURE = '1'
node --experimental-transform-types tests/helpers/function7LocalDemo.ts
```

```powershell
# Terminal 2, from src/client
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:8080/api/v1'
$env:ALLOW_DEV_BACKEND_TOKEN = 'false'
npm.cmd run dev -- --webpack --hostname 127.0.0.1 --port 3000
```

```powershell
# Terminal 3, from the workspace root, using the local browser executable
& '<path-to-Chromium-or-Chrome-headless-shell.exe>' --headless --remote-debugging-port=55382 "--user-data-dir=$PWD\src\server\node_modules\.function7-pg\b2-browser" about:blank
```

From `src/server`, set the same loopback URL and use the disposable schema printed by the fixture process. Start a fresh fixture each time because the check writes attendance.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
$env:FUNCTION7_B2_SCHEMA = '<schema printed by Terminal 1>'
node tests/helpers/function7B2Browser.cjs
```

The check signs in as the scoped Manager, navigates to both configured session cards, and exercises manual Create, Add, Remove, bulk Remove, saved-empty and whole-list Delete. It injects a concurrent B1 attendance change, checks stale review recovery and an out-of-scope response, and compares the attendance memberships and official records in PostgreSQL. From `src/client`, run `npm.cmd exec -- next typegen`, `npm.cmd exec -- tsc --noEmit`, `npm.cmd run build`, and the targeted tests recorded in [B2 validation](pr-notes.md#increment-b2-manual-manager-workflow).

## UC-21 real acceptance after Phases B–D

1. Use the [disposable demo startup commands](pr-notes.md#run-the-disposable-local-demo) for `FUNCTION7_TEST_DATABASE_URL`, API 8080 and client 3000 with real proxy settings. Phase B extends the [fixture runner](../../server/tests/helpers/function7LocalDemo.ts) with the cases below. For Compose check `/health` and run clean and populated migrations.
2. From `src/server`, run `node --test --test-reporter=spec tests/unit/ParticipationVerificationService.test.ts tests/integration/function7AttendanceHttp.test.ts tests/integration/function7AttendancePg.test.ts tests/integration/function7VerificationHttp.test.ts tests/integration/function7ParticipationPg.test.ts tests/integration/function7ParticipationHistoryHttp.test.ts tests/integration/function7ParticipationNotices.test.ts tests/integration/function7MigrationsPg.test.ts`. Verify PostgreSQL cases execute without skips. Run existing manager/admin import, access and report regression suites. From `src/client`, run `npm.cmd run gen:api`, then `npm.cmd test -- src/features/manager-participation src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts src/features/student-participation src/features/student-training-scores` and the full build/gates below.
3. Sign in through `http://127.0.0.1:3000/login` with fixture account `f7-manager@example.invalid` and password `function7-demo`. Open `/manager/attendance-result`. Include scoped Completed activities with different creation, scheduled end and actual completion order, an unauthorized Completed activity, a non-Completed activity and undated legacy timing. Check search and filters before pagination, actual completion order, all three navigation levels and session card order, counts and state. For unknown timing compare the revised detail blocker `COMPLETION_UNAVAILABLE` with `COMPLETION_ANCHOR_UNAVAILABLE` on applicable legacy readers. Check direct requests with `f7-other@example.invalid` and pre-Completed write rejection.
4. Use one single-session activity and one multi-day flexible activity with multiple actual sessions, including an unsupported-association case. Search the roster and exercise manual create, add, individual and bulk remove, replace and cancel. Confirm the stated select-all scope. Save an empty list, delete a whole list, and verify the states and corresponding progress differ. Confirm registration stays intact.
5. For CSV and XLSX separately, use the downloaded `studentNumber` template and test Create, Add, Remove and Replace. Inspect submitted, duplicate, invalid, wrong-session, already-present and nonmatching rows. Repair/exclude and review additions/removals/final count. Test empty, malformed and invalid-only files and cancel one draft. In two sessions, confirm one preview after changing the list through the other and check stale conflicts.
6. Check that incomplete attendance blocks proposals and confirmation. Save every list and test empty and nonempty initial results, no direct edits, and PDF unavailable before the first result. Edit or delete attendance and compare popup, PDF, owned history and credits with the original version. Save all lists, reconfirm additions, removals and unchanged members, test requalification with no extra award, and preserve independent credit and adjustments. Confirm changed evidence with the same eligibility. Test exact and unchanged retry, paired Appeal writers, missing policy and injected failure. Fetch proposal page 1, then replace a qualifying participant identity outside that page without changing aggregate counts. Every page's ETag changes and the old If-Match returns 412. Check 428 for a missing header and 409 for a matching proposal with an unmet business prerequisite. An authorized exact replay still returns its previously committed version. Compare the saved lists, version, audit and credits from an independent connection.
7. Test scoped delta history and required destructive reasons. Exercise reminder due time, deadline equality, strictly overdue, late confirmation and deduplicated notices. Confirm the first success stops notices and reconfirmation starts none. Repeat core actions in both languages and MSW, including XLSX.
8. Test fresh and populated migration, direct replay, Supabase-equivalent schema/grants and preserved legacy evidence. Check UC-22 transport/permissions, official UC-23/24 compatibility and Report/AI predicates. Record exact evidence and owner status in `pr-notes.md` and leave UC-21 open until real acceptance and required integrations pass.

## 1. Set up local validation

- Use Node.js 22, the package lockfiles in [client](../../client/package.json) and [server](../../server/package.json), and a disposable PostgreSQL database for persistence and concurrency checks. Keep the local database isolated from shared environments.
- Use the repo's [environment examples](../../client/.env.example) and [Docker Compose](../../docker-compose.yml). Copy missing server and database settings from their examples and set a local server JWT secret. Preserve any existing local configuration when changing modes.
- **Mock development** — In `src/client/.env.local`, use `NEXT_PUBLIC_API_MODE=mock` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1`. Sign in with the repository's mock accounts or feature fixtures. MSW can use contract-aligned fixtures for authorized managers, students, and dependency failures.
- **Real integration** — Set `NEXT_PUBLIC_API_MODE=real`, `NEXT_PUBLIC_API_BASE_URL=/api/backend`, `BACKEND_API_URL=http://localhost:8080/api/v1`, and `ALLOW_DEV_BACKEND_TOKEN=false`. Sign in through the existing login with each fixture account. Restart the client after changing environment settings.
- **Fixtures** — Use local fixture accounts and records to provide the specific states below. The base [seed](../../db/README.md) provides demo accounts and activities. Add Function 7 cases through dedicated local test setup and leave the shared seed and deployed databases untouched.

For a fresh local Compose database, the init scripts apply numbered migrations. For an existing disposable local database, run the standard migration runner twice to check apply and replay behavior. Run from the repository root in PowerShell.

```powershell
Push-Location src
docker compose up -d --build
Invoke-WebRequest http://localhost:8080/health
docker compose exec -T -e MIGRATE_DB=myHCMUS db sh /myhcmus-db/migrate.sh
docker compose exec -T -e MIGRATE_DB=myHCMUS db sh /myhcmus-db/migrate.sh
Pop-Location
```

Expect a healthy API, all available numbered migrations applied, and the second invocation applying zero migrations. Separately test upgrading an existing pre-feature fixture and bootstrapping an empty database. In the disposable migration tests, replay the new migration SQL itself to verify its idempotence independently of the runner's skip behavior. Preserve the test database between attempts where the test exercises migration compatibility.

In a separate terminal, start the client after setting the desired mode.

```powershell
Push-Location src/client
npm ci
npm run dev
```

## 2. Run automated gates

Run from the repository root after implementing the relevant slices.

```powershell
Push-Location src/server
npm ci
npm test
Pop-Location
Push-Location src/client
npm ci
npm test
npm run lint
npx tsc --noEmit
npm run build
Pop-Location
```

- **Unit** — Check authorization decisions, eligibility counts, injected clock at deadline minus one tick, exactly at deadline, and deadline plus one tick, input normalization and duplicate classification, signed arithmetic and caps, and historical policy selection and adjustment deduplication.
- **HTTP and mock contract** — Validate Function 7 request and response fixtures against the canonical OpenAPI with the [server contract helper](../../server/tests/helpers/openapiContract.ts) and existing MSW contract test patterns. Verify JSON outcomes, error codes, auth and pagination, and PDF status, headers and file bytes. Confirm If-Match and ETag travel through the real proxy, as do the Location headers identifying both created preview resources and the binary PDF download headers. Check 428 for missing revision, 412 for revision mismatch and 409 for current business-data drift behind a matching preview revision. Check entries in the [backend proxy allowlist](../../client/src/libs/backend-path.ts). After the canonical contract is updated during implementation, run `npm run gen:api` from `src/client` and check generated types against the contract.
- **PostgreSQL integration** — Point the planned Function 7 persistence tests at a disposable database via their explicit test database URL, as in the existing [discovery persistence tests](../../server/tests/integration/activityDiscoveryPersistence.test.ts). Verify the run actually executes persistence cases. Use two separate connections and synchronization barriers to force competing participation and internal Appeal award writes and competing confirmations against an existing count and against an absent count. Check committed results from an independent connection. Inject a failure after an earlier row would have been written to test whole-batch rollback.
- **Component and browser** — Use the existing Vitest, Testing Library, and axe patterns for screens, dialogs, feedback, and keyboard navigation. Use the real-mode walkthrough below for end-to-end acceptance. An MSW run exercises UI and contract behaviors. PostgreSQL, authorization, production dependency enforcement, and delivery also require real integration evidence.

## 3. Prepare the acceptance fixtures

| Fixture | Minimum contents |
| --- | --- |
| Actors and scope | Activity Manager with attendance and correction authority, a Manager outside that activity scope, Student Affairs Manager with an assigned faculty, a Manager without the assignment, and two students. Include a current-semester case with authoritative faculty and a scope change between preview and confirmation. Include a student with verified prior-semester faculty membership different from current faculty and a case where prior membership cannot be verified. |
| Activity and roster | Single and multi-day/multi-session activities, including flexible-window activity with explicit links. Include unavailable qualifying links, wrong-session students, saved empty, an unscoped Manager and a non-Completed activity. |
| Policy and score sources | Two semesters with different approved values for the same criterion, one positive and one negative count criterion, enough valid awards to exceed criterion and semester caps, one crossing-semester activity, one approved external Recognition without an Activity ID and one valid independently authorized internal activity award through an Appeal, one approved adjustment already reflected in its award, and one activity with missing required policy configuration. |
| Verification and integrity | Completed activities evaluated before, at, and after 120 hours using a controlled clock, and histories with and without reliable evidence of successful verification. Include legacy conflicting duplicate awards for one student and activity. Use fixture loading for inconsistent historical state and normal workflows for new writes. |
| Preview and files | CSV and XLSX with valid data and Vietnamese diacritics where applicable. Include invalid identifiers, wrong-session entries, duplicate and conflicting rows, and counts `0`, negative, fractional, missing, and outside an approved criterion restriction if one exists. Include an unsupported file and a malformed supported file. |

## 4. Walk through the feature

| Story and coverage | Actions and expected results |
| --- | --- |
| **US1 · Attendance** `FR-001–004, FR-018–020, SC-001/005` | Run steps 3–5 above for the queue, draft operations, saved-empty versus Missing, imports, cancellation and stale review. |
| **US2 · Verification and deadlines** `FR-004–008, FR-017–020, FR-022, SC-002/004/005` | Run steps 6–7 above for the all-session gate, empty/nonempty official version, deadline, policy blockers, retries and atomic credit. |
| **US2 · Attendance correction and PDF** `FR-007/008/018/019, SC-001/002/005` | Assert attendance saves preserve official outcomes and credit until reconfirmation. PDF shows the latest immutable version even after list deletion. Check scoped version/history inspection and rollback. |
| **US3 · Count review** `FR-009–014, FR-018–020, FR-022, SC-003/005` | Select assigned faculty and semester, preview manual entries and CSV/XLSX, then confirm valid entries. Exercise known and unknown historical faculty membership in real mode. At +4, changing count 2 to 3 adds +4 and correcting 2 to 0 contributes −8. At −4 the same cases yield −4 and +8. Equal counts return Unchanged without score writes. Review old and new counts and signed effect. Require explicit confirmation for reductions. Group identical valid rows visibly and preserve their input-row references. Select and confirm only the grouped effective row. Individual duplicate inputs cannot be confirmed. Different counts make the affected key non-confirmable until correction or exclusion. Missing policy and invalid counts get row errors. Repeat confirmation, submit competing previews and inject a persistence failure. Keep the valid confirmed batch unchanged on stale or failed confirmation and preserve audit on committed changes. |
| **US4 · History** `FR-015/018/020, SC-005/007` | Run both students' owned access, filter, empty and retry regressions. Retain existing verified-success integrity handling and verify the latest confirmed outcome and attendance stay stable through unconfirmed edits. |
| **US5 · Personal score and duplicate protection** `FR-014/016–020/022, SC-004/005` | Verify full authorized source values and a bounded total. For raw criterion totals 60 and 55 with maxima 50 and 60, expect criterion totals 50 and 55 and semester total 100. Use a second fixture where deductions bring the semester total below zero and expect zero at semester level. If a current activity award of 12 already includes an approved +2 adjustment, expect 12 toward aggregation and +2 in its explanation. At the effective start of a future approved policy, existing values stay fixed and later historical corrections retain the historical semester's value. Delay initial verification, an internal Appeal and a correction into a newer term. Verify they use the internal activity's designated semester and historical policy. Exercise a missing or mismatched internal Appeal Activity ID at the owner boundary. Approved external Recognition appears in its approved target semester and uses its own source identity without a catalog Activity. Verify eligible participation with existing valid internal credit yields Already Credited and adds no award. Run competing internal Appeal and participation awards for one student/activity, and verify distinct activities under the same criterion can each earn credit. Flag legacy duplicates with a non-authoritative affected total and unchanged records. Check unauthorized direct reads, empty states, and retryable failures. |
| **US6 · Bilingual release** `FR-020/021, SC-006` | Start with Vietnamese as the default, switch to English with the shared language control and repeat all stories. Check navigation, statuses, warnings, notifications, PDF output, table and form controls and all screen states. Confirm diacritics survive, dates use Vietnam time and the documented date and time format, and number formatting keeps signed values legible. Verify safe locale fallback and reset. |

## 5. Record release evidence

Record which scenarios passed in mock and real modes and which depended on external capabilities. Verify the real-mode runs with actual activity scope, faculty membership, approved policy inputs, Recognition and Appeals integration, retry-safe notification delivery and shared locale switching. Re-run scheduler and delivery work to confirm replay does not duplicate reminder or overdue notifications. Simulate delivery failure and check completed business transactions remain committed.

Re-run existing Activity Management, Registration, Recognition and Appeals, UC-30 policy activation, and Manager/Admin contract and report checks where those owners have corresponding suites. Compare identical staff-report requests before edits, during Pending Reconfirmation, and after successful reconfirmation. Existing shapes, scopes, filters, formulas and sources must match their contracts. Results should exclude invalidated participation-derived awards while retaining independent credit, then include the same valid effective award after authorized requalification. Include UC-24 and any affected AI score projection in this regression coverage. A passing development simulation or intentional missing-configuration case does not establish release readiness for a dependency that is still unavailable.
