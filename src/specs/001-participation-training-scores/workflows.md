# Function 7 workflows

## Contents

- [Function overview](#function-overview)
- [UC-21 · Attendance and Result Management](#uc-21--attendance-and-result-management)
- [UC-22 · Non-Activity Training Scores](#uc-22--non-activity-training-scores)
- [UC-23 · Student Participation History](#uc-23--student-participation-history)
- [UC-24 · My Training Scores](#uc-24--my-training-scores)
- [Implementation status summary](#implementation-status-summary)
- [Owner dependencies and release gates](#owner-dependencies-and-release-gates)

## Function overview

Activity Managers record session attendance and review eligibility in UC-21. Authorized Student Affairs Office Managers maintain cumulative non-activity counts in UC-22. Students inspect their own participation outcomes in UC-23 and their own semester scores in UC-24. Shared authorization derives role and grants from the authenticated account. Real mode uses the client proxy and Express routes. Mock mode uses MSW with separate fixtures and browser-side state.

Solid arrows indicate current data dependencies. Dotted arrows indicate planned integration. The mock scores and history fixtures use independent outcome data.

```mermaid
flowchart LR
  R["RegistrationSession and Activity completion audit"] --> A["UC-21 real manual Attendance List"]
  R --> H["UC-23 real owned history"]
  A --> L["PostgreSQL AttendanceList and AttendanceListMember"]
  D["Legacy PostgreSQL Attendance evidence"] --> H
  P["Existing PostgreSQL Participation and audit evidence"] --> H
  L -.-> V["UC-21 official result version workflow"]
  V -.-> P
  V -.-> H
  V -.-> S["UC-24 real score reads"]
  C["UC-22 planned non-activity count and event storage"] -.-> S
  X["Approved Requests evidence and historical scoring policy"] -.-> S
  subgraph Mock["Separate MSW environment"]
    M1["UC-21 attendance and verification fixtures"]
    M2["UC-22 count and receipt fixtures"]
    M3["UC-23 owned history fixtures"]
    M4["UC-24 score and contribution fixtures"]
  end
```

**Status key** — Real indicates mounted frontend and server operations. Mock indicates an interactive MSW workflow. Partial indicates that only some layers are integrated. Planned indicates that the feature workflow has no current implementation.

**Cross-check** — [Function 7 requirements](../../../docs/requirements/function_7.md), [use-case specifications](../../../docs/requirements/use-case-specifications.md#uc-21---attendance-and-result-management), [business rules](../../../docs/analysis-and-design/business-rules.md), [OpenAPI 1.8.1](../../../docs/api/openapi.yaml), [spec](spec.md), [plan](plan.md), [data model](data-model.md), [tasks](tasks.md), and [validation notes](pr-notes.md). Route registration, data readers and writers, and mock handlers establish the current status below.

## UC-21 · Attendance and Result Management

### Current UC-21 implementation

Increment B2 connects the Manager queue, activity detail and session editor to the B1 API through the Next proxy. The queue and roster use server filtering and pagination. Attendance confirmation commits the reviewed session list under B1 scope and revision checks. The Results area shows the server's result state. CSV/XLSX upload and operation history UI remain B3 work. [B2 local acceptance](quickstart.md#increment-b2-local-browser-acceptance)

```mermaid
flowchart LR
  Q["Completed activity queue"] --> A["Activity detail and session cards"]
  A --> S["Session attendance editor"]
  S --> R["Server draft review"]
  R -->|Save reviewed changes| P["B1 list and audit transaction"]
  R -->|Stale| S
  R -->|Cancel| S
  S -->|Confirm whole-list deletion| P
  P --> L["PostgreSQL list revision and members"]
  A -.-> O["Official result versioning, Phase C"]
  S -.-> F["File import and audit history UI, B3"]
```

### Revised target · Attendance navigation and drafts

```mermaid
flowchart TD
  Q["Scoped Completed queue by actual completion"] --> A["Activity detail with scheduled session cards and results"]
  A --> S["Session Attendance List"]
  S --> M["Manual attendee selection"]
  S --> F["Upload and validate CSV or XLSX"]
  F --> O["Select Create, Add, Remove or Replace"]
  M --> R["Review deltas and final count"]
  O --> R
  R -->|Repair or exclude| R
  R -->|Cancel| S
  R -->|Save under live scope and revision| L["Saved list, including zero attendees"]
  S -->|Manual confirmed Delete| X["Missing list"]
  L --> A
  X --> A
```

Use actual sessions and Confirmed registration links for every scheduling type. Unsupported associations get an explicit dependency. Only committed list changes appear in activity history, with deltas and reasons where required.

### Revised target · Official participation and credit

```mermaid
flowchart TD
  CUR["Current lists and qualifying links"] --> G{"Every list saved and evidence supported?"}
  G -->|No| P["Current progress, result state and blockers"]
  G -->|Yes| D["Read-only diff against latest official version"]
  D --> C["Explicit confirmation with fresh full review"]
  C -->|Policy, award or revision failure| P
  C -->|New valid evidence| T["Atomic version, Participation, credit and audit"]
  C -->|Exact retry or same confirmed evidence| H["Return existing committed result"]
  T --> V["Latest official popup, owned history and credit"]
  V --> PDF["Latest-version PDF"]
  V --> HIST["Prior versions for Manager inspection"]
  CUR -. "Attendance edits preserve official results" .-> V
```

The first official version, including a valid empty result, ends the deadline obligation. The 24-hour reminder and the overdue notice are deduplicated against the actual completion event, with equality on time. Late initial verification is recorded. Pending Reconfirmation preserves the prior version, credit and PDF even when a list is deleted. [State and version model](data-model.md#result-state-and-projections) · [Planned contract](contracts/participation-training-scores-api.md#attendance-and-verification)

## UC-22 · Non-Activity Training Scores

### Faculty, semester, criterion and input

**Status:** Mock  
**Actor:** Authorized Student Affairs Office Manager  
**Trigger:** Open `/manager/non-activity-training-scores` in mock mode.

**Current workflow:**

```mermaid
flowchart TD
  A["Check Manager and score.submit"] --> B{"Assigned faculty fixture?"}
  B -->|No| C["Show empty assignments or scope denial"]
  B -->|Yes| D["Select faculty, semester and applicable criterion"]
  D --> E{"Applicable policy choices?"}
  E -->|No| F["Show configuration blocker"]
  E -->|Yes| G{"Entry method"}
  G -->|Manual| H["Enter one or more students and cumulative counts"]
  G -->|File| I["Upload CSV with studentNumber, criterionId and occurrenceCount"]
  H --> J["Create mock preview"]
  I --> J
```

**Key rules and alternative flows:**

- Mock access requires the Manager role and `score.submit`. The fixture assignment is checked independently of activity scope. Semester distinguishes current membership from verified historical membership. A transfer uses the selected semester's faculty. Missing historical evidence is an explicit rejection.
- Manual entry applies the selected criterion to the entered rows. The CSV can supply criterion IDs per row. Counts are nonnegative whole integers within storage and applicable policy bounds. The server-owned mock policy provides signed fixed points. The UI has no template download for this workflow.
- **Discrepancy** — The current mock picker and handler accept CSV. Approved UC-22 and OpenAPI also cover XLSX. In real mode the page shows unavailable and the Function 7 count routes are unmounted.

**Planned changes:** T025/T036/T037/T040/T041/T043/T045/T067 connect approved semester policy, authoritative faculty and historical membership, scoped lookups, and shared CSV/XLSX parsing.

**Code references:** [mock-gated page](<../../client/src/app/(protected)/manager/non-activity-training-scores/page.tsx>) · [NonActivityTrainingScoresView](../../client/src/features/non-activity-scores/NonActivityTrainingScoresView.tsx) · [API client](../../client/src/features/non-activity-scores/non-activity-score-api.ts) · [scope, policy and proposal fixtures](../../client/src/mocks/handlers/function7-non-activity.ts).

### Cumulative preview, reductions and submission

**Status:** Mock  
**Actor:** Authorized Student Affairs Office Manager  
**Trigger:** Review a manual or CSV proposal under the selected faculty and semester.

**Current workflow:**

```mermaid
flowchart TD
  A["Resolve student, criterion, faculty and policy"] --> B{"Valid count and scope?"}
  B -->|No| C["Show row reason"]
  B -->|Yes| D["Compare submitted count with current count"]
  D --> E["Calculate signed score difference"]
  E --> F["Group identical entries or flag conflicts"]
  C --> G["Repair, exclude or cancel"]
  F --> G
  F --> H["Select confirmable rows"]
  H --> I{"Any selected count reduction?"}
  I -->|Yes| J["Acknowledge every selected reduction"]
  I -->|No| K["Enter reason and confirm"]
  J --> K
  K --> L{"Preview owner, revision and count snapshot valid?"}
  L -->|No| M["Reject and refresh or recreate preview"]
  L -->|Yes| N["Update in-memory counts and return mock receipt"]
```

**Key rules and alternative flows:**

- Difference = `(submitted cumulative count − current cumulative count) × signed fixed points per occurrence` for student, criterion and semester. Calculation uses integer hundredths. A reduction of a deduction can raise the score. Equal counts produce zero effect.
- Identical valid input rows produce a selectable grouped row with source line references. Conflicting counts stay blocked until repaired or excluded. Validation also checks criterion applicability and missing policy or membership.
- Preview is owner-bound, expiring and revisioned. Confirm requires selected row IDs, a nonblank reason and exact acknowledgement of selected reductions. Cancellation applies no counts. Stale data, expired review, obsolete preconditions and changed consumed requests return errors. Exact successful replay returns the stored receipt.
- **Discrepancy** — Mock confirmation checks the actor grant, preview ownership and count revisions. It lacks transaction-time faculty, membership and policy revalidation. Confirmation changes an MSW in-memory map. The initiating Student Affairs Manager can inspect the confirmed changes, confirmation time and mock audit reference in the faculty-scoped receipt. Real count events, UC-24 recalculation and retained faculty audit history remain pending.

**Planned changes:** T039/T042/T043 add cumulative state, immutable signed events, stable key locks including first creation, live authorization and policy revalidation, and atomic audited persistence. T036–T038 and T045 complete integration and concurrency acceptance. UC-24 consumes the event read interface through T055.

**Code references:** [resolveInput, evaluate and confirmation handler](../../client/src/mocks/handlers/function7-non-activity.ts) · [component tests](../../client/src/features/non-activity-scores/NonActivityTrainingScoresView.test.tsx) · [MSW contract tests](../../client/src/mocks/handlers/function7-non-activity.test.ts) · [count and event model](data-model.md#non-activity-cumulative-scores).

## UC-23 · Student Participation History

### Owned history, filters and detail

**Status:** Real, with separate MSW fixtures  
**Actor:** Student  
**Trigger:** Open `/student/participation-history`, filter, page or open a registration detail.

**Current workflow:**

```mermaid
sequenceDiagram
  actor S as Student
  participant UI as Participation History
  participant API as Student Participation API
  participant DB as PostgreSQL
  UI->>API: GET student semesters and owned history
  API->>DB: Resolve bearer subject and live student grants
  API->>DB: Read owned Confirmed registrations for Completed activities
  API-->>UI: Paged history and outcomes
  S->>UI: Filter by semester or exact activity ID and open detail
  UI->>API: GET owned registration detail
  alt Owned and eligible for history display
    API-->>UI: Activity, scoring semester, attendance and verification details
  else Foreign or hidden registration
    API-->>UI: 404
  end
```

**Key rules and alternative flows:**

- History and detail require `participation.read_own`. The semester lookup accepts either that grant or `score.read_own`. Caller-supplied student identity is rejected. Inactive or wrong-role accounts receive authorization errors. Missing grants fail before record retrieval.
- The semester filters the activity's primary or second semester. Details preserve the designated scoring semester. Pages sort by original completion descending, unknown completion last, then numeric registration ID descending.
- Uncompleted activities and non-Confirmed registrations are omitted. The UI has loading, empty, denied and retry states. MSW provides separate student-owned presets.

**Planned changes:** None identified for owned list/detail behavior. Shared production locale and release parity remain under T063 and T072.

**Code references:** [ParticipationHistoryView](../../client/src/features/student-participation/ParticipationHistoryView.tsx) · [StudentParticipationController](../../server/src/controllers/StudentParticipationController.ts) · [StudentScoreSemesterService](../../server/src/services/StudentScoreSemesterService.ts) · [readParticipationHistory](../../server/src/repositories/ParticipationHistoryRepository.ts) · [owned PostgreSQL HTTP tests](../../server/tests/integration/function7ParticipationHistoryHttp.test.ts) · [MSW history](../../client/src/mocks/handlers/function7-history.ts).

### Participation outcome, correction and missing-record integrity

**Status:** Real evidence reader and audit logging. Verification and correction producer evidence is fixture-tested.  
**Actor:** Student, with authorized operations staff able to review an audit finding  
**Trigger:** Evaluate a returned history row or detail.

**Current workflow:**

```mermaid
flowchart TD
  A["Read Participation, scoped attendance and audit evidence"] --> B{"Reliable verification success with missing Participation?"}
  B -->|Yes| C["Return Missing Record issue and deduplicate private finding"]
  B -->|No| D{"Active verified Participation?"}
  D -->|Yes| E["Verified"]
  D -->|No| F{"Completion and attendance evidence usable?"}
  F -->|No| G["Unavailable with dependency code"]
  F -->|Yes| H{"Meets minimum attendance?"}
  H -->|No| I["Not Eligible"]
  H -->|Yes| J{"Past original deadline?"}
  J -->|No| K["Pending Verification"]
  J -->|Yes| L["Overdue"]
  A --> M["Scoped material correction audit adds Corrected independently"]
```

**Key rules and alternative flows:**

- Ordinary absence of Participation is evaluated with the evidence available. Invalidated Participation loses current Verified status. The review counts only attendance attached to current qualifying associations, and preserves the original Completion audit and 120-hour boundary.
- The integrity read requires a matching successful verification audit for the same registration and activity, with a Participation ID and recognized credit outcome. Missing Record is a separate issue with no Verified outcome. Corrected requires a matching audit and a recognized attendance state change.
- The findings service uses a stable fingerprint and transaction advisory lock to write one `function7.integrity.detected` AuditLog entry with private evidence references. No attendance, Participation or score record is mutated by that read.
- **Discrepancy** — The current readers consume real records and controlled audit fixtures. The corresponding Function 7 verification and correction writers are pending. The detail state can show unavailable when completion or qualifying attendance evidence is insufficient.

**Planned changes:** T027/T028/T065 connect authoritative producer evidence and resolve completion retention and unsupported registration evidence with the owners.

**Code references:** [historyView and outcomeFor](../../server/src/services/ParticipationHistoryService.ts) · [audit predicates](../../server/src/repositories/ParticipationHistoryRepository.ts) · [reportFunction7Integrity](../../server/src/services/Function7IntegrityService.ts) · [history fixtures](../../server/tests/helpers/function7HistoryFixtures.ts).

## UC-24 · My Training Scores

### Semester summary and contribution drill-down

**Status:** Mock score summary and detail. Real shared semester reference API exists.  
**Actor:** Student  
**Trigger:** Open `/student/training-scores` in mock mode, select a semester and open a criterion.

**Current workflow:**

```mermaid
flowchart TD
  A["Load semester choices"] --> B["Request own summary for selected semester"]
  B --> C{"Student has score.read_own?"}
  C -->|Denied| D["Show denied or unavailable state"]
  C -->|Allowed| E["Show signed-in student, semester total and criteria table or empty state"]
  E --> F{"Missing policy or integrity issue?"}
  F -->|Yes| G["Withhold affected totals and display reasons"]
  F -->|No| H["Show fixture total and criterion maxima"]
  E --> I["Expand a criterion row and request paged contributions"]
  I --> J["Show source, signed amount, policy version and adjustments below the row"]
```

**Key rules and alternative flows:**

- Mock reads use the signed-in student and dedicated score grant. Invalid selections and inaccessible criterion data are rejected. Read failures offer retry. The detail fixture includes participation, approved recognition and signed non-activity effects, with adjustment explanations and before/after occurrence counts when supplied.
- The header shows the selected semester beside the selector. The compact summary uses the authenticated profile name and student number. The criteria table uses API labels, scores and maxima. Contributions expand inline and close when the selected semester or criterion page changes.
- **Discrepancy** — Mock summary totals and rows are predetermined and never generated from manager demo updates. In real mode the page displays unavailable. The real semester lookup is mounted for both own-read permission families. The real summary and contribution operations remain planned.

**Planned changes:** T054/T055/T057/T059 mount scoped owned score reads, use the existing semester lookup, remove mock-only gating when the real workflow is ready, and acceptance-test paging, integrity responses and unauthorized access.

**Code references:** [mock-gated score page](<../../client/src/app/(protected)/student/training-scores/page.tsx>) · [TrainingScoresView and Contributions](../../client/src/features/student-training-scores/TrainingScoresView.tsx) · [score API client](../../client/src/features/student-training-scores/training-scores-api.ts) · [MSW score fixtures](../../client/src/mocks/handlers/function7-training-scores.ts) · [StudentParticipationRoute](../../server/src/routes/StudentParticipationRoute.ts).

### Contribution validation, duplicate detection and totals

**Status:** Partial. Standalone server calculation tested with controlled evidence.  
**Actor:** Student indirectly, through the intended owned score read  
**Trigger:** Call `calculateStudentTrainingScores` with authorized evidence and selected-semester criterion definitions. Current calls are fixture tests.

**Current workflow:**

```mermaid
flowchart TD
  A["Index activity award identities across supplied evidence"] --> B["Select rows by stored or designated semester"]
  B --> C{"Approved or committed source and valid provenance?"}
  C -->|Excluded evidence| D["Skip pending or uncredited source"]
  C -->|Duplicate or inconsistent| E["Record opaque integrity issue"]
  C -->|Candidate| F{"Applicable historical policy and cap?"}
  F -->|No| G["Mark configuration unavailable"]
  F -->|Yes| H["Validate effective value and adjustment identities"]
  H -->|Consistent| I["Sum signed hundredths and cap each criterion"]
  H -->|Inconsistent| E
  I --> J["Clamp semester sum to 0 through 100"]
  E --> K["Withhold affected authoritative total"]
  G --> K
```

**Key rules and alternative flows:**

- Activity identity duplicates are detected across supplied terms before the selected-term result. Source attribution uses the activity's scoring semester or the approved Recognition target semester. It excludes attendance-only uncredited evidence, invalidated participation without approved independent credit, pending Recognition and uncommitted count events.
- Activity values use the fixed historical value. Recognition uses its approved base. Internal independently authorized credit requires provenance from the caller. Approved adjustments are validated against the already-effective amount and shown as provenance. Non-activity amounts must equal the signed count difference times the fixed value.
- Each criterion has its own upper cap. The semester total is bounded to 0–100 after applying criterion caps. Individual contributions retain full signed amounts. Integrity or unresolved configuration withholds the affected authoritative subtotal/total. A genuine no-records state reports zero.
- **Discrepancy** — The calculation consumes pre-resolved policy and approval evidence. No owned PostgreSQL repository currently supplies that evidence. The service returns opaque issues in its result. UC-24 has no mounted path that persists those findings or enforces write-side award uniqueness.

**Planned changes:** T025/T055 resolve approved historical values, caps and source provenance in an owned snapshot. T039 supplies committed count events. T026/T068 gate shared award claims and Requests alignment. T054/T057/T059 wire and test owned HTTP reads and authorized findings. T073 compares compatible score consumers.

**Code references:** [calculateStudentTrainingScores](../../server/src/services/StudentTrainingScoreService.ts) · [aggregation fixture tests](../../server/tests/unit/Function7ScoreAggregation.test.ts) · [TrainingScore, ScoreChange and ScoreAdjustment](../../db/schema.sql) · [award identity model](data-model.md#score-award-identity-and-correction).

## Implementation status summary

| Workflow | Current status | Real/Mock | Remaining changes | Related tasks |
| --- | --- | --- | --- | --- |
| UC-21 scoped queue, session data and saved list | B1 real backend and B2 manual frontend | Completed ordering, session association roster, reviewed manual changes, CSV/XLSX draft API and audit deltas | B3 file import and scoped history UI, remaining mock parity and owner validation | T005, T011–T019, T028, T075 |
| UC-21 official result and credit | Phase A design | Real read-only review; older MSW receipt demo | Implement versions, atomic confirmation, shared award identity and compatible readers | T020–T027, T030–T035, T068, T070, T076 |
| UC-21 PDF and notices | Phase A design | Shared infrastructure | Integrate immutable PDF, responsibility and durable notices | T029, T031, T034, T069 |
| UC-22 scope, input, preview and commit | Demo | MSW CSV and in-memory counts | XLSX, owner scope/policy, storage, score events and audit | T036–T046, T067 |
| UC-23 owned history and integrity | Integrated | Real PostgreSQL reads and deduplicated AuditLog writes. Separate MSW | Audit producers and upstream evidence signoff | T010, T027, T028, T047–T052, T065 |
| UC-24 summary and drill-down | Demo | MSW scores, real shared semester reference | Owned score repository and live routes | T049, T054, T055, T057–T060 |
| UC-24 aggregation | Partial | Standalone server fixture tests | Authoritative evidence, policy and cross-consumer validation | T025, T026, T039, T053, T055, T056, T068, T073 |

## Owner dependencies and release gates

- **Activity Management and Registration** — Retain the completion event and confirm the responsible Manager, actual qualifying session links and activity-start cutoff. [T064/T065](tasks.md)
- **System Administration and academic data** — Supply the approved unique activity criterion binding, semester-specific fixed values and caps, assigned Student Affairs faculty and verified historical membership. [T025, T040, T066, T067](tasks.md)
- **Requests and shared awards** — Coordinate one internal activity award identity, preserve separately authorized credit and approved adjustments, and use approved external Recognition identity. CHK028 remains open for a compliant missing-score Appeal source under the existing Participation/Recognition XOR. Requirements owners still need to align the UC-24 source list with BR-SCO-08 and Vision NFR-REL-03. [T026, T064, T068, T073](tasks.md) · [CHK028](checklists/plan-review.md)
- **Notifications, localization and consumers** — Connect UC-17 for durable delivery and UC-08 for shared preference and fallback. Current English/Vietnamese views use the Function 7 locale adapter. Coordinate active-participation predicates with Report and both AI projections before enabling shared correction. [T063, T069, T070](tasks.md)
- **Database and rollout** — Existing migrations 009–011 remain. Number and apply list/version and shared award changes additively, validate legacy preservation, ordered replay and runtime grants. The prior disposable fixture skipped migration 008. [T071/T075](tasks.md)
