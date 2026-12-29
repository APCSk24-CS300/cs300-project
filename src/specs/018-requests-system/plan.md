# Implementation Plan for the Requests System

**Branch** `feat/functional-group-10` · **Date** 2026-12-07 (Asia/Saigon) · **Input** [Feature specification](spec.md)

## Summary

Implement student filing and tracking for external recognition (UC-25), missing internal activity credit (UC-26) and shared UC-22 occurrence, assessment, outcome and status disputes (UC-33). UC-27 covers tracking, revision, requested replies and withdrawal. UC-28 covers eligible assigned review and decisions. Authorized Student Affairs Office Managers configure one shared UC-26/UC-33 window per faculty and designated scoring semester. Use the existing Next.js client, Express API, PostgreSQL and shared delivery intent. Function 7 remains the authority for participation, score effects, historical policies and effective totals.

The plan distinguishes implementable request infrastructure from owner-gated reads and writers. Completion of this plan does not close release or scoring gates. [Refreshed baselines and decisions](research.md) · [Managed model and transitions](data-model.md) · [Proposed HTTP contract](contracts/requests-api.md) · [Function 7 contract](contracts/function-7-integration.md) · [Verification and traceability](quickstart.md)

## Technical context

| Topic | Plan |
| --- | --- |
| Language and dependencies | Existing Node/Express ESM TypeScript, `pg`, Busboy, Next.js 16 App Router, React, shared API client, zod, react-hook-form and Tailwind. Use installed versions and current package scripts. No new runtime dependency proposed. |
| Persistence | Additive PostgreSQL managed request storage with compatible legacy Appeal anchors, scoped windows and bounded private evidence payloads. Existing references, transaction, audit and notification storage. Function 7's official participation/award persistence and shared UC-22 lifecycle writer and unified contribution reader remain shared sources. |
| Tests | Node `node:test`, real PostgreSQL integration and HTTP/OpenAPI asserts, Vitest/Testing Library/MSW and axe-core. Compose server/DB plus local Next in real mode. Test both baseline data and combined F7/F10 migrations under actual runtime grants. |
| Performance and availability | Paginated indexed lists and independently loaded context. Main pages load within two seconds on a stable connection. Show loading by one second. Measure at least 99% availability over configured appeal windows per SC-009. Keep binary payloads, notification transport and lengthy evidence review outside list/read or decision-critical work as applicable. |
| Scope | Five UCs, three subjects, seven statuses, one faculty/semester window per applicable faculty and scoring semester, existing monolith and delivery channels. No new occurrence-identification, evidence assessment, scoring or workflow platform. |

## Constitution check

Phase 0 entry check used both v2.0.1 copies and verified matching content apart from the final line ending. The Spec Kit project is `src/` and was resolved explicitly to `specs/010-requests-system`. Phase 1 exit check evaluates the delivered design and keeps verification obligations open for implementation/release.

| Principle | Before design | After design |
| --- | --- | --- |
| I · Scoped fullstack ownership | Existing standalone feature directory, application boundaries and sibling read-only Function 7 baseline identified. Shared requirements and teammate-owned SQL are reference material. | Planning files are scoped to this feature. Implementation, shared owner decisions, configuration, DB and demo/PR disclosure are sequenced below. |
| II · OpenAPI-first and traceability | Spec records five UCs, existing operations, gaps and role-scoped screen states. Canonical contract checked at Function 10 v1.9.0 and Function 7 `85752d5` v1.11.0. | Proposed OpenAPI and operations trace to UCs. Implementation lands canonical operations, schemas, version and change history first. All frontend API interactions map to the approved canonical contract. Missing real data is unavailable. |
| III · Single role | Single active DB role with effective permissions. Faculty/staff responsibility is scope within that role. | Only student, manager and administrator roles. No inferred review grant or multi-role identity. |
| IV · Server authorization | Bearer/database permissions are reusable. Existing activity and office permissions have narrower or different meaning than this feature's grants. | Actor, relationship, live scope, evidence authorization/revocation and optional historical grants checked server-side. Direct URL, shared proxy and replay paths are covered. No new bypass. |
| V · Complete screen states | Spec inventories per-screen and per-region ready, loading, empty and failure requirements. | UI matrix and test matrix cover 401/403, pending and saved actions, stale conflict, evidence recovery and empty/error states per region. |
| VI · Shared UI and behavior | Existing protected layouts, states, forms, API client, navigation and MSW are established. Global locale preference is still pending. | Reuse shared components, date and auth helpers. Use feature-level Vietnamese/English strings and accessible selector until the shared locale owner provides integration. |
| VII · Migration discipline | Existing legacy DDL, versioned migrations, two 008s, overlapping F7 numbers, app runtime grants and historical records inspected. | Additive numbered migration plan, preserved existing table structures and idempotence checks. Shared sequencing and target RLS/grant review before rollout. No migration number reserved. |
| VIII · Contract-tested backend | Existing canonical schema assertions available on server and client; release requires real mode. | Plan requires unit, HTTP, DB, generated type, MSW parity and real integrated acceptance. Score gates and actual release evidence stay open. |

