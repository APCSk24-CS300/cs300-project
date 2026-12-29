# Function 10 final implementation handoff

Controlled integration on `integration/function10-with-function7`, based on `e5c9d6d`. Verification used synthetic accounts, explicit test authorities and disposable loopback PostgreSQL. The production release remains gated.

## Implemented use cases

| Use case | Implemented behavior |
| --- | --- |
| UC-25 · Recognition | External filing with private evidence and a fixed initial-submission semester. Controlled approval verifies one historical policy entitlement, persists protected provenance and compares equivalent persisted credit across writers and terms under the shared occurrence lock. |
| UC-26 · Activity appeal | Filing uses the owned registration, official result, designated semester and faculty window. Controlled approval preserves Participation and approved Appeal lineage, locks Activity first and claims one ordinary base award. Compatible already-effective credit can close the case as Already reflected with zero new scoring effects. |
| UC-33 · Non-activity appeal | Filing distinguishes missing evidence, confirmed zero, correction and revocation. Controlled approval reuses the UC-22 logical identity and revision, historical authority and caller-owned scoring mutation. Verified Already reflected and effective replacements and removals use the same protected comparison. |
| UC-27 · Student tracking | Owner-scoped list, detail, revision and decision history, protected evidence, edits, linked replies and withdrawal. Legacy projections remain read-only where lineage is incomplete. |
| UC-28 · Staff review | Scoped assignment, queue and explicit open, evidence, prompts, rejection, faculty windows and Administrator routing. Scored decisions are exposed through the canonical Manager action API with controlled authorities. The Manager page currently exposes prompt and rejection controls. |

Scored decisions commit the scoring effect, request decision, effect reference, audit, durable notice intent and replay receipt together. Function 7 owns the historical scoring policy, caps, classification and compatible adjustments. Unresolved adjustment provenance holds the result under Q13.

Recognition identity is verified manually. UC-22 takes a Manager-supplied verified occurrence reference from manual or batch input. UC-25 obtains the same canonical reference and the verified occurrence instant from its authority provider, with the Manager selecting the historical rule and recording the evidence and decision rationale. The comparator protects exact persisted identities. Cross-reference semantic identity remains under Q12.

## Final verification

- Server regression recorded 1,011 passes, five failed TAP entries and five unrelated optional skips. The known F7 notice subprocess passed on targeted retry with inherited Node transform flags. Three fixture extraction subtests and their enclosing T030 test passed on targeted retry after restoring the fixture's student identifier. No outstanding server test failure was observed after those retries.
- Client regression recorded 1,260 passes and four F7 baseline failures. The two Manager Reports mock assertions, Profile avatar mock upload and Settings ChatMarkdown text-size assertion were left with their owning features.
- Server, affected test and client TypeScript passed. The 160 Function 7 baseline operations and their components are unchanged. The 18 additions have unique operation IDs, and generated client types match byte-for-byte. The real-mode production build and CSS gate passed with a temporary offline font-response override after the default build could not reach Google Fonts.
- Chrome 158 verified all three approvals, exact replay, persisted decision reload and protected score details through real Next, Express and PostgreSQL. Already reflected left the total at 15. UC-33 correction and revocation changed it from 15 to 18 to 10. Rendered student tracking and score detail, Manager queue/open/windows and Administrator assignment context passed. [F2 verification](pr-notes.md#controlled-chromium--chrome-15808127108)
- F1 provides fresh and populated migration rehearsal, restricted access, rollback and replay, plus shared notification delivery, deduplication, retry and recovery evidence.

## Shared Function 7 modifications

- Lawful internal Appeal rule linkage under migration 024, Activity-first ordinary award claim and preserved reconfirmation behavior.
- Caller-owned `TrainingEvidenceLifecycle.confirmInTransaction`, reusing UC-22 validation, scoring, occurrence locks and exact reads.
- Migration 025 and extensions to persisted entitlement comparison for Recognition, ordinary and Additional Awards, and UC-22. Distinct policy-permitted entitlements remain independent.
- Same-snapshot `ApprovedPolicySourceReader` provenance in owned Function 7 scores, plus shared notification access and retry integration for Requests.

## Canonical inventory

OpenAPI v1.12.0 has 178 operations. The 18 Requests operations comprise nine student/evidence, four Manager review, three faculty window and two Administrator assignment operations. [Canonical OpenAPI](../../../docs/api/openapi.yaml) · [Requests operation index](contracts/requests-api.md)

| Numbered migration | Purpose |
| --- | --- |
| `023_function10_requests.sql` | Additive managed request, evidence, history, assignment, window, receipt and notice storage |
| `024_function7_internal_appeal_rule_link.sql` | Lawful internal Appeal-backed activity rule linkage |
| `025_function7_recognition_entitlement.sql` | Immutable protected Recognition-to-entitlement mapping |

F1 verified 32 numbered migrations in the inventory, 30 active hosted migrations and six pending hosted migrations. 023–025 have no hosted packages. The Database owner retains responsibility for the managed ledger, order, grants/RLS and packaging. [Migration inventory](../../db/README.md#function-10-requests-preflight)

## Run the controlled demonstration

From the repository's `src` directory, use a dedicated PostgreSQL instance bound to loopback with a disposable `function7_test_requests` database and a fixture account permitted to create temporary databases.

```powershell
$env:REQUESTS_TEST_DATABASE_URL = 'postgres://postgres@127.0.0.1:55484/function7_test_requests'
$env:REQUESTS_DEMO_SCORING = '1'
node --experimental-transform-types server/tests/helpers/requestRecognitionDemo.ts
```

In a second terminal, from `src/client`:

```powershell
$env:NEXT_PUBLIC_API_MODE = 'real'
$env:NEXT_PUBLIC_API_BASE_URL = '/api/backend'
$env:BACKEND_API_URL = 'http://127.0.0.1:18088/api/v1'
npm.cmd run build
npm.cmd start -- --hostname 127.0.0.1 --port 13008
```

For the automated demonstration, start headless Chromium with a new temporary profile and loopback DevTools port 55387 using `--headless=new --disable-gpu --remote-debugging-port=55387 --user-data-dir=<temporary-profile>`. From `src`, run `node server/tests/helpers/requestScoringBrowser.cjs`. Restart the scoring fixture before each run so the initial award and UC-33 record are missing. The synthetic Student, Manager and Administrator sign-ins share the fixture password `recognition-demo`. The browser uses the real BFF for the canonical approval actions and opens the rendered owner, Manager and score views. The earlier manual filing and staff paths are documented in the [Increment D demonstration](pr-notes.md#local-demonstration-1).

## Remaining acceptance and Git checkpoint

T011 and T013 meet their scoped acceptance. The other 39 tasks have controlled evidence, incomplete task matrices or owner prerequisites as recorded in the [41-task review](tasks.md#f2-acceptance-review--2026-12-08). T040 remains open for the complete accessibility, UX, performance and SUS criteria. T041 remains open for the authorized release matrix. Unsupported authority and provenance paths stay fail-closed.

Keep Q08/Q10/Q12/Q13, Function 7 CHK028, G1–G5 and Requirements CHK015 open. Live source and faculty authority, cross-reference identity, legacy adjustment decisions, hosted migration packaging, security and retention, and notification provider and recipient approval remain dependencies.

Recommended checkpoint: review the integration worktree diff, exclude local tooling and unrelated baseline artifacts, and prepare a local review checkpoint that includes the canonical docs, 023–025, application changes, tests and evidence. Have Function 7, API, Database/Security and the remaining owners review the corresponding gates before an integration PR or release decision. Revalidate only invalidated evidence after any subsequent merge or owner-approved activation change.
