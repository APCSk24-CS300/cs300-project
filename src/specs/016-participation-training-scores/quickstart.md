# Quickstart: Participation and Training Scores

Phase A reviewed the design before application changes. Local checks cover B1–B3 attendance, C1 reads, C2a policy and awards, C2b confirmation, and the D1 official Participation List through real Express/PostgreSQL and the Next proxy. Full UC-21 acceptance follows Phase D and the shared owner gates.

## F0 scoring acceptance

For revised scoring use the focused [F1–I acceptance cases](tasks.md#dependencies-and-execution-order). The historical UC-22 count and UC-24 criterion walkthroughs record the demo baseline. The E2 and M4 UC-21 sections retain their executed acceptance. Run owner-dependent checks in the corresponding integration increment with approved providers.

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

## Increment B3 local browser acceptance

Use the isolated PostgreSQL service, real-mode Next settings and the dedicated Chromium profile from the [B2 startup steps](#increment-b2-local-browser-acceptance). Replace the backend demo startup command with the following in `src/server`. This fixture adds a registered student whose number begins with zero and seeds historical participation and credit.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
$env:FUNCTION7_B3_FIXTURE = '1'
node --experimental-transform-types tests/helpers/function7LocalDemo.ts
```

In a separate `src/server` terminal, run the browser check with the printed B3 schema. Start a fresh fixture for each run.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
$env:FUNCTION7_B3_SCHEMA = '<schema printed by the demo>'
node --experimental-transform-types tests/helpers/function7B3Browser.cjs
```

The check downloads both published templates through the UI. It creates the list with the XLSX template in Vietnamese, switches to English, and uploads the CSV template as an unchanged Add. It then exercises revised Add, Remove, and Replace, duplicate and invalid rows, cancellation, stale review, scoped history and reload. The browser uses the actual backend, and a separate PostgreSQL connection checks attendance list state, memberships, audit deltas and historical credit. For manual file preparation use a single `studentNumber` column and retain identifiers as text, including leading zeros.

## Increment C1 local acceptance

Use a PostgreSQL database named `function7_test` on loopback. The C1 run used a fresh workspace-local cluster. With the unpacked PostgreSQL executable at the path used in the B1 demo, start the following from `src/`.

```powershell
$pgBin = Join-Path $PWD 'server/node_modules/.function7-pg/package/native/bin'
$pgData = Join-Path $PWD 'server/node_modules/.function7-pg/c1-data'
& (Join-Path $pgBin 'initdb.exe') -D $pgData -U function7_test -A trust --no-locale -E UTF8
& (Join-Path $pgBin 'postgres.exe') -D $pgData -h 127.0.0.1 -p 55473
```

Initialize the database once on a fresh cluster. From `src/server` in a separate terminal, use the installed `pg` client.

```powershell
node -e "const {Pool}=require('pg'); const pool=new Pool({connectionString:'postgresql://function7_test@127.0.0.1:55473/postgres'}); pool.query('CREATE DATABASE function7_test').finally(()=>pool.end())"
```

Start a fresh B3 demo fixture and a dedicated Chromium profile using the [B3 backend](#increment-b3-local-browser-acceptance) and [B2 browser](#increment-b2-local-browser-acceptance) commands. The demo uses an isolated PostgreSQL schema and applies 013 along with the attendance migrations. Use the following real-mode production client commands from `src/client`.

```powershell
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:8080/api/v1'
$env:ALLOW_DEV_BACKEND_TOKEN = 'false'
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3000
```

Run the browser check from `src/server` with the schema printed by the API fixture. The check writes isolated attendance, so restart the fixture before rerunning it.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55473/function7_test'
$env:FUNCTION7_C1_SCHEMA = '<schema printed by the demo>'
node tests/helpers/function7C1Browser.cjs
```

Expect the Manager UI to show an unavailable proposal at 0 of 2 saved lists, eligibility after both are saved, and an unavailable proposal again after deletion. The script checks the Vietnamese and English views, reads the actual proposal through the Next proxy, compares page-independent ETags, swaps one off-page attendee while the first result page and eligible count stay stable, and compares unchanged `Participation` and `TrainingScore` rows through an independent PostgreSQL connection. `POST` to the versions collection returns 405. The fixture starts and finishes with zero official versions.

Run the [C1 test commands](pr-notes.md#c1-validation-commands) to validate threshold boundaries, invalid or unknown evidence, HTTP scope, and equality at the original 120-hour deadline. The isolated version test inserts two version fixtures, one with an empty result, and verifies their immutability and historical read behavior as current attendance changes. In the ordinary demo, the proposal reports the historical-policy and shared-award prerequisites with `canConfirm: false`.

## Increment C2a local acceptance

Use the dedicated loopback `function7_test` database from the C1 setup with a separate data directory and port, then run the [C2a validation commands](pr-notes.md#c2a-validation-commands). The new integration suite installs and replays 014 inside disposable schemas. It uses controlled historical policy and Requests approval fixtures, including a two-connection claim race. Run the PostgreSQL suites serially because migration 002 inspects a catalog without restricting it to the current schema.

Expect `canConfirm: false` in the running application. The fixture supplies policy evidence to exercise the resolved policy path while `AWARD_INTEGRATION_UNAVAILABLE` still blocks readiness. Version GETs and UC-23 official reads serve the stored snapshot during Pending Reconfirmation. [Owner integration and release criteria](pr-notes.md#c2b-readiness-criteria)

## Increment C2b isolated acceptance

Use an isolated loopback PostgreSQL cluster, as in the [C1 setup](#increment-c1-local-acceptance). For the commands below, use port `55475` and create separate databases `function7_test_integration` for serial tests and `function7_test_c2b_resume` for the browser fixture. Migration 002 inspects the database catalog across schemas, so running both in the same database can leave the fixtures with incomplete migration metadata. Run the [C2b validation commands](pr-notes.md#c2b-validation-commands) for transaction and regression coverage.

Start the fixture from `src/server` and retain the printed disposable schema ID. The fixture startup requires a loopback `function7_test*` database and refuses production mode. The normal app has no route activation for the writer.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55475/function7_test_c2b_resume'
$env:FUNCTION7_C2B_FIXTURE = '1'
$env:FUNCTION7_DEMO_PORT = '8088'
node --experimental-transform-types tests/helpers/function7LocalDemo.ts
```

Build and start Next from `src/client` in a separate terminal. Use a dedicated Chromium profile with its debugging endpoint on loopback port `55384`.

```powershell
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:8088/api/v1'
$env:ALLOW_DEV_BACKEND_TOKEN = 'false'
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3008
```

Run the browser script from `src/server` with the same database URL as the demo and its printed schema. The script resets cookies in the dedicated Chromium profile and changes the fixture, so start a fresh disposable schema for each run.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55475/function7_test_c2b_resume'
$env:FUNCTION7_C2B_SCHEMA = '<schema printed by the demo>'
node tests/helpers/function7C2bBrowser.cjs
```

The acceptance check signs in as the fixture Manager. It opens the English review, swaps a same-count attendance identity, observes 412 and a fresh review, and publishes Version 1. It then reconfirms in Vietnamese and compares the original score and claim with Version 2. The serial PostgreSQL suite covers actor-scoped replay, unchanged submissions, credit requalification, independent credit, rollback, concurrent writers, and deletion of saved attendance. [C2b evidence](pr-notes.md#increment-c2b-atomic-participation-confirmation)

## Increment D1 isolated acceptance

Use the [C2b fixture, production Next build, and dedicated Chromium profile](#increment-c2b-isolated-acceptance). Run the [D1 automated commands](pr-notes.md#d1-validation-commands) on a separate database from the running browser fixture. The local run used `function7_test_d1` for serial tests and `function7_test_d1_browser` for browser acceptance, both on PostgreSQL port `55475`.

Set the `function7_test_d1_browser` URL when starting the known C2b fixture on port `8088`. Start Next on port `3008` and point the browser debugger at port `55384`. From `src/server`, use the new disposable schema printed by the fixture. The browser script changes its attendance and confirms three versions, so each run requires a fresh fixture schema.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55475/function7_test_d1_browser'
$env:FUNCTION7_C2B_SCHEMA = '<schema printed by the isolated fixture>'
node tests/helpers/function7D1Browser.cjs
```

The browser opens the activity before the first confirmation, confirms Version 1, and verifies the official list remains readable while a same-count attendance edit puts the activity into Pending Reconfirmation. It publishes Version 2, opens it by default in Vietnamese, switches to Version 1 and returns to Version 2. It then deletes a saved list, verifies official reads still work, and publishes a valid empty Version 3 after completing attendance again. The script verifies scoped 404/403 responses and compares official rows before and after the read-only operations. [D1 implementation evidence](pr-notes.md#increment-d1-official-participation-list)

## Combined D2 isolated acceptance

### PDF export and Chromium

Use the [C2b startup](#increment-c2b-isolated-acceptance) with the existing C2b fixture on port `8088`, the Next production build on `3008` and the dedicated Chromium debugger on `55384`. Use a fresh disposable browser schema. The Combined D2 run used `function7_test_d2_browser` on loopback PostgreSQL 19 at port `55476`. Run the following from `src/server` after the backend prints its disposable schema.

```powershell
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55476/function7_test_d2_browser'
$env:FUNCTION7_C2B_SCHEMA = '<schema printed by the isolated fixture>'
$env:FUNCTION7_PDF_EVIDENCE_DIR = 'node_modules/.function7-pg/d2-evidence'
node tests/helpers/function7D1Browser.cjs
```

The directory receives Chromium downloads for bilingual Version 1, Pending Reconfirmation, a historical selection, deletion and a confirmed empty version. Use a fresh evidence directory for repeated runs. Check the localized attachment headers and extract/render the files independently. The evidence run used `pdftotext -enc UTF-8 -layout <pdf> <text>` and `pdftoppm -r 115 -png -f 1 -l 2 <pdf> <prefix>` for representative pages. Inspect full Vietnamese names, continued rows, page headers and empty-list copy. Run the normal fixture without `FUNCTION7_C2B_FIXTURE=1` separately. After saving the lists its proposal should return `canConfirm: false`, the version write should return 405, and export should return 409 with no first version.

### Notification queue and regressions

Run the serial PostgreSQL tests in a separate database from Chromium. The notice suite appends controlled completion audits, injects time, resolves fixture recipients, and applies/replays migration 016. It exercises the same PostgreSQL tables used by the app. The test only creates pending email intents for isolated fixture accounts.

```powershell
# From src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55476/function7_test_d2'
$env:NODE_OPTIONS = '--experimental-transform-types'
node --test --test-concurrency=1 --test-reporter=spec tests/integration/function7ParticipationNotices.test.ts tests/integration/function7VerificationHttp.test.ts
node --test --test-reporter=spec tests/unit/ParticipationExportService.test.ts tests/unit/PdfReport.test.ts
node --test --test-concurrency=1 --test-reporter=spec 'tests/**/*.test.ts'
.\node_modules\.bin\tsc.cmd --noEmit
```

```powershell
# From src/client
npm.cmd run gen:api
npm.cmd test -- src/features/manager-participation src/features/student-participation src/features/student-training-scores src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts
npm.cmd test
.\node_modules\.bin\tsc.cmd --noEmit --incremental false
.\node_modules\.bin\eslint.cmd .
npm.cmd run build
```

The [validation record](pr-notes.md#combined-d2-validation-and-release-gates) gives counts, baseline failures and skips for these commands. Use the [notification checkpoint](tasks.md#combined-d2-notification-checkpoint) when resuming the owner work.

## Increment E1 isolated acceptance

Use PostgreSQL on loopback and a fresh disposable database named `function7_test_e1`. Follow the [C1 cluster startup](#increment-c1-local-acceptance) with a separate data directory and port `55477`, then create `function7_test_e1` on that cluster. Run all PostgreSQL tests serially to avoid the known migration 002 catalog interference. The suite runs baseline and upgraded view definitions in disposable schemas. It uses controlled approval and policy evidence and leaves shared confirmation gated.

```powershell
# From src/server
$env:FUNCTION7_TEST_DATABASE_URL = 'postgresql://function7_test@127.0.0.1:55477/function7_test_e1'
$env:NODE_OPTIONS = '--experimental-transform-types'
node --test --test-concurrency=1 --test-reporter=spec 'tests/integration/function7*.test.ts' tests/integration/managerReports.test.ts tests/integration/adminReports.test.ts tests/integration/managerImports.test.ts tests/integration/adminImports.test.ts tests/integration/adminConfig.test.ts tests/integration/registration.test.ts tests/integration/aiPrompt.test.ts 'tests/unit/ai/*.test.ts' 'tests/unit/Function7*.test.ts' tests/unit/ParticipationCredit.test.ts tests/unit/ParticipationHistoryService.test.ts tests/unit/ParticipationVerificationService.test.ts tests/unit/ParticipationExportService.test.ts tests/unit/PdfReport.test.ts tests/unit/AdminReports.test.ts tests/unit/AdminConfigRepository.test.ts tests/unit/openapiContract.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

`function7OfficialReadersPg.test.ts` uses the real confirmation service and reads Manager Reports, Admin Reports, AI, UC-23 and controlled UC-24 aggregation against persisted evidence. It pauses the writer at the replay-receipt insert after award changes and version publication have been written in the transaction. A separate connection must still observe the entire old result. The forced error then rolls back the transaction and a fresh submission can succeed. The case also checks view migration replay, the unchanged view ACL and owner, designated semester, historical Configuration reads, legacy conflicts and source-specific totals.

```powershell
# From src/client
npm.cmd run gen:api
npm.cmd test -- src/features/manager-participation src/features/student-participation src/features/student-training-scores src/features/non-activity-scores src/libs/backend-path.test.ts 'src/app/api/backend/[...path]/route.test.ts' src/mocks/handlers/function7-attendance.test.ts src/mocks/handlers/function7-verification.test.ts src/mocks/handlers/function7-history.test.ts src/mocks/handlers/function7-training-scores.test.ts src/mocks/handlers/function7-non-activity.test.ts
.\node_modules\.bin\tsc.cmd --noEmit --incremental false
.\node_modules\.bin\eslint.cmd .
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:8088/api/v1'
$env:ALLOW_DEV_BACKEND_TOKEN = 'false'
npm.cmd run build
```

In mock mode, open **Official confirmation fixture** with the existing mock Manager. Save both lists and use the confirmation dialog. Edit or delete a list and reload the official popup or download to verify the previous version is still current. Save both empty lists and reconfirm, then restore a participant and reconfirm. The API test replays the original ETag after publication and checks each version, the English and Vietnamese responses, the latest-only PDF body and headers, and notice-window boundaries. The regular mock activities continue to report their configured blockers. Real PDF rendering and Chromium checks from D2 remain applicable.

For the normal-app gate, start `node --experimental-transform-types tests/helpers/function7LocalDemo.ts` from `src/server` with `FUNCTION7_DEMO_PORT=8089`, the same disposable URL, and `FUNCTION7_C2B_FIXTURE=0`. Set `BACKEND_API_URL` to `http://127.0.0.1:8089/api/v1` and start the production build from `src/client` with `npm.cmd run start -- --hostname 127.0.0.1 --port 3009`. Through `/api/backend`, visit the proposal without a token, then sign in as the fixture Manager and save session 1 with registration `1` and session 2 with a saved empty list. Check the authenticated proposal returns `canConfirm: false`, the conditional confirmation receives 405, and the PDF and version reads return 409 and an empty list respectively.

Migrate AI views locally only after the numbered dependencies and the optional baseline AI schema are present. The matching SQL under `supabase/pending/` is held outside active Supabase migration discovery until numbered prerequisites, timestamp, grants and deployment order are approved. See the [E1 rollout notes](pr-notes.md#e1-owner-and-rollout-gates).

## Increment E2 isolated acceptance

The E2 run used the cached Compose image `pgvector/pgvector:pg18-trixie`. The development database service ran in a separate loopback container that mounted the standard Docker initialization and migration directories read-only. The Express and Next processes used the workspace. From `src/` on Windows with that cached image available, run the following for a fresh rehearsal.

```powershell
$dbSource = (Resolve-Path db).Path
$initSource = (Resolve-Path db/docker-init).Path
docker run --detach --rm --pull never --name function7-e2-pg18 --publish 127.0.0.1:55479:5432 --env POSTGRES_USER=function7_test --env POSTGRES_PASSWORD=function7-e2-local-only --mount "type=bind,source=$dbSource,target=/myhcmus-db,readonly" --mount "type=bind,source=$initSource,target=/docker-entrypoint-initdb.d,readonly" pgvector/pgvector:pg18-trixie
docker exec function7-e2-pg18 pg_isready -U function7_test -d myHCMUS
docker exec function7-e2-pg18 sh -c 'MIGRATE_DB=myHCMUS sh /myhcmus-db/migrate.sh'
docker exec function7-e2-pg18 psql -X -U function7_test -d myHCMUS -At -c 'select name from schema_migrations order by name'
```

Create separate disposable databases for serial tests, performance, and each mutating browser fixture. Set `FUNCTION7_TEST_DATABASE_URL` to the corresponding URL on port `55479` with the fixture login above. A stopped fixture can leave a schema behind. Use a fresh database name for another browser run when that happens because migration 002's catalog lookups can see other schemas in the same database.

```powershell
# From src/server, after selecting the disposable test database URL
$env:NODE_OPTIONS = '--experimental-transform-types'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55479'
$env:DB_NAME = 'myHCMUS'
$env:DB_USER = 'function7_test'
$env:DB_PASSWORD = 'function7-e2-local-only'
$env:DB_SSL = 'false'
node --test --test-concurrency=1 --test-reporter=spec 'tests/**/*.test.ts'
.\node_modules\.bin\tsc.cmd --noEmit
# Set FUNCTION7_TEST_DATABASE_URL to the separate performance database first
node --experimental-transform-types tests/helpers/function7E2Performance.ts
```

The benchmark defaults to the one-row checked-in XLSX fixture. To reproduce the measured large-workbook case, create an XLSX from the attendance template with its `studentNumber` header and the 350 IDs `f7-s1`, `f7-s2`, `f7-s3`, then `f7-perf-4` through `f7-perf-350`. Set `FUNCTION7_E2_PERF_XLSX` to that file before running the benchmark. E2 generated the workbook using Python's `zipfile` and XML libraries in an ignored fixture directory and verified the 350 parsed data rows with `read-excel-file`.

Run both browser harnesses sequentially on a dedicated Chromium/Edge profile with debugger port `55384`. Build the client once with the E1 real-mode settings. For the attendance and normal-app pass use the `FUNCTION7_B3_FIXTURE=1` backend on `8080`, `FUNCTION7_C2B_FIXTURE=0`, Next on `3000` with `BACKEND_API_URL=http://127.0.0.1:8080/api/v1`, and database schema printed by the B3 fixture. For the isolated confirmation pass use `FUNCTION7_C2B_FIXTURE=1` on `8088`, Next on `3008` with its matching backend URL, and the C2b schema. Start both backends using `node --experimental-transform-types tests/helpers/function7LocalDemo.ts`. Check `/health` on each Express port.

```powershell
# From src/server, using the schema and database URL from each running backend
$env:FUNCTION7_E2_BROWSER = '1'
$env:FUNCTION7_BROWSER_DEBUGGER = 'http://127.0.0.1:55384/json'
$env:FUNCTION7_B3_SCHEMA = '<B3 fixture schema>'
node --experimental-transform-types tests/helpers/function7B3Browser.cjs
# Switch FUNCTION7_TEST_DATABASE_URL to the C2b browser database
$env:FUNCTION7_C2B_SCHEMA = '<C2b fixture schema>'
$env:FUNCTION7_PDF_EVIDENCE_DIR = 'node_modules/.function7-pg/e2-browser-final-pdf'
node --experimental-transform-types tests/helpers/function7D1Browser.cjs
```

The first script exercises manual and CSV/XLSX changes, cancellation, stale review, audit history, and the normal confirmation gate. The second checks scoped discovery, incomplete evidence, stale and exact replay, four versions, dependent credit invalidation and requalification, independent credit, owner-scoped history, and six bilingual downloads. The PostgreSQL regression suite covers rollback, cross-consumer semantics, and deterministic notice timing without dispatch. Run the client commands in E1 plus `npm.cmd test` for baseline comparison and include `src/features/participation-shared` and `src/libs/navigation.test.ts` in the focused run. [E2 results](pr-notes.md#e2-validation-and-acceptance)

### E2 target preflight

The local Supabase rehearsal ran every active `supabase/migrations/*.sql` file in filename order inside a standalone PostgreSQL 18.7 database with `anon`, `authenticated`, and an `extensions` schema. It then ran numbered 009–017 and directly replayed pending 017. Managed Supabase startup, credentials, owner identities, RLS and grants are separate acceptance prerequisites. The owner must provide an authorized scratch project and validate target inventory before choosing a timestamp and placement for the pending equivalent.

```sh
psql 'service=function7_e2_approved_scratch' -v ON_ERROR_STOP=1 -X <<'SQL'
SELECT current_database(), current_user, version();
SELECT name, applied_at FROM public.schema_migrations ORDER BY name;
SELECT schemaname, viewname, viewowner FROM pg_views
 WHERE schemaname = 'public' AND viewname IN ('ai_my_registration_v','ai_my_score_v','ActivityAwardCandidate');
SELECT grantee, table_name, privilege_type FROM information_schema.table_privileges
 WHERE table_schema='public' AND grantee IN ('app_runtime','ai_gateway','anon','authenticated')
 ORDER BY grantee, table_name, privilege_type;
SELECT schemaname, tablename, policyname, roles, cmd FROM pg_policies
 WHERE schemaname='public' ORDER BY tablename, policyname;
SQL
```

On that scratch target, compare the numbered ledger to the target migration history and verify the accepted 009–016 prerequisites, the existing AI views, and owner-approved reader and writer grants. Apply the approved timestamped package exactly once using the target migration process. Re-run the catalog queries, the restricted-role regression, and the cross-consumer reader regression with the target's supported test roles before the rollout. The existing `app_runtime` migration grants no Function 7 table access beyond its pre-existing core and import tables. The grant list used by the local restricted fixture is validation evidence for the owner, and the current branch keeps 017 outside active Supabase discovery. [Grant and owner gates](implementation-readiness.md#deferred-owner-decisions-before-shared-activation)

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


## M2/M3 isolated compatibility commands

Use the integration worktree and a disposable PostgreSQL 18 container. Boot using `src/db/docker-init/00-myhcmus.sh` and mount its `src/db` directory read-only at `/myhcmus-db`. The combined runner applies 25 distinct basenames. Re-run the same runner and expect zero new entries.

```powershell
docker exec function7-m23-pg18 env MIGRATE_DB=myHCMUS sh /myhcmus-db/migrate.sh
docker exec function7-m23-pg18 psql -X -U function7_test -d myHCMUS -At -c 'select name from schema_migrations order by name'
```

For an E2 populated rehearsal, start from the exact E2 parent SQL and its recorded 17-file chain, including the pre-merge 017. Upgrade using the combined runner without replaying the seed-replacement 008. Inspect the eighth AI registration column and snapshot-view dependencies, and compare row fingerprints and account grants before and after. For a hosted rehearsal apply the 30 active timestamped files, the pending Student catalogue, numbered Function 7 009?016, then the two pending AI migrations. Run `src/supabase/tests/ai_activity_search.sql` as a database owner so it can select the existing AI role. The [E2 target preflight](#e2-target-preflight) still requires a managed scratch target and approved runtime grants.

Server tests use `NODE_OPTIONS=--experimental-transform-types`, an explicitly disposable loopback `FUNCTION7_TEST_DATABASE_URL`, and the initialized application's database settings for owner regressions. Run Function 7 HTTP and PostgreSQL, Reports, calendar, notifications, permissions and AI files with `node --test --test-concurrency=1`. Client checks use `npm ci`, `npm run gen:api`, `npx --no-install tsc --noEmit`, `npm run lint`, `npm test` and `npm run build`. [Recorded outcomes](pr-notes.md#m2m3-isolated-dev-integration)

## M4 post-merge acceptance

Repeat the [E2 isolated browser and benchmark procedure](#increment-e2-isolated-acceptance) from the integration worktree. Use a disposable PG 18.7 container such as `function7-m45-pg18`, local database URLs for fresh normal/controlled browser fixtures, a serial-test database and a separate performance database. The M4 container mapped the PostgreSQL port to loopback 55484 and mounted the integrated `src/db` and `db/docker-init` read-only.

- Run the real-mode production build, then start `function7LocalDemo.ts` with `FUNCTION7_B3_FIXTURE=1` on port 8080 and Next on 3000. The normal harness checks the disabled UC-21 confirmation and that the real UC-22 preview path returns 404.
- Use `FUNCTION7_C2B_FIXTURE=1` on 8088 and Next on 3008 for controlled confirmation. Run `function7D1Browser.cjs` with a fresh PDF evidence directory on the dedicated Chromium debugger at 55384. Both passes require `FUNCTION7_E2_BROWSER=1` and a schema printed by their own backend. Confirm each Express `/health` response locally.
- With the isolated DB settings and `NODE_OPTIONS=--experimental-transform-types`, run `node --test --test-concurrency=1 --test-reporter=spec 'tests/**/*.test.ts'` from `src/server`. Notice tests apply both UC-17 migrations in their schema and lease once via the repository without sending. Run `npm.cmd test -- --reporter=json --silent=true --outputFile=node_modules/.m45-client.json` from `src/client`.
- Run `node --experimental-transform-types tests/helpers/function7E2Performance.ts` with the 350-row workbook from the E2 procedure and the separate performance DB. Run the measurements without the full test suites competing for the same container.
- For M5 schema comparison, use `to_regclass` for each of the six policy relations under the standard numbered runner and the standalone 30-file hosted SQL replay. Inspect `pg_policies`, `pg_roles` and `has_table_privilege` for SELECT and writes. Keep managed-target checks on the existing authorization and reader-first release track.

[Actual test and measurement results](pr-notes.md#m4-post-merge-acceptance) | [M5 schema and source handoff](m5-source-handoff.md)


For final integrated replay, set `FUNCTION7_TEST_DATABASE_URL` to a disposable loopback Function 7 database and set `FUNCTION7_POLICY_TEST_DATABASE_URL` and `FUNCTION7_EVIDENCE_TEST_DATABASE_URL` to its loopback maintenance database. On Node 22, pass `--experimental-transform-types` through `NODE_OPTIONS` so the notice replay subprocess inherits it. Run the server suite serially to isolate fixtures that install the same migration objects. Use the pgvector image for the full numbered and hosted-style rehearsals.