**Complexity tracking** No proposed deviation from Constitution v2.0.1. Managed subject checks, locking, private stages, operation receipts and durable intent implement existing acceptance requirements within the current application.

## Project structure

```text
src/specs/010-requests-system/
├── spec.md
├── checklists/
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── requests-api.md
│   ├── requests.openapi.json
│   └── function-7-integration.md
└── quickstart.md
```

Application paths below are relative to the Git root. Add request-specific routes/controllers/services/repositories under `src/server/src/` and locate composition at `src/server/src/app.ts`. Use the existing pool and transaction boundary from `repositories/AdminAudit.ts`. Reuse request-sized auth and file helper primitives through `middleware/RequireAdminAccess.ts`, `middleware/AttachmentUpload.ts` and `helper/fileSignature.ts`. Keep authoritative resolution and writes behind owner interfaces. Use `src/server/tests/{unit,integration}/` and the shared contract helper. Add numbered schema changes under `src/db/migrations/` only after review. Maintain documentation and signed-off target packaging through existing DB ownership.

Client routes live in `src/client/src/app/(protected)/`, backed by a feature module under `src/client/src/features/`. Wire shared `api-client.ts`, `backend-path.ts`, backend proxy, shared UI, navigation, and handlers under `src/client/src/mocks/`. Phase after Plan updates canonical `docs/api/openapi.yaml` and `docs/api/openapi-changes.md` before application changes. Use the contract-generated client types.

## Frontend journeys

| Route and visibility | Ready and empty | Validation, loading and recovery |
| --- | --- | --- |
| `/student/requests/new` · student · UC-25 | New Requests entry in the existing protected student shell. Recognition form shows external subject, category, optional policy rule suggestion, description, file rules and review/confirm. No available category or current term yields a contextual unavailable/empty panel. | Shared form fields and inline errors. Stage files with progress per file, keep inputs and reselect failed files only as needed. Cancel locally. Lost success response reuses the key for the original receipt. |
| `/student/requests/new` · student · UC-26 | Score Appeal Activity form loads designated semesters, owned eligible activity options, official and award context, faculty window and candidate cases. Explain empty eligible activities, scores and separate historical conflicts. | Each loaded section has its own busy/error/retry state. Explain no first official result, closed/unconfigured window and invalid registration distinctly. Validate again at confirmation. Offer existing case actions and allow independently eligible new filings. |
| `/student/requests/new` · student · UC-33 | Non-activity form loads semester, applicable policy subjects, current effective-record availability, window and candidate cases. Distinguish missing, unknown, revoked, confirmed zero and unavailable. | Keep selections on recoverable errors. Deny wrong subject, closed/stale faculty window or unauthorized reference. Distinguish empty eligible subjects from failed lookup. |
| `/student/requests` and `/student/requests/{id}` · owner · UC-27 | List, new request entry, seven status labels and dated detail with revision/evidence, prompt and staff response. Empty list invites filing and empty response states show no response. | Show independent states for list/detail/preview. Use a shared confirmation dialog for withdrawal and preserve saved state on failure. Show closed ordinary edits and separately allowed requested replies. Stale errors refresh current state without discarding unsaved form text. |
| `/manager/appeals` and `/manager/appeals/{id}` · assigned Manager · UC-28 | Activate the existing Manager Appeals navigation slot. Queue and detail expose only current eligibility. Direct, reload and notification entry fetch a read-only opening ETag before explicitly opening the detail. Show the scoped student reference, assignment history, prompt/reply attribution, authorized candidates and prior results, evidence and score context. Handle old-revision and closed receipts without loading private detail. Empty queue and unavailable approval inputs are distinct. | Inspect candidate authorization independently and keep private files behind authenticated blob access. Use pending/disabled actions, resolve required reasons and verification, re-open latest review after scope or result changes. Exiting records no decision. |
| `/manager/appeals/windows` · scoped Student Affairs Office Manager · UC-26/33 | Faculty and semester selectors, current setting or unconfigured state, visible Vietnam-time start/end. Separate from case assignment. | Distinguish empty scope, failed options and missing window. Inline range errors, saved confirmation and version conflict reload. Deny out-of-scope or revoked grants. |

