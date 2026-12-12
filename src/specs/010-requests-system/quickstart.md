# Requests System validation guide

Run after the relevant backend, migration, client/codegen and shared owner slices land. Use the integrated revision for release proof. During Plan, use this guide to review coverage and identify unavailable owner inputs. [Plan](plan.md) · [Model and transitions](data-model.md) · [HTTP contract](contracts/requests-api.md) · [Score integration gates](contracts/function-7-integration.md#open-integration-gates)

## Setup

1. Start in the combined worktree `src/`. Use a fresh local Docker database and a separate populated scratch database representing the current production schema, legacy cases, role grants and Function 7 migration prerequisites. Configure `server/.env`, `db/.env` and `client/.env.local` from repository examples and setup instructions. Use sample accounts or owner-approved test accounts and a test mail transport. Do not point test or failure-injection suites at shared databases. [DB initialization and migration guide](../../db/README.md)
2. Prepare two faculties in the same scoring semester, two separately authorized faculty Managers or a Manager with approved authority to both, a responsible Activity Manager, a different Manager, a separately authorized routing Administrator, an explicitly granted historical evidence staff actor, owner and unrelated student. Prepare current and historical faculty sources, revocable grants, legitimate owned Confirmed/Waitlisted/Cancelled registrations and Completed and non-Completed activity states. Include cross-semester Activity with a designated scoring term, first official result absent/published/ineligible, pending reconfirmation, no lawful Participation, missing award, verified correct award and conflicting historical credit.
3. Prepare historical policy rules and separate Recognition and UC-22 fixtures. Include an omitted/inapplicable/valid rule proposal, same external activity with exclusive and supplementary outcomes, cross-source equivalence, distinct occurrences, assessment/outcome and status corrections, confirmed zero, missing, unknown and revoked results. Prepare current, superseded, staged, retained and removal-approved evidence and legacy metadata-only records. Cover one-byte, exact max, oversized, empty, mislabeled, unsupported and malformed files.

For the application after implementation, run these documented commands from `src/`. On Windows use PowerShell for the application commands and a shell with `psql` for `migrate.sh` against scratch only.

```powershell
npm --prefix server ci
npm --prefix client ci
npm --prefix client run gen:api
npm --prefix server test
npm --prefix client run lint
npm --prefix client test
npm --prefix client run build
docker compose up --build
```

The Compose file starts server and DB. In another shell from `src/`, check server health and run the real Next client through the existing proxy. Use current auth/environment setup for the worktree. The local public client is normally at `http://localhost:3000`.

```powershell
Invoke-WebRequest http://localhost:8080/health
$env:NEXT_PUBLIC_API_MODE='real'
$env:NEXT_PUBLIC_API_BASE_URL='/api/backend'
$env:BACKEND_API_URL='http://localhost:8080/api/v1'
npm --prefix client run dev
```

Run the same Next command with `NEXT_PUBLIC_API_MODE=mock` in a separate session for the MSW pass. Keep configuration the only mode switch. In both modes, exercise the actual feature services, route paths and error recovery. For final real-mode acceptance, also check the production build and actual target proxy/body limit headers. Verify Requests tests that require scratch PostgreSQL actually ran with a configured scratch URL. A skipped persistence suite is missing release evidence.

## Acceptance matrix

Execute every referenced scenario with its specified conditions. Capture authorized actors, configuration, request and revision IDs, before/after DB evidence where applicable, API result and reloaded UI. Record mock, isolated PG/HTTP and real combined results with revision and environment.

| Run | Scenarios and FRs | Expected observations / success criteria |
| --- | --- | --- |
| Recognition filing | S1.1–S1.6 · FR-001–008, FR-014–016, FR-034–036 | Cancel saves nothing. Valid external request gets initial-submission term, evidence and receipt. UC-25 files and permits eligible editing year-round. Visit same-category and cross-category cases and establish legitimate separate submission. Prove exact retry, no available assignee and later reroute, notification failure, semester unavailable and revoked submit access. SC-001–003/006–008. |
| Internal missing-score filing | S2.1–S2.7 · FR-001–006, FR-009–011, FR-014–016, FR-028–030, FR-034–036 | Find owned Completed/Confirmed choices under designated semester. Exercise first result and reconfirmation, invalid references and existing-amount or participation-only disputes. Establish that role/scope/availability responses protect private data. Flag candidates and preserve separately eligible filings. Verify receipt, rollback, assignment and retries. SC-001–003/006–008/011. |
| Non-activity filing | S3.1–S3.6 · FR-001–006, FR-012–016, FR-031, FR-034–036 | File for missing, incorrect and revoked UC-22 records. File a missing record without Activity or result ID. Test ownership, rule applicability, distinct occurrences and logical disputes, windows and notice retry. SC-001–003/006–008/011. |
| Owner lifecycle and privacy | S4.1–S4.8 · FR-001, FR-003–005, FR-015–020, FR-024, FR-033–036 | Track all seven states and types, legacy unknown term, no response and private preview/error. Test exact original vs current state after stale races. Confirm edits preserve subject and history, ordinary edit leaves prompt unanswered, requested reply after closure and through unassignment, no reply deadline, further rounds, all unresolved withdrawals and terminal mutation denial. Verify keyboard, responsive UI and bilingual input. SC-003–004/006–008. |
| Assigned review and decisions | S5.1–S5.9 · FR-001, FR-004–005, FR-014–015, FR-017, FR-019, FR-021–029, FR-031–036 | Queue GET leaves state intact. Opening starts the current review once. Leaving preserves Under Review. Test each approval with optional note, required rejection/prompt text, evidence basis, blockers, Already reflected and duplicate findings. Revoke scope before decision and after evidence link issuance. Verify history and rollback. SC-003–008/010. |
| Shared writers and historical sources | S5.10–S5.13 · FR-023–034 | Race UC-21 and UC-26 in both orders. Preserve lawful independent credit and the base claim on requalification. Race direct/batch UC-22 first writes, correction and revocation against UC-33, then refresh and replay. Correct a semester assessment in place, revoke one signed deduction without creating a positive award and check a policy status override. Compare persisted sources to UC-24. Verify transfer changes routing and preserves prompts while historical approval requires separate authority. SC-003–006/010–011. |
| Faculty configuration | S2.2, S3.2, S4.4–S4.5, S5.14–S5.15 · FR-006, FR-015, FR-018–019, FR-033, FR-037 | Save identical windows across two faculties, then diverge, reload and verify audit. Check before opening, exactly opening, within, exactly closing and after closing. Transfer changes current-faculty window for same scoring semester. Revoke scope while editing, target another faculty, fail reference read, remove configuration and attempt stale save. Confirm zero unintended changes and year-round UC-25. SC-002/004/010–011. |

For **SC-008**, exercise each of the five primary journeys per language, including keyboard, focus restoration, error/status announcements and empty/error states per screen and loaded region. Before deployment, test with at least five students and collect a SUS score of at least 70. For **SC-009**, capture stable-connection loads within two seconds, deliberate reads longer than one second with visible loading, and availability of at least 99% per configured appeal period. For **SC-010**, record every applicable scenario in real mode with actual evidence, writer and reader outcomes and protected reload. Owner-blocked cases remain open and show safe behavior.

## Targeted Plan review cases

- For UC-28 routing, open an in-scope request as a separately authorized Administrator and confirm an eligible replacement. Check minimal routing data, attribution and preservation of the prompt. Exercise empty candidates, expired sign-in, forbidden or concealed access, invalid target, stale save, pending and saved feedback, and retry after lookup failure.
- For UC-26, use a published ineligible official result and an otherwise eligible missing-base-award filing. Verify the receipt and blocked score approval until official eligibility and valid Participation are established. A valid no-numeric-award activity is excluded from filing.

- Open an assigned case from a direct link, reload and notification in a session that has never visited the queue. Check the metadata-only `view=open` ETag without status change, then 200 detail and one transition on explicit POST. Reuse the queue ETag in a separate run. Race precondition acquisition against a newer version and verify 412 followed by refresh. Validate authorized student ID/display label, assignment attribution and prompt author/reply actor, time and revision. Check the owner projection separately.
- Retry an exact opening with the same key after response loss. Confirm full current detail only for the same live assignment/revision when review is open. After a new revision check the minimal `refresh_required` receipt with no transition, then use a fresh key and ETag. After terminal closure, check a minimal `closed` receipt under the closing-assignment rule. After reassignment or revocation, check scoped denial with no ETag, receipt or content, including if later assigned back. Test direct evidence independently, including explicitly granted terminal access.
- Review matches and prior results across categories, rules, sources and semesters. Protected essential comparators produce a generic blocker and zero effects. Race an equivalent external award and require refreshed comparison. Verify 1.3.2 qualifying +5 and first prize +10 in the same contestant group have one effective outcome, while policy permits 1.3.1 research participation +5 and a qualifying first prize +10 as distinct contributions. Either requires an approved identity and historical binding.
- Approve legacy UC-25 only with an actual evidenced occurrence instant and a compatible policy tuple. With date-only or unknown occurrence, or a missing mapping, prove approval blocks while otherwise eligible filing still works. Exercise any approved additive alternative on fresh and populated databases. Confirm a later approval and a justified replacement of a valid rule suggestion preserve the initial term and original proposal.
- For UC-33, accept GPA score 7 and deny 6 for the historical discrete rule without raw GPA. Test a Manager-entered up-to value within bounds and reject a fraction and over-limit value. Compare confirmed zero to confirmed zero for Already reflected. Missing or unknown is distinct. Compare matching revoked state with a valid result reference. Different results, invalid evidence and intervening updates require a new review or block the decision.
- Verify three valid +5 seminars count at most 10 across compatible sources. Verify a source linked to evidence/request lineage counts once, all six category caps and semester maximum apply without truncating source values, and applicable orientation/classification status remains independent of an invented point award. Unresolved legacy 5 awarded, 5→6 change and +1 adjustment preserve history and withhold the affected authoritative total. Use owner-approved effective amounts once.

## Verification layers

| Layer | Minimum proof |
| --- | --- |
| Backend units | Valid status transition/authority matrix, upload limits/type/sniffing, zone and half-open clock checks, known-empty vs unavailable sources, manual duplicate cues, exact receipt semantics, structured blockers and source/policy delegation. Function 10 test doubles assert what it passes to Function 7. Shared score arithmetic/eligibility tests stay with Function 7. |
| DB and migration | Verify fresh init, populated upgrade, replay and failed transactions and audit. Assert existing table structures remain intact, legacy IDs/outcomes remain readable, and the managed UC-33 path creates no fake Appeal/Activity/score. Verify migration 014 accepts a compatible approved UC-26 anchor and rejects missing/mismatched anchors. Test Recognition date/tuple and alternate additive paths, restricted grants/RLS, same-subject constraints, prompt/assignment uniqueness and rollback in independent sessions. |
| HTTP/OpenAPI/proxy | Validate JSON status, envelope, representations and codes against canonical helpers. Verify binary bytes, length/disposition, no-store, no-sniff, bearer scope, retry header forwarding, ETag/If-Match, window timestamps, exact boundary payloads and Request-specific 413 errors. Generate types and require no unintended diff after regeneration. Exercise direct foreign IDs and absence of disclosing metadata. |
| Concurrency and rollback | Race exact create retries, independently eligible filings, revisions, prompts, withdrawal, routing and decisions. Race scope/window changes and first window saves, shared Activity confirmation/base claim, equivalent external entitlement across sources and direct UC-22 vs appeal on missing/current records. Inject failure after preliminary effect and at audit/intent. Assert zero partial effects and original official credit. Replay the winners after response loss. |
| Evidence and authorization | Compare owner, unrelated student, authorized assignee, unrelated or former assignee, historical grantee and routing Administrator on route, evidence metadata/preview/download, replay and stale notification targets. Compare current and historical scopes. Verify cleanup only of expired unclaimed stages and owner-approved removal of published bytes with immutable history left intact. |
| Notices | Check all FR-034 event recipients and durable in-app/email intent. Fail database intent before commit, then fail outbound after commit. Claim worker retries, exhaustion and authorized requeue on the same intent. Verify no duplicate logical notice and no replayed business effect. Prove current authorization on notification links and private text handling. |
| Frontend and MSW | Validate every ready/loading/empty/error/forbidden flow, form recovery and pending mutation, joint auth/proxy handling and no fake real data. Use Testing Library, axe and human keyboard/narrow-screen checks. Mock source variants must use contract shapes and remain dev-only. |
| Integrated Function 7 | Verify all three lawful approvals and blocked prerequisites through actual shared composition. Verify UC-24 unified contribution lineage, corrections/revocations and exact-once effective adjustments after reload. Test authorized status/classification and unavailable context. Apply G1–G5 before release. |

## Pre-Plan requirements-quality traceability

The IDs below are from the reviewer-owned [Pre-Plan checklist](checklists/pre-plan.md). This map connects each written obligation to design and validation. Checklist markers remain reviewer-owned. Requirements checklist CHK015 separately covers real release evidence.

| Pre-Plan checks | Planned evidence |
| --- | --- |
| CHK001–002 | Spec inventory and five use-case fixture runs in this matrix. [Refreshed count](research.md#phase-0-entry-check-and-sources) |
| CHK003–008 | Type-specific subject rules, submission form/cancellation, immutable references, staged evidence limits, initial-term lookup before creation and scoped legacy tracking. [Data model](data-model.md#managed-records-and-integrity) |
| CHK009–011 | Configuration, current transfer faculty and window clock/version, closing edits versus requested replies, separate historical scoring authority. [Window consistency](data-model.md#window-consistency-and-transaction-boundaries) |
| CHK012–016 | Automatic/system and Administrator assignment, lost scope and queue eligibility, explicit transition matrix, retained prompts, repeated rounds, withdrawal and exact retry. [Transitions](data-model.md#state-transitions-and-authority) |
| CHK017–020 | Private revision-bound evidence, explicit historical permission, Manager decision reason/optional approval notes and manual duplicate judgment during ordinary workflow. [Operations](contracts/requests-api.md#operations) |
| CHK021–026 | External entitlement and Recognition lineage, lawful internal base claim, shared UC-22 entry/correction/revocation, Already reflected, historical policy and unified effective totals. [Owner interface](contracts/function-7-integration.md#interface-inputs-and-outcomes) |
| CHK027–030 | Independent sessions, atomic changes, durable audit provenance, notification retry and protected delivery targets. [Consistency and delivery](data-model.md#window-consistency-and-transaction-boundaries) |
| CHK031–032 | Screen/recovery matrix, Vietnamese/English, responsiveness, keyboard/accessibility, time and coverage checks. [Frontend journeys](plan.md#frontend-journeys) |
| CHK033–037 | Constitution, owner authority and schema/contract discrepancies, gate acceptance and real release evidence. [Constitution check](plan.md#constitution-check) · [Refreshed research](research.md) · [Open gates](contracts/function-7-integration.md#open-integration-gates) |

### Rebaseline review record

The reviewer approved 20 previously open Pre-Plan items. CHK031 was satisfied after adding Administrator routing states and recovery to the specification and linking S5.13 and T032 to validation. All 37 written-quality markers are now checked.

- Retain the Requirements checklist quality disposition for CHK003, CHK011 and CHK014. CHK003 now references the occurrence, assessment and revocation examples. Keep Requirements CHK015 and Function 7 CHK028 open for their owners' real evidence.
