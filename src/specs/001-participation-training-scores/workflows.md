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
  L --> PR["UC-21 proposal and read-only diff"]
  I["Immutable Participation List storage"] --> PR
  PR -.-> V["UC-21 official confirmation workflow"]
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

The Manager queue, activity detail and session editor use the revised API through the Next proxy. The queue and roster use server filtering and pagination. Attendance commits under live scope and revision checks. The activity includes scoped attendance history and a bilingual Participation Results region that loads the actual unconfirmed proposal. [B2 manual acceptance](quickstart.md#increment-b2-local-browser-acceptance) · [B3 import acceptance](quickstart.md#increment-b3-local-browser-acceptance) · [C1 proposal acceptance](quickstart.md#increment-c1-local-acceptance)

```mermaid
flowchart LR
  Q["Completed activity queue"] --> A["Activity detail and session cards"]
  A --> S["Session attendance editor"]
  S --> R["Server draft review"]
  S --> F["Upload CSV or XLSX"]
  F --> O["Staged file operation"]
  O --> R
  R -->|Repair or exclude invalid rows| R
  R -->|Save reviewed changes| P["B1 list and audit transaction"]
  R -->|Stale| S
  R -->|Cancel| S
  S -->|Confirm whole-list deletion| P
  P --> L["PostgreSQL list revision and members"]
  A --> G{"Every actual session saved and evidence valid?"}
  L --> G
  G -->|Yes| D["Unconfirmed eligibility and membership changes"]
  G -->|Blocked| B["Progress and prerequisites"]
  V["Latest immutable version, when present"] --> D
  L --> H["Scoped audit history"]
  A --> H
```

The proposal evaluates every Confirmed registration using saved members and distinct qualifying session links. A saved empty list completes its session. Drafts and legacy row attendance do not satisfy the completeness gate. The result state, proposal prerequisites and initial verification deadline are independent. A verified result remains available in version reads during Pending Reconfirmation. The Manager view links attendance corrections through the session cards. [C1 evidence](pr-notes.md#increment-c1-read-only-participation-results)

### Export the official Participation List

An authorized Manager opens the official Participation List popup and chooses **Export latest confirmed version (PDF)**. The request through the Next proxy contains the activity ID and selected application language. The server checks live Manager scope and reads the latest immutable version in a read-only snapshot. The popup keeps its current historical version, filter and page. A confirmed empty version downloads with a translated empty message. Pending Reconfirmation and a deleted Attendance List leave the previous official version available. Before first confirmation the direct operation returns `409 INVALID_STATE`. [Combined D2 PDF evidence](pr-notes.md#combined-d2-pdf-export)

### Evaluate initial verification notices

The isolated runner scans Completed activities in bounded pages and evaluates them under the same Activity lock as confirmation. It uses the single reliable actual completion audit for the 120-hour deadline. The reminder window starts 24 hours before that deadline and includes equality. Overdue evaluation starts afterward, including on recovery when the reminder window has already closed. Missing completion and recipient evidence surface as separate evaluation results. A first official version, including an empty version, suppresses future notice creation. [Combined D2 notice evidence](pr-notes.md#combined-d2-initial-verification-notices)

The owner-supplied recipient must still be an active Manager assignee with authorized activity scope. The transaction writes the in-app Notification, pending email intent and unique original-completion marker together. Historical notices remain available in storage. UC-17 owns production scheduling, presentation and provider delivery. [Owner gates](#owner-dependencies-and-release-gates)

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
| UC-21 scoped queue, session data and saved list | B1–B3 real attendance management | Scoped Completed queue, reviewed manual and CSV/XLSX edits, scoped paginated audit history | Broader UC-21 acceptance and owner validation | T005, T011–T019, T028, T075 |
| UC-21 proposal, confirmation and reconfirmation | C2b real on isolated PostgreSQL | Bilingual Manager actions, whole-activity `If-Match`, immutable versions, atomic reconciliation, scoped receipt replay and operation history. The normal application serves the proposal and version reads and rejects confirmation writes | Authoritative policy and Requests integrations, shared writer enablement and downstream reader rollout | T020–T027, T030–T035, T068, T070, T076 |
| UC-21 official Participation List and PDF | Real version APIs and bilingual latest-only PDF | The popup pages immutable versions and participants independently. PDF always uses the latest complete snapshot and remains available during Pending Reconfirmation or after Attendance List deletion | Shared locale integration and integrated UC-21 acceptance | T005, T021, T030, T031, T033–T035, T061, T072, T075 |
| UC-21 initial verification notices | Bounded evaluation and durable queue on isolated PostgreSQL | Original audit deadline, single scoped recipient source, one durable notice per completion and kind, and first-version suppression | Authoritative recipient selection, shared runner, panel and delivery integration | T020, T029, T069 |
| UC-22 scope, input, preview and commit | Demo | MSW CSV and in-memory counts | XLSX, owner scope/policy, storage, score events and audit | T036–T046, T067 |
| UC-23 owned history and integrity | Integrated and exercised against the C2b writer | Reads the latest committed version during Pending Reconfirmation. Published eligibility changes carry the correction marker and supported legacy outcomes remain available. Separate MSW | Upstream evidence signoff and shared consumer rollout | T010, T027, T028, T047–T052, T065, T076 |
| UC-24 summary and drill-down | Demo | MSW scores, real shared semester reference | Owned score repository and live routes | T049, T054, T055, T057–T060 |
| UC-24 aggregation | Partial | Standalone server fixture tests | Authoritative evidence, policy and cross-consumer validation | T025, T026, T039, T053, T055, T056, T068, T073 |

## E1 official-result readers

| Consumer | Read path and source rule |
| --- | --- |
| UC-23 Participation History | `readParticipationHistory` scopes `Registration.user_id` to the authenticated student. From the latest `ParticipationListVersion`, it matches both registration and student identities in the evaluated roster, attendees and participants. It checks current Participation for a verified member and uses committed `correctedRegistrationIds` for the badge. Supported pre-version legacy outcomes still use active Participation and scoped completion, attendance and audit evidence. Newly added registrations absent from the official evaluation receive an unavailable outcome. |
| UC-24 aggregation | `calculateStudentTrainingScores` consumes controlled evidence for the designated historical semester and policy. It excludes proven invalidated dependent awards, includes approved independent Appeals and approved external Recognition, and uses the effective award amount with adjustment provenance. Duplicate activity identities and ambiguous sources withhold authoritative totals. One adjustment identity cannot contribute through two awards. T055 still owns the production evidence read. |
| Manager Reports | `registrations()` keeps the existing live `Attendance` totals and separately counts active `Participation` joined through the scoped registration and activity. `trainingScores()` keeps the confirmed-student cohort and existing Participation-linked `TrainingScore.points_awarded` formula. It excludes invalidated rows with a Participation-origin claim. |
| Admin Reports | `activities()` counts active Participation under the existing activity filters. `trainingScores()` continues to resolve the student through the Participation/Registration or Recognition join and uses the effective award amount and existing filters. The new predicate excludes only proven invalidated dependent credit. The existing organization filter continues to exclude Recognition without a matching activity. |
| AI registration and scores | `ai_my_registration_v` uses official session evidence once a version exists. Its original registration scope and integer counts remain in use. Before the first official result its existing legacy Attendance and Schedule projections apply. `ai_my_score_v` retains its Participation-backed scope and excludes proven invalidated dependent credit. `AiToolViewsRepository.myRegistrations` continues to bind the authenticated user. The score view has no current tool caller in the server. |
| System Administration | `AdminConfigRepository` checks historical award existence directly in `TrainingScore` for policy use, criterion award count and criterion/semester policy preview. Those reads continue to see invalidated historical awards. |

The same committed version remains visible after attendance edits and list deletion. A new version and the award effects appear together on successful reconfirmation. Reports and AI retain their existing source definitions, including supported legacy credit, while the Requests owner decides unresolved provenance. The [E1 PostgreSQL comparison](pr-notes.md#e1-isolated-reader-and-mock-evidence) records the transaction pause and rollback, and the exact rollout gates.

## E2 isolated UC-21 workflow

The confirmation service reads claims and award candidates for the whole activity workset together and classifies each identity with the same policy, origin and adjustment checks as before. Each new award retains the existing locked claim path. This removes the repeated database reads in the proposal and reconciliation plan. The normal application still exposes only the read path for official results.

The attendance browser pass used the normal Express app and production Next proxy. The confirmation pass used the same transport with a disposable backend supplied with controlled policy and approved Appeal evidence. It confirmed the initial list, held it through changes, published an empty version and requalified an original award. The deterministic notice suite separately verified enqueue and replay, and the restricted-role test exercised authorization and the persisted pending intent. [E2 acceptance](pr-notes.md#e2-validation-and-acceptance)

## M4 post-merge workflow evidence

The normal Express and production Next browser pass exercised authentication, navigation, manual and CSV/XLSX review, repairs and exclusions, cancellation, empty saved lists, history, stale recovery and the disabled writer. The controlled pass exercised four official versions, replay and no-op, pending state, loss of eligibility and requalification, independent credit, deletion and latest-only English/Vietnamese PDFs. The Student browser verified owned corrected history, the semester/activity filters and official attendance detail. Scoped ordering and whole-activity evidence were also checked by the serial PostgreSQL/HTTP suite.

The account-level suite checked live permission and ceiling changes, direct preview access, revoked drafts, scoped versions, disabled accounts and separate Student grants. The UC-23 reader and shared reports/AI tests checked committed evidence and rollback. Notices ran against the merged UC-17 tables with deterministic clocks and a lease-only test. [Execution and results](pr-notes.md#m4-post-merge-acceptance)

The UC-22/24 workflow sections above record the tested pre-rebaseline mock and aggregation behavior. Version 2 scoring changes and the associated contract, scope and evidence design await F0 after M6. [M5 source handoff](m5-source-handoff.md)

## Owner dependencies and release gates

- **Activity Management and Registration** — Retain the completion event and confirm the responsible Manager, actual qualifying session links and activity-start cutoff. [T064/T065](tasks.md)
- **System Administration and academic data** — Supply the approved unique activity criterion binding, semester-specific fixed values and caps, assigned Student Affairs faculty and verified historical membership. [T025, T040, T066, T067](tasks.md)
- **Requests and shared awards** — Coordinate one internal activity award identity, preserve separately authorized credit and approved adjustments, and use approved external Recognition identity. CHK028 remains open for a compliant missing-score Appeal source under the existing Participation/Recognition XOR. Requirements owners still need to align the UC-24 source list with BR-SCO-08 and Vision NFR-REL-03. [T026, T064, T068, T073](tasks.md) · [CHK028](checklists/plan-review.md)
- **Notifications, localization and consumers** — Activity Management must supply the single accountable assignee even where several `ActivityManage` rows exist. UC-17 still owns the production runner, notification presentation, and external delivery/retry. Current PDF and popup language uses the Function 7 locale adapter. Notice creation uses the recipient's supplied locale with Vietnamese fallback. UC-08 shared preference and Report/AI consumer integration remain open. [T063, T065, T069, T070](tasks.md)
- **Database and rollout** — Migrations 012–017 add saved lists, immutable versions, shared award claims, actor-scoped confirmation receipts, durable notice markers and compatible AI views. Isolated replay, rollback, independent credit preservation and paired fixture writers passed. The Supabase equivalent of 017 is staged pending coordinated Requests integration, shared packaging and runtime grants. The disposable fixture omits demo migration 008. [T071/T075](tasks.md)