Use existing AppShell, LoadingState, EmptyState, ErrorState, DataTable, FormField, Select, Button, ConfirmDialog and StatusBadge where applicable. Use shared responsive typography, focus/keyboard behavior, native file names and accessible error/status announcements. Vietnamese is initial locale with an accessible English switch and retained input and diacritics. Format as `dd/MM/yyyy` and 24-hour Vietnam time through shared formatting primitives. Reauthorize file retrieval at the API and use a local blob URL for any inline preview. Every independently populated region has loading, empty and retryable error renderings, with pending/saved mutation feedback. Expired sign-in goes through shared 401 handling. Scope denial uses the shared forbidden or inaccessible view. [Spec screen inventory](spec.md#screen-visibility-and-states) · [API and proxy](contracts/requests-api.md)

## Ownership and readiness

| Work | Can proceed when | Safe behavior and explicit dependency |
| --- | --- | --- |
| Feature-owned foundation | After Plan review and coordinated canonical-first change. Use local fixtures for managed model/migrations, state machine, private stages, owner history, version/replay, UI, non-scoring decisions and intent. | No real service claims based on fixtures. Historical legacy limitations remain visible. |
| Current faculty and accountable routing | Administration/Student Affairs supplies effective Manager faculty assignments and window grants. Activity/Registration owners supply current designated context, ownership/completion and responsible Manager. Administration confirms when the semester calendar supplies an authoritative current term. | Permission or scope unavailable denies action/retries. A reliable known lack of eligible Manager permits Pending Assignment. Unresolved transfer is handled by scoped auto-routing. Missing confirmed faculty/term context blocks affected student confirmation or configuration. |
| UC-25 external scoring | Requirements/Administration confirm category source and historical applicability. Function 7 and Database agree the external award protocol and verified occurrence contract. Reuse legacy Recognition with a documented actual instant and approved legacy mapping when compatible. Missing fields require an approved additive representation and reader/writer support before approval. | Unavailable category/term blocks affected filing. Unverified identity, policy, attribution or comparator blocks affected approval. Existing category choices alone do not authorize recognition. |
| UC-26 scoring and shared participation | Function 7 and approvers accept lawful source/provenance (CHK028/G1), shared policy/award (G2) and official/reconciliation (G3). | Verify the first/latest official-result read separately before live filing. An otherwise eligible missing-base-award filing can proceed after a published ineligible result. Missing lawful Participation keeps score approval unresolved until owner verification. |
| UC-33 historical authority and UC-22 | Administration supplies verified scoring-semester faculty authority (Q08). Function 7 supplies applicable subjects, stable identities, durable shared UC-22 entry/correction/revocation and protected comparison (G4). The Manager assesses revision-linked evidence for approval or Already reflected. | Track, request information or resolve through permitted review without unsafe award. Historical scoring inability leaves affected credit blocked. |
| Evidence handling and permission catalogue | Records/Privacy confirms retention and historical grant policy, Database/Security accepts payload storage and target controls. Administration confirms narrowly scoped permissions for window, reassignment and historical access. | Current request access enforced. Historical grants and scheduled removal are inactive until authority/schedule is established. Production retention acceptance remains open. |
| Durable notice and actual delivery | Shared notification and locale owners confirm event consumer, preference, retry/exhaustion and authorized operator route. Reuse shared rows and authenticated targets. | No reported delivery success from queued intent. Preserve business commits across outbound failure. Scope loss protects links. |
| Integrated real-mode release | Combined revisions, compiled/generated parity, production wiring, approved grants, historical scores and protected provenance plus G1–G5 checks. | Requirements CHK015 remains open. Do not infer gate completion from a checked task, a mock or an isolated test. |

## Migration and integration sequencing

1. Review the feature artifacts and shared ownership interfaces. Reconcile the Function 10 branch's v1.9.0 with Function 7 revision `85752d5` and canonical v1.11.0. Use the verified shared boundaries and unresolved approval dependencies in the [Function 7 contract](contracts/function-7-integration.md#verified-function-7-source-at-85752d5). Coordinate real semester/lookups, BFF allowlist/header changes, notification delivery and shared errors. In implementation publish canonical OpenAPI, change history and a new agreed version before server work. Generate frontend types and prepare contract assertions and fixtures after canonical changes. Complete each server operation before its real BFF and client wiring.
2. Compare migration inventories. F10 has two 008 files and an existing 009 AI migration. The inspected integrated Function 7 inventory includes numbered 009–018 and timestamped/pending target packaging. Include Function 7 migrations 019 and 020, which supply policy metadata parity and the additive SemesterTrainingPolicy foundation. Their local evidence leaves target packaging, approved bindings and grants open. Numbered claim 014 needs target packaging and ledger confirmation, including restricted grants and compatible Reports/AI reader activation. Preserve applied full names and existing files. Choose available F10 numbers after the combined inventory and publish ordered prerequisites in `src/db/README.md`. Coordinate permission catalogue changes, F7 claim constraints and activation, policy/Registration/official readers and runtime grant/RLS packaging. Avoid any rerun of old destructive data migration logic by keeping recorded names intact.
3. Create additive managed tables and constraints, revisions, windows, replay, evidence metadata/payloads and notice correlations with compatibility predicates. Preserve legacy IDs, status/outcomes, evidence metadata and score provenance. Dry-run on a fresh initialized scratch DB and on a populated pre-feature/combined upgrade. Test reruns, commit-record behavior, conflicts, restricted role grants and rollback without data repair guesses. Treat business-doc discrepancies as owner issues. Hosted application is a separately authorized announced team action and recorded in implementation PR notes.
4. Build request infrastructure, early owner reads and the shared backend window check before the filing reload and boundary checkpoints. Verify live authority sources and shared-rule alignment for each affected path. Wire conditional integrations by owner and attach paired verification to each. User-facing support for a score effect activates only with actual shared writer and reader contracts. Keep real contexts unavailable for unsupported dependencies and demonstrate all error states in mocks and real mode.
5. Verify the full real stack, database, API parity, notification retry, three lawful score paths and provenance, and all five stories. Collect release evidence, owner scopes and PR/demo integration notes. Close requirements CHK015, G1–G5 and Function 7 CHK028 only on their actual owner/release evidence. [Verification guide](quickstart.md)

## Dependency order for Tasks

1. Reconcile canonical contract and migration ordering, then generate tasks for the request-owned persistence, live scope, state transitions, staged evidence, minimal replay, queue/detail projections, windows and durable notices. Review Database/Security and Records/Privacy prerequisites before enabling PostgreSQL payloads or published-evidence retention.
2. Add backend and generated-client parity, Manager direct-entry and replay tests, and non-scoring student and Manager flows. Carry shared authority, delivery and retention interfaces as explicit prerequisites for their affected real-mode work.
3. Wire owner-confirmed Function 7 policy, lawful occurrence/Recognition and internal award interfaces, then the shared UC-22 lifecycle writer and UC-24 contribution reader. Keep shared lock ordering and migration packaging review before activating any scoring writer.
4. Verify on the integrated real stack, including migration, evidence/privacy, races, no-effect rejections, notifications and G1–G5/CHK028. Owner approvals gate the affected work and release, while task generation can proceed.

## Plan review and Tasks entry

The targeted Analyze remediation establishes the dependency order for independent request tasks. Carry Q08, Q10, Q12, Q13, Function 7 CHK028 and G1–G5 as explicit dependencies for affected work and release. Requirements CHK015 stays open for real-mode evidence. [Checklist review record](quickstart.md#rebaseline-review-record)
