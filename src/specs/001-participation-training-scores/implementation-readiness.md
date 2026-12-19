# Function 7 implementation readiness after F0

The approved requirements define scope. The E2 record contains the PostgreSQL 18.7, restricted-role, performance, and browser evidence. [Specification](spec.md) · [Use cases](../../../docs/requirements/function_7.md) · [Tasks](tasks.md) · [E2 evidence](pr-notes.md#e2-recovery-checkpoints)

## Status and remaining tasks

| Use case | Readiness | Open tasks |
| --- | --- | --- |
| **UC-21 · Attendance and results** | **Real:** scoped attendance, reviewed manual and CSV/XLSX changes, audit history, proposal, official version viewer and bilingual latest-version PDF. **Isolated:** atomic confirmation and reconfirmation, durable initial notice queue and cross-consumer PostgreSQL acceptance. The normal app returns `canConfirm: false` and rejects confirmation writes. The dedicated MSW fixture exercises the bilingual Manager dialogs and canonical writer lifecycle. **Owner-gated:** historical policy, shared confirmation and notice delivery. | T025–T026, T032, T034, T065–T066, T068–T072, T075. |
| **UC-22 · Non-activity scores** | Historical count demo only. F2 owns revised direct integer/rule/status preview and durable evidence lifecycle with controlled authority. | T036–T046, T066–T067. Q08 gates live faculty operations. |
| **UC-23 · Participation history** | **Real:** owned history and detail with committed outcome, attendance evidence and corrected indicator. Isolated coverage includes Pending Reconfirmation, deletion, empty versions, late and changed registrations, missing records and legacy reads. | T065 and T075 retain owner integration and acceptance. T076 is complete. |
| **UC-24 · My Training Scores** | Historical criterion fixtures only. G owns the historical-policy snapshot, six-category breakdown, classification and applicable authority/availability states. | T053–T060. Real evidence reads depend on the F2 schema/read slice. |

Shared open work is T005 (proxy/transport), T061–T064 (locale, navigation and owner evidence), and T071–T073 (migration packaging, parity and final acceptance). See [workflow evidence](workflows.md) and the [D2 task checkpoints](tasks.md#combined-d2-pdf-checkpoint).

## Increment E2 scope and acceptance

| State | Outcome |
| --- | --- |
| UC-21 local implementation | The independently implementable E2 work is complete. Proposal and reconciliation now batch award reads while retaining the per-award write guard. Existing attendance, imports, localized UI and real PDF are exercised through the proxy. |
| UC-21 isolated acceptance | Passed with controlled owner fixtures, PostgreSQL 18.7, restricted application login, a real Express server and production Next/Edge. Managed Supabase behavior, authorized owner inputs and external delivery require separate evidence. |
| UC-21 authoritative integration | Open. The normal app serves reads and returns `canConfirm: false`. The isolated fixtures deliberately supply policy, Requests approval and notice recipient evidence. |
| UC-21 shared release | Blocked on the register below, role and rollout review, and integrated acceptance. No owner approval was recorded in E2. |

## Deferred owner decisions before shared activation

| Dependency and tasks | Responsible group and current evidence | Exact decision, integration boundary and needed evidence | Blocks |
| --- | --- | --- | --- |
| **CHK028** · FR-006/017 · T026, T032, T064, T068, T075 | Requests and reviewer. An isolated paired writer proves one claim for Student + Activity and safe retry. | Name the reviewer authority and audited eligibility evidence permitting a lawful remedy when no score exists. Supply the real approval transaction and reviewer disposition under the Participation/Recognition XOR. [Evidence request](pr-notes.md#chk028-owner-request) | UC-21 activation, UC-24 authoritative sources and release. |
| **Independent credit and adjustments** · FR-007/016/017 · T055, T068, T070 | Requests. Requalification preserves `score_id`, approved adjusted value and independent credit on controlled rows. | Provide production proof of independent origin beyond the Participation FK, the approved effective value for retained inconsistencies such as five/six/+1, and external Recognition approval and target semester. Use the existing claim and adjustment references. [Award model](data-model.md#score-award-identity-and-correction) | UC-21 activation for affected credit, UC-24 integration and release. |
| **Historical policy source** · T025, T066 | Policy owner. F1 designs/implements the independent metadata and evaluator against controlled bindings. | Approved semester bindings, interpretation and prospective publication. Evidence writes require an authorized restricted boundary. | Authoritative score operations. |
| **Activity base rule and scoring semester binding** · T025, T032, T065, T066 | Activity and policy owners. Retain existing legacy adapter for compatible inputs. | Approved designated semester and numeric base, participation-only or deferred-outcome mode. For required base, verify legacy and new rule mappings. | UC-21 scoring and authoritative UC-24 activity totals. |
| **Actual completion provenance** · FR-001/004/005 · T065, T069 | Activity Management. The existing transition writes wall-clock `completedAt` after the Activity lock; isolated tests verify timing. | Identify which historical audit rows qualify when the modern completion payload is absent. Supply the retained producer history and approved event contract. [Transition producer](../../server/src/repositories/ManagerActivityRepository.ts) | UC-21 activation for affected activities, notice release. |
| **Registration-session evidence** · FR-003/004/018 · T032, T065 | Activity Registration. Current registration links and live status are validated, and missing links block the proposal. | Provide completeness guarantees for required and flexible sessions, and align producer behavior with the activity-start cancellation cutoff. The current Manager cancellation path checks last session end. [Registration service](../../server/src/services/RegistrationService.ts) | UC-21 activation and release. |
| **Accountable Manager** · FR-005/018 · T065, T069, T075 | Activity Management. Live authorization and assignment checks pass with an injected recipient. | Identify the unique accountable assignee when multiple `ActivityManage` links exist. Provide an under-lock recipient lookup for `VerificationNoticeRecipientSource`. [Notice service](../../server/src/services/ParticipationNoticeService.ts) | UC-21 notice activation and release. |
| **UC-08 locale** · FR-021 · T061, T063, T072 | Profile and shared UI. Isolated fallback, Manager dialogs, PDFs and both notice messages were exercised. | Supply the authorized preference, selector and fallback API for Function 7 pages and recipient rendering. [Local adapter](../../client/src/features/participation-shared/locale.ts) | Integrated UC-21/22/24 locale and release. |
| **UC-17 scheduler and delivery** · FR-005/021 · T069, T075 | Notification owner. Queue transactions, deadlines, pending intent, deduplication and race cases pass locally. | Specify task registration, ownership checks, panel deep link, retry/exhaustion and provider failure recovery with real test evidence. [Notice persistence](../../server/src/repositories/ParticipationNoticeRepository.ts) | UC-21 production notice activation and release. |
| **Target packaging and grants** · FR-018/019 · T071, T072, T075 | Database and Security. The local PostgreSQL 18 and Supabase SQL rehearsal passed; current active `app_runtime` lacks new table grants. | Approve timestamped 009–016 equivalents, pending 017 placement, exact roles, schema/table/column and sequence grants, RLS and owner/ACL review. Run preflight on an authorized managed scratch target before coordinated reader rollout. [Target commands](quickstart.md#e2-target-preflight) | UC-21 activation and shared release. |
| **Reports and AI coordination** · FR-007/017 · T070–T073, T075 | Manager Reports, Admin Reports and AI owners. Claimed-origin exclusions, restored credits and legacy views passed on PostgreSQL. | Review treatment of unclaimed and quarantined legacy awards and authorize the reader-first release order. Provide approval for the production reader predicates and exception handling. [Existing reader boundaries](workflows.md#e1-official-result-readers) | UC-21 activation and release. |
| **Q08 faculty scope** · T040, T067 | Deferred outside Function 7 ownership. Student Affairs and Academic Data own Manager assignments and semester-effective membership. | Scope, history and locks or version proof valid through commit. Use controlled providers for independent work. | Normal UC-22 operations fail closed when required evidence is unavailable. |
| **UC-24 release sources** · FR-016/017 · T055, T064, T068, T073 | Requirements and Requests. Controlled sources and exact aggregation are validated. | Align BR-SCO-08 and Vision NFR-REL-03 with approved Appeal, Recognition, awards, deductions and non-activity effects. [Use-case requirements](../../../docs/requirements/function_7.md#uc-24---view-training-scores) | UC-24 production release. |

### Evidence from pinned dev de4ddf2

| Owner boundary | Available interface and remaining decision |
| --- | --- |
| Permissions and Security ? T061, T071, T075 | The merged middleware, account and identity readers use `UserPermission` inside the current role ceiling. The Function 7 transaction uses the same predicate and also locks the current grant and ceiling. Both seeded upgrade paths provision the approved Student reads and preserve later account revocations. Target approval is still needed for grants and RLS on Function 7 relations and for any target that installs the numbered catalogue before seeding the Student role. [Numbered migration order](../../db/README.md#permissions-since-008) |
| Activity Management and Registration ? T032, T065, T069 | The current transition audit can carry completion time and organizational origin. It does not certify historical rows or identify the accountable Manager among multiple assignments. Calendar stores confirmed registration windows and can fall back when registration-session links are absent. Those intervals cannot certify required session completeness, and Manager cancellation still uses last session end. [Registration query](../../server/src/repositories/RegistrationRepository.ts) |
| Policy and scoring semester ? T025, T066 | Hosted policy sections, rules and evidence tables provide a policy reference. The demo dataset explicitly declares proposed classifications and no automatic score awards. Provide a versioned mapping to the fixed historical amount, criterion and designated semester consumed by `ActivityPolicySource`. |
| UC-08 locale ? T061, T063, T072 | Personal Settings implements browser-stored appearance, density, motion and week-start values. It provides no user language field or recipient-language lookup. [Settings model](../../client/src/features/settings/preferences.ts) |
| UC-17 scheduling and delivery ? T069, T075 | The owner has an inbox, delivery leases, retry, email worker, activity reminders and `queueVerificationEvent`. Its verification target resolves a `Participation.participation_id` and the verifying user. Function 7 needs the activity-scoped recipient/deep link before a participation record exists, plus one durable completion-audit marker and delivery intent in one transaction. The current reminder job also does not invoke the UC-21 evaluator. Coordinate the producer, target and deployment contract. [Notification repository](../../server/src/repositories/NotificationRepository.ts) ? [Verification notice repository](../../server/src/repositories/ParticipationNoticeRepository.ts) |
| Requests, Reports and AI ? CHK028, T064, T068, T070?T073 | The pinned upstream AI lookup needs the appended `activity_id`; the combined local and pending readers preserve the column and official evidence. Approved Requests origin, adjustments, legacy quarantine handling and reader-first target rollout remain owner decisions. CHK028 stays open. [Integration record](pr-notes.md#m2m3-isolated-dev-integration) |

RES-000 still authorizes independent implementation sequencing. The integrated runtime keeps shared confirmation disabled. M4 passed the independently achievable post-merge acceptance. Shared readiness still depends on the owner gates below. The historical E2 results above describe the pre-merge baseline.

## M4/M5 disposition and deferred decisions

The integrated UC-21 baseline passed both real browser harnesses, isolated live-account and cross-reader checks, deterministic notices and the E2-scale benchmark. The normal app stays fail-closed. M4 required only additional test coverage. The remaining full-client failures reproduce on the E2 or pinned dev parent. M6 can use this local checkpoint. Managed-target acceptance and shared activation remain open. [M4 execution record](pr-notes.md#m4-post-merge-acceptance)

| Open decision | Next evidence and owner |
| --- | --- |
| Q08 and R02/R03, T036/T040-T043/T067 | Account `score.submit` and current `Student.faculty_id` are verified. Student Affairs and Academic Data still need to supply an explicit Manager-to-Faculty assignment, trustworthy semester-specific membership and an under-lock or versioned authorization contract. |
| Q13 and R04/R05, T026/T055/T064/T068/T070/T073 | The controlled adjustment contract checks the chain and materialized value. The 5 / 5-to-6 / +1 seed uses a different representation. Requests and readers must verify producer semantics, mapping cardinality and effective value before authoritative aggregation. |
| Q10/Q12 and CHK028, T026/T032/T055/T064/T068/T075 | Function 10 owns the approval transaction and remedy, approved-result/Recognition identity and designated semester. Provide the paired writer, effective adjustment contract, cross-source race/retry evidence and reviewer disposition. |
| Q03/Q05/Q06/Q11 and R01/R06 · T025/T032/T055/T065/T066/T068/T073 | F0 specifies historical policy and base binding, equivalent schema preparation, locally stable award/evidence keys and compatible mappings. Live policy approval, evidence inserts and equivalent consumer adoption remain gated. |
| R07-R10, T063/T065/T069-T073/T075 | Existing completion and Calendar producers still need legacy completion, association/cutoff and accountable Manager decisions. UC-08 must provide the locale contract. UC-17 must coordinate scheduling, target and delivery. DB and Security must approve the two environment paths, reader-first ordering, application grants, RLS and managed-target rehearsal. |

The [M5 Resolution handoff](m5-source-handoff.md) names the inspected sources, verified gaps and future design prerequisites. CHK028 and all affected owner/release task markers are held open.

## F0 disposition and F1 scope

F0 is design and contract only. M0–M6 are the prior integration baseline. The next independent increment is F1: prepare numbered PostgreSQL policy-only parity, implement the historical binding reader with a controlled provider, add the versioned P01–P08 interpretation and one tested evaluator for entry and semester evaluation. If an equivalent historical binding is absent, design its additive persistence as specified in the data model and exercise it with isolated data. F1 includes no UC-22 writer, evidence lifecycle tables, UC-24 routes, UC-21 base mapping writer or shared writes.

Then deliver **F2** (UC-22 and the evidence lifecycle), **G** (UC-24), **H** (UC-21 scoring and Additional Awards) and **I** (owner integrations and final acceptance). G can begin with the F1 evaluator and controlled read interfaces. Its real evidence read depends on the F2 persistence/read slice, independent of the writer and UI. H uses F1 and the reusable lifecycle. See [task dependencies](tasks.md#dependencies-and-execution-order).

Q08, Q10/CHK028, Q12, Q13, managed grants/RLS and existing release gates stay open. No blocker prevents F1's controlled implementation. Unverified legacy effective amounts, owner cross-source identity and an approved evidence insert/reader contract block affected live activation.

## F1 implementation checkpoint

T025's F1 foundation is complete and its H activity base-rule adapter remains open. T053 revised local acceptance is complete. Numbered 019 prepares the compatible policy objects and original seed. Numbered 020 and its pending hosted equivalent provide the immutable semester binding. Runtime owner approvals, policy bindings, grants and shared activation remain gated. The current interpretation is pinned to the upstream metadata payload and the reader uses the designated semester, with controlled providers for unavailable owner inputs.

The evaluator has no existing route wiring. F2, G and H can consume its entry validation and effective evaluation interfaces under their separate dependencies. Q08, Q10, Q12, Q13 and CHK028 remain open. [Focused evidence](pr-notes.md#f1-policy-foundation-checkpoint)

## F2a evidence foundation checkpoint

T038 focused local cases passed. T039, T040 and T042 supply the additive persistence, controlled faculty consumer and normalized confirmation lifecycle. G can read current effective evidence with the authorized student and semester. T041 review preparation/repair, import and UC-22 transport/UI remain open. This increment keeps production policy binding, faculty authority, linked evidence insertion and managed rollout gated. Q08, Q10, Q12, Q13, CHK028 and INT-01/03/08 remain open.

## F2b UC-22 checkpoint

UC-22 manual, CSV/XLSX review, repair, exclusion and confirmation are wired through the canonical 1.11.0 operations and the existing evidence lifecycle. The bilingual page, current evidence, correction/revocation and receipts passed focused component and transport tests. Real isolated PostgreSQL HTTP acceptance used controlled providers. T036/T037/T041/T043-T046 are complete for local implementation, and the UC-22 portion of T005 is complete. T042 remains gated for the authoritative writer. Normal composition still requires owner faculty assignment and historical membership, approved policy/publication and approved managed evidence access. INT-01/03/08, Q08/Q10/Q12/Q13 and CHK028 remain open. G/H retain their independent scopes.

## G owned score checkpoint

T054-T060 and the UC-24 portion of T005 are complete locally. The owned summary and contribution routes evaluate one repeatable-read snapshot per request with the shared evaluator. Real local reads cover historical bindings, effective F2 evidence, assessment context and legacy award candidates. Approved base mappings and Function 10 effects use controlled inputs until owner contracts arrive. Unavailable and conflicting amounts withhold authoritative totals, including Q13. The O01-O04 project decisions apply in function7-v2.2. Historical bindings remain untouched. F2 now checks cross-rule and cross-semester occurrence overlap during preview and confirmation using the same local semantics as the owned reader. Owner-provided identity contracts remain gated.

H owns real activity base-rule mappings and Additional Awards. INT-01/04/07 remain open for policy approval, approved source/effective-amount integration, and equivalent consumer acceptance. Q08, Q10, Q12, Q13 and CHK028 remain open. Earlier E2/M4/M6/F1/F2 evidence carries forward.


## H1 activity scoring checkpoint

The activity portions of T025 and T032 passed in isolated PostgreSQL. T034 displays all three approved modes on the existing bilingual proposal. T055 reads persisted H1 base-rule links and their evidence aliases through the G owned snapshot. The binding pins the designated semester and immutable interpretation. Only compatible fixed nonnegative occurrence rules are supported for numeric base writes. Missing or mismatched configuration blocks confirmation. Confirmed participation and official versions are available for approved participation-only and deferred modes without a score row.

H2 still owns Additional Awards, replacement and fallback, supplementary eligibility and paired-writer acceptance. H1 exposes the Activity-first lock order, shared student occurrence lock and group-based entitlement reference. Q08/Q10/Q12/Q13, CHK028 and INT-01/02/03/04/05/07/08 remain open. Managed access and authoritative activity, policy, Requests, registration and equivalent consumer evidence remain gated. [Focused evidence](pr-notes.md#h1-activity-scoring-checkpoint)


## H2 Additional Awards checkpoint

T032 and T034 are complete for local implementation and acceptance. The existing policy-evidence operations support scoped Manager attestation, manual/CSV/XLSX review, repair, selection, confirmation, receipts and revisions after an official version exists. The existing UC-21 page exposes the bilingual workflow. Award-only changes preserve the official list and PDF. UC-24 consumes T055 activity effects through the existing historical evaluator.

Eligibility that depends on attendance is derived from the latest committed official snapshot. Reconfirmation commits the snapshot and affected eligibility audit together. Independent awards and original base identities are preserved. The controlled required-session case uses the full committed activity schedule. Authoritative required and optional session contracts remain with the Registration owner. Local Activity and faculty writers share the occurrence lock. Production identities shared with other owners remain gated.

No schema changes were needed beyond 021/022. Shared writer access, owner publication and activity authority, Function 10 effects, equivalent consumer parity and managed rollout remain open for I. Q08/Q10/Q12/Q13, CHK028 and the applicable INT-01 through INT-08 gates retain their prior dispositions. [Focused evidence](pr-notes.md#h2-additional-awards-checkpoint)


## I final integration checkpoint

Independent Function 7 implementation is complete. UC-21 attendance, the three confirmation modes and Additional Awards, UC-22 reviewed evidence, UC-23 owned official history, and UC-24 unified scoring passed the local integrated API and PostgreSQL workflows. Local application and regression results are separate from the owner integrations and managed deployment.

The existing Reports and AI interfaces retained their source-specific meanings in the local regression. INT-01 through INT-08 remain open for authoritative publication, Activity and registration evidence, faculty authority, Requests and identity, shared locale and notice delivery, equivalent consumer approval, and managed access. Q08/Q10/Q12/Q13 and CHK028 remain open. Independent local acceptance does not authorize activation. [Final validation evidence](pr-notes.md#i-final-integration-checkpoint)
