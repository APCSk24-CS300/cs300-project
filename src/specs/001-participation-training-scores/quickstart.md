# Quickstart: Participation and Training Scores

The [Increment 1 acceptance notes](pr-notes.md#run-the-disposable-local-demo) contain the commands, fixture accounts, and expected Attendance & Result outcomes for the current implementation. Run the remaining validation after each corresponding Function 7 slice is implemented. [Plan](plan.md) defines each slice and its release gates. The [API contract design](contracts/participation-training-scores-api.md) defines operations and errors. The [data model](data-model.md) defines the committed state to inspect.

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
| Activity and roster | One single-session activity, a selectable multi-session activity with different choices, and a mandatory multi-session fixture where associations exist. Include a flexible window with no supported evidence, plus a supported evidence case when its owner provides one. Use Confirmed students above, at, and below the minimum and a non-Confirmed registration with retained historical attendance. |
| Policy and score sources | Two semesters with different approved values for the same criterion, one positive and one negative count criterion, enough valid awards to exceed criterion and semester caps, one crossing-semester activity, one approved external Recognition without an Activity ID and one valid independently authorized internal activity award through an Appeal, one approved adjustment already reflected in its award, and one activity with missing required policy configuration. |
| Verification and integrity | Completed activities evaluated before, at, and after 120 hours using a controlled clock, and histories with and without reliable evidence of successful verification. Include legacy conflicting duplicate awards for one student and activity. Use fixture loading for inconsistent historical state and normal workflows for new writes. |
| Preview and files | CSV and XLSX with valid data and Vietnamese diacritics where applicable. Include invalid identifiers, wrong-session entries, duplicate and conflicting rows, and counts `0`, negative, fractional, missing, and outside an approved criterion restriction if one exists. Include an unsupported file and a malformed supported file. |

## 4. Walk through the feature

| Story and coverage | Actions and expected results |
| --- | --- |
| **US1 · Attendance** `FR-001–004, FR-018–020, SC-001/005` | In Attendance & Result select each supported session configuration. Check registration membership, No information before marking, and supported versus unavailable flexible-window evidence. Save Attended and Absent through a reviewed manual submission, then preview and confirm files. Invalid, mismatched and unreviewed changes stay out of the committed batch. Cancel a separate preview and check no rows or audits change. After preview change a registration or session association in the fixture and verify confirmation rejects it and preserves prior attendance. Verify existing cancellation paths enforce activity start independently. |
| **US2 · Verification and deadlines** `FR-004–008, FR-017–020, FR-022, SC-002/004/005` | Attempt verification before completion and check it is unavailable. After completion verify eligibility uses Confirmed registrations and valid attended-session counts, including the exact threshold. With no valid award, authorized initial verification yields Awarded and commits Participation, award and audit together. Check reminders, Pending Verification through the exact 120-hour instant, and Overdue immediately after. Check deadline display in Vietnam time. Simulate missing mandatory configuration and check the separate blocking reason, unchanged deadline, no participation or credit, and successful late verification after prerequisites are supplied. Retry verification and check one Participation record and at most one activity credit. |
| **US2 · Attendance correction and PDF** `FR-007/008/018/019, SC-001/002/005` | Correct attendance before verification and check eligibility is refreshed. After verification, test transitions from eligible to ineligible, ineligible to eligible, and still eligible. Verify the first updates affected participation-derived credit, the second waits for supplemental authorized verification and yields Requalified for a previously invalidated participation-derived award, using the same award identity, historical fixed base, and approved adjustments, and the third creates no duplicate credit. Preserve independent authorized credit. After the original deadline, add a newly eligible student through a correction. Verify only outstanding students, keep earlier Verified outcomes and original timestamps and deadline, and audit the late supplemental verification with no duplicate notices. Assert pre/post existing report counts and participation-derived sums reflect loss of eligibility and requalification without changing filters, scope, schema or adding non-activity sources. Inspect audit actor, time, reason, and before/after values. Exercise forbidden corrections and PDF exports, stale confirmation and rollback. For an authorized export inspect `application/pdf`, attachment disposition and Vietnamese text. |
| **US3 · Count review** `FR-009–014, FR-018–020, FR-022, SC-003/005` | Select assigned faculty and semester, preview manual entries and CSV/XLSX, then confirm valid entries. Exercise known and unknown historical faculty membership in real mode. At +4, changing count 2 to 3 adds +4 and correcting 2 to 0 contributes −8. At −4 the same cases yield −4 and +8. Equal counts return Unchanged without score writes. Review old and new counts and signed effect. Require explicit confirmation for reductions. Group identical valid rows visibly and preserve their input-row references. Select and confirm only the grouped effective row. Individual duplicate inputs cannot be confirmed. Different counts make the affected key non-confirmable until correction or exclusion. Missing policy and invalid counts get row errors. Repeat confirmation, submit competing previews and inject a persistence failure. Keep the valid confirmed batch unchanged on stale or failed confirmation and preserve audit on committed changes. |
| **US4 · History** `FR-015/018/020, SC-005/007` | Sign in separately as both students. Filter by semester and activity and open only owned detail. Verify Pending Verification, Overdue, Verified, and Not Eligible with a separate Corrected indicator. Show a missing-record explanation and flag an integrity issue only when reliable successful verification evidence exists. Retry the original successful verification with its Participation missing and require an integrity exception. Verify no replacement participation or award is created. Ask for the other student's detail and exercise empty and retryable failure states. |
| **US5 · Personal score and duplicate protection** `FR-014/016–020/022, SC-004/005` | Verify full authorized source values and a bounded total. For raw criterion totals 60 and 55 with maxima 50 and 60, expect criterion totals 50 and 55 and semester total 100. Use a second fixture where deductions bring the semester total below zero and expect zero at semester level. If a current activity award of 12 already includes an approved +2 adjustment, expect 12 toward aggregation and +2 in its explanation. At the effective start of a future approved policy, existing values stay fixed and later historical corrections retain the historical semester's value. Delay initial verification, an internal Appeal and a correction into a newer term. Verify they use the internal activity's designated semester and historical policy. Exercise a missing or mismatched internal Appeal Activity ID at the owner boundary. Approved external Recognition appears in its approved target semester and uses its own source identity without a catalog Activity. Verify eligible participation with existing valid internal credit yields Already Credited and adds no award. Run competing internal Appeal and participation awards for one student/activity, and verify distinct activities under the same criterion can each earn credit. Flag legacy duplicates with a non-authoritative affected total and unchanged records. Check unauthorized direct reads, empty states, and retryable failures. |
| **US6 · Bilingual release** `FR-020/021, SC-006` | Start with Vietnamese as the default, switch to English with the shared language control and repeat all stories. Check navigation, statuses, warnings, notifications, PDF output, table and form controls and all screen states. Confirm diacritics survive, dates use Vietnam time and the documented date and time format, and number formatting keeps signed values legible. Verify safe locale fallback and reset. |

## 5. Record release evidence

Record which scenarios passed in mock and real modes and which depended on external capabilities. Verify the real-mode runs with actual activity scope, faculty membership, approved policy inputs, Recognition and Appeals integration, retry-safe notification delivery and shared locale switching. Re-run scheduler and delivery work to confirm replay does not duplicate reminder or overdue notifications. Simulate delivery failure and check completed business transactions remain committed.

Re-run existing Activity Management, Registration, Recognition and Appeals, UC-30 policy activation, and Manager/Admin contract and report checks where those owners have corresponding suites. Compare identical staff-report requests before and after an authorized correction. Existing shapes, scopes, filters, formulas and sources must match their contracts. Results should exclude invalidated participation-derived awards while retaining independent credit, then include the same valid effective award after authorized requalification. Include UC-24 and any affected AI score projection in this regression coverage. A passing development simulation or intentional missing-configuration case does not establish release readiness for a dependency that is still unavailable.
