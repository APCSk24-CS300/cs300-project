# Feature Specification: Participation and Training Scores

**Feature Branch**: `feat/functional-group-7`

**Created**: 2026-12-05

**Status** — F0 design reconciled against Resolution V2. Implementation and owner release gates remain open.

**Input**: Function 7 for myHCMUS, covering UC-21 through UC-24.

## Clarifications

### Session 2026-12-05

- Q: Which faculty should determine who can enter or correct a student's prior-semester non-activity score after the student transfers? → A: Use the student's faculty in the scoring semester. Block the entry or correction until membership for that semester can be verified.

- Q: Which scoring policy governs awards, delayed entries, and corrections for a scoring semester? → A: Use that semester's bound policy regardless of processing date. A uniquely current semester without a binding can use the latest applicable verified policy with actual publication time. Honor future designations and preserve prior results and policy provenance. Block changes when no applicable approved binding can be established.
- Resolution V2 governs policy rule identity, distinct occurrences and logical semester assessments. Preserve one Student + Activity base claim and use policy-defined groups for eligible additional effects.

- Q: Who may correct attendance after verification? → A: The authorized Activity Manager may save the correction and explicitly reconfirm its score effect under the existing scoped attendance-correction authority.

- Supplied resolution · **Session evidence** — Reuse existing session associations and supported qualifying evidence. Missing support is a cross-feature dependency.
- Supplied resolution · **History** — UC-23 keeps Pending Verification, Overdue, Verified and Not Eligible with a Corrected indicator. Once available, the latest official version governs outcomes and evidence.
- Resolution V2 · **Policy** — Bind each scoring semester to its approved policy and interpretation. Use the same evaluator in UC-21, UC-22 and UC-24.
- Supplied resolution · **Existing and duplicate awards** — Verify eligible participation with valid existing independently authorized activity credit without a second award. The later source-boundary clarification governs what qualifies. Flag legacy duplicates and withhold affected totals as authoritative.
- Supplied resolution · **Deadline** — Use 120 elapsed hours from Completed, displayed in Vietnam time. Missing configuration does not change the deadline.
- Resolution V2 · **Import review** — Group identical logical inputs and preserve row references. Require repair or exclusion of conflicting inputs.
- Plan refinement · **Internal and external credit** — Activity-linked participation and internal Appeals use the internal Activity ID, its designated scoring semester and its approved historical policy, with one award per Student + Activity. External Recognition uses the existing approved Recognition identity and scoring-semester rules.
- Revision 2026-12-06 · **Confirmation** — Attendance changes remain pending until explicit reconfirmation of the complete eligible list. Prior results and credits stay official until that commit. Initial verification has one deadline and notice lifecycle.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Record and review session attendance (Priority: P1)

As an authorized Activity Manager, I can navigate from the Completed queue to an activity and then a session and review an attendee-only list before saving.

**Independent test** — Use a Completed single-session activity and a multi-day, multi-session flexible activity with real configured sessions, distinct roster selections and no scoring configuration.

1. **Given** scoped and out-of-scope activities in different states, **when** I filter or search the queue, **then** only scoped Completed matches are paged by actual completion, oldest first. Undated legacy items show unavailable timing. Direct unauthorized activity/session requests and pre-Completed writes are denied (FR-001, FR-018).
2. **Given** configured sessions with supported registration links, **when** I open the detail, **then** cards are scheduled-time ordered and each shows registered count, attended count, list state and next action. Missing evidence is reported by the same rule for all schedules (FR-001, FR-003).
3. **Given** a Missing or Saved list, **when** I create, add, remove individually or in bulk, or replace in a draft, **then** authorized search, current-page select-all, deltas, confirm/save and cancel are available. A saved empty list advances progress, Delete removes the saved marker, and registration stays unchanged. Destructive saves require acknowledgement and a reason if they affect previously verified results (FR-002, FR-007).
4. **Given** a CSV or XLSX with valid, duplicate, wrong-session and invalid numbers, **when** I upload, select a compatible operation, repair or exclude rows and review, **then** the resulting counts and differences are explicit. A malformed or empty file cannot apply. Replace discloses removed students and requires explicit confirmation (FR-002).
5. **Given** a pending draft, **when** I cancel it or live activity, roster, revision or authority materially changes, **then** no obsolete update commits. A successful write emits a scoped operation history delta with no business audit for cancelled or unchanged edits (FR-003, FR-007, FR-018–020).

### User Story 2 - Confirm official participation and reconcile activity credit (Priority: P1)

As an authorized Activity Manager, I can review a complete proposal and explicitly confirm an official result with reproducible evidence.

**Independent test** — Use a Completed multi-session activity, threshold boundary and saved-empty list, an independent authorized award, and test-only historical policy.

1. **Given** any missing session list, unsupported evidence or invalid threshold, **when** I open results, **then** the system shows progress and blockers and offers no confirmable new proposal. Otherwise it shows qualified participants, evidence counts and added, removed and unchanged students (FR-004).
2. **Given** a valid proposal and policy, **when** I explicitly confirm, **then** a version and any Participation, credit and audit changes commit together, even when the participant list is empty. A policy failure or forced rollback leaves attendance and prior official results intact (FR-006, FR-017, FR-019, FR-022).
3. **Given** a verified activity, **when** I change or delete a session list, **then** the latest version and credit remain official while Pending Reconfirmation. On successful reconfirmation, only the applicable changes occur. Requalification reuses the award, still-eligible students retain records, independent awards and approved adjustments survive, and equivalent eligibility with new evidence can be confirmed (FR-006, FR-007, FR-017).
4. **Given** exact retries, unchanged evidence or concurrent confirmations, **when** I submit, **then** the server avoids duplicate versions and awards and rejects stale new intents. The popup shows the latest official version and prior versions without edit controls (FR-006, FR-007, FR-019).
5. **Given** no official version, **when** the clock reaches reminder due, deadline equality or overdue, **then** notices deduplicate, equality remains on time, and the overdue flag stays independent of result state and blockers. First confirmation stops the lifecycle and records late initial success. Reconfirmation triggers no additional deadline or notices (FR-005).
6. **Given** an official version, **when** I export after subsequent edits or list deletion, **then** the PDF uses only the latest confirmed snapshot in the chosen language. Before initial confirmation the PDF is unavailable (FR-008, FR-021).

7. **Given** a valid participation-only or outcome-deferred binding, **when** I confirm eligible evidence, **then** it can publish without a numeric award. A required base rule with missing configuration blocks confirmation. **Given** an independently qualifying organizer outside the roster, **when** I record an Additional Award, **then** it affects credit through its own lifecycle without changing the official version. (FR-006/017/022)

### User Story 3 - Record and correct non-activity training scores (Priority: P1)

As an authorized Student Affairs Office Manager, I can review policy-permitted integer points, rule selections or statuses for students in my assigned faculties, enter each qualifying occurrence or semester assessment, and correct or revoke it.

**Independent acceptance** — With controlled authority and historical policy, review manual and CSV/XLSX rows containing two distinct donations, a duplicate and a conflict, GPA zero, unknown orientation and a signed violation. Confirm valid rows, correct and revoke selected records with reasons, and exercise stale scope, concurrent first creation, exact replay and audit rollback. Prior-semester membership must come from the selected semester. An unavailable provider blocks the affected operation. No raw GPA, external certificate or upload of evidence is mandatory. (FR-009–014, FR-018–022)

### User Story 4 - Inspect personal participation history (Priority: P2)

As a student, I can inspect my own participation history and understand the verification outcome of each activity.

**Why this priority**: Students need visibility into what has been verified and what remains unresolved.

**Independent Test**: Use existing participation outcomes across two semesters for two students and exercise filters and direct detail access.

**Acceptance Scenarios**:

1. **Given** my history spans multiple semesters and activities, **When** I apply either filter or open a record, **Then** I see the matching own records and activity details with accurate verification outcomes (FR-015).
2. **Given** my completed activity has an evaluable outcome, **when** I view it, **then** I see the existing student-facing status and any Corrected indicator. After an official result exists, an attendance change or missing session list preserves the latest confirmed outcome and its evidence until reconfirmation (FR-005, FR-015).
3. **Given** no matching history, a retrieval failure, or a reference belonging to another student, **When** I open the list or detail, **Then** the appropriate empty, retryable error, or access-denied outcome appears without exposing another student's data (FR-015, FR-018, FR-020).
4. **Given** reliable evidence of successful verification but no corresponding Participation record, **When** I view my history, **Then** I see an explanation without a Verified label, the inconsistency is flagged for authorized review, and no replacement record or credit is created. An absent record alone does not trigger the exception for unverified or ineligible students (FR-015, FR-019).

### User Story 5 - Inspect personal training scores (Priority: P2)

As a student, I can view my accumulating semester score by category, section, rule and authorized source, with raw and effective effects and a classification separate from the number.

**Independent acceptance** — Exercise six category bounds, semester cap, section 1.3.2 replacement, P02/P03 supplementary effects, signed deductions and a two-occurrence cap. Verify orientation override, classification restrictions/conflicts, no records versus confirmed zero, incomplete assessment, unavailable policy and integrity withholding. Read only the authenticated student's records and validate cross-semester conflicts before filtering. Count compatible adjustments once and exclude superseded or revoked effects. Use fixture inputs for unavailable owner contracts. (FR-014, FR-016–018, FR-020–022)

### User Story 6 - Use Function 7 in Vietnamese or English (Priority: P2)

As a student or Manager, I can use the feature in my selected interface language.

**Why this priority**: Users must understand score effects, corrections, and decisions in either supported language. This is a release requirement across the preceding stories.

**Independent Test**: Use the shared language control with representative screens and feedback from all four use cases.

**Acceptance Scenarios**:

1. **Given** no language choice has been made, **When** a Function 7 page opens, **Then** it uses Vietnamese. **When** I switch between Vietnamese and English, **Then** navigation, form and table labels, statuses, validation, previews, results, and applicable notifications use the selected language (FR-021).
2. **Given** localized dates, numbers, or Vietnamese names and diacritics, **When** I view records or obtain a supported export, **Then** presentation follows the applicable locale and university terminology and preserves diacritics. If a translation cannot load, the shared fallback keeps the workflow usable (FR-021).

### Edge Cases

- Empty activities, sessions, rosters, history, and score results are distinct from retrieval failure.
- Unknown or mismatched student and session identifiers, duplicate rows, invalid points or statuses, and unavailable policies must produce actionable review feedback.
- A pre-start cancellation or roster change can invalidate a preview. Historical attendance remains available for audit and does not make a cancelled registration eligible.
- At 120 elapsed hours initial verification remains on time. Initial overdue is a separate indicator after that instant until first confirmation, including when attendance or scoring configuration is missing.
- Repeated submissions, conflicting attempts, cancellation, and persistence failures must preserve consistent committed results.
- Full valid score effects remain available for inspection even when displayed totals reach the applicable bounds.
- A delayed award or correction can be processed after a later semester adopts different points. The processing date does not change the policy or interpretation for the designated scoring semester.
- A missing Participation record backed by reliable evidence of successful verification and a legacy duplicate award are data-integrity exceptions. Explain and flag the affected result for authorized review without automatic remediation.
- Legacy records with ambiguous criteria or unavailable policy cannot be used to fabricate credit. See the dependencies for unsupported session configurations.

## Requirements *(mandatory)*

### Functional Requirements

| ID | Requirement | Traceability |
| --- | --- | --- |
| FR-001 | Attendance & Result MUST list only scoped Completed activities. Search and filters MUST precede pagination and known actual completion times MUST sort ascending. Display completion, deadline, progress, result state and overdue separately. The activity detail MUST show actual configured sessions as vertically ordered cards with scheduled times, counts, list state and Create or Manage. The session page MUST support only linked Confirmed registrations and attendance after Completed across all scheduling types. | UC-21 steps 1–3, A1/A4; BR-PAR-01–03/05, BR-ACT-14/23, BR-REG-09/21 |
| FR-002 | The session editor MUST support reviewed manual Create, Add, Remove, Replace and Delete, including search, row checkboxes, explicitly scoped select-all, bulk removal, counts and cancel. A saved empty list completes that session. Deleting the list makes it Missing. Student-number CSV/XLSX MUST parse before operation selection, support Create, Add, Remove and Replace, deduplicate input, show row dispositions and proposed additions/removals/final counts and allow repair or exclusion. Replace MUST acknowledge the final proposal and removals. Empty or invalid-only files MUST NOT clear attendance. | UC-21 steps 3–4, A2–A3; BR-PAR-03–05 |
| FR-003 | Revalidate live scope, Completed status, Confirmed registration and session associations on save. Preserve registration and historical attendance across edits. Report unsupported configured-session or registration evidence without inferring sessions or students. Registration and Activity Management retain ownership of the activity-start cancellation cutoff. | UC-21 A1/A3/A4, UC-11/14; BR-REG-11/19/25, BR-PAR-02/05 |
| FR-004 | Generate a read-only proposal only for a Completed activity with at least one configured session, a saved list for every session, supported qualifying associations and a valid configured threshold. Require the minimum distinct valid attended sessions and attendance at every applicable mandatory session for each Confirmed registration. Optional sessions count toward the minimum. Show added, removed and unchanged participants against the latest official list. Preserve a separate progress count and report blockers. | UC-21 step 5, A1/A5; BR-PAR-07/10 |
| FR-005 | The initial deadline MUST be 120 elapsed hours after the actual Completed transition and displayed in Vietnam time. Initial overdue begins strictly after equality with no official version. The revised API reports missing reliable completion as `COMPLETION_UNAVAILABLE`. Existing legacy readers keep `COMPLETION_ANCHOR_UNAVAILABLE`. Send the responsible Manager one reminder due 24 hours before the deadline and one overdue notice due strictly after it while the initial obligation is open. First official confirmation, including an empty version, ends it. Inputs and reconfirmation MUST NOT restart the clock. Allow and record late initial confirmation. | UC-21 A7, UC-17; BR-PAR-12, BR-NOT-11/13 |
| FR-006 | Explicit confirmation MUST publish the immutable official version, Participation reconciliation, applicable base-credit effects and audit atomically, including for empty lists. Use the designated semester's approved base binding. The assigned organizing Manager selects the category, mode and applicable rule with activity.manage and ActivityManage under the existing general Activity approval workflow. A participation-only or deferred-outcome binding can publish without numeric credit. Missing mandatory base configuration blocks confirmation. Show the latest list with scoped history. After an official version exists, Additional Awards use separate reviewed operations for qualifying students, including those without Registration or Verified Participation. | UC-21 step 6, A4/A6; BR-PAR-06/07/11, BR-ACT-16/24, BR-SCO-19/20 |
| FR-007 | Result state MUST be Incomplete Attendance, Pending Verification, Verified or Pending Reconfirmation. Attendance saves MUST preserve official participation and credits. Evidence changes after confirmation, including deletion, MUST mark Pending Reconfirmation. Reconfirmation MUST reconcile the complete eligible list, preserving still-eligible records, invalidating newly ineligible dependent results, creating or reactivating newly eligible records under one award identity, and preserving valid independently authorized credit and approved adjustments. Exact retries and unchanged evidence MUST produce zero duplicate effects. Changed evidence with unchanged eligibility MAY be confirmed as a new version. Audit attendance deltas, destructive reasons when prior results are affected, and compact version/score changes. Provide scoped operation history. | UC-21 A3–A6/A9, BR-PAR-08/11, BR-ADM-08/09 |
| FR-008 | Authorized Managers MUST be able to export a bilingual PDF of the latest official version once one exists, including during Pending Reconfirmation. Use the confirmed activity information, version, confirmer and timestamp, participant identities, attendance evidence and count. PDF MUST omit live proposals and expose no historical version selector. | UC-21 A8; BR-PAR-13, BR-ADM-07, NFR-COM-02 |
| FR-009 | UC-22 MUST require live score.submit, effective Student Affairs Office membership, explicit ManagerFaculty assignment and certified student membership in the scoring semester. Transfers occur between semesters. Unknown historical membership cannot use the current profile. Revalidate authority at confirmation and fail closed for missing required assignment or membership. Q08's producers are outside Function 7. | UC-22 steps 1, 4 and alternatives; BR-ACC-03, BR-SCO-16/17, BR-ADM-11 |
| FR-010 | Accept individual or bulk manual and CSV/XLSX rows for one real occurrence or one logical semester assessment. Validate policy, student identity, permitted points, supported measurements and categorical outcomes. The selected workflow supplies the semester. Resolve faculty, reviewer, timestamps and provenance from the authorized Manager?s reviewed entry. Visibly group identical inputs with original row references. Conflicting inputs for the same logical identity stay unconfirmable until repaired or excluded. | UC-22 steps 2–3; BR-ACC-02/03, BR-SCO-07/16/17 |
| FR-011 | Derive fixed signed amounts from the selected rule. Accept policy-approved discrete integer values or an authorized Manager's integer selection within an up-to range. Ambiguous numeric inputs require rule/outcome identity. A confirmed zero, explicit unknown and absent assessment have distinct meanings. Raw GPA and external evidence uploads are optional. | UC-22 step 2; BR-SCO-03/07/12/16/17/19/20; clarification 2026-12-05 |
| FR-012 | Before confirmation show before/after effective state, signed impact, warnings, dispositions and individual source row references. Support repair/exclusion and require a reason and explicit acknowledgement for corrections and revocations. | UC-22 step 3; BR-SCO-10/16/17 |
| FR-013 | Atomically confirm state, append immutable correction/revocation history and record actor, reason, time, submission provenance and receipt. Exact replay, unchanged rows, cancellation and failed or unauthorized changes create zero extra effects. | UC-22 step 4; BR-SCO-10/16/17, BR-ADM-09 |
| FR-014 | Preserve full valid signed source amounts. Apply policy prerequisites, exclusive and supplementary groups and rule-level limits, clamp six category subtotals independently at 0 and 20/25/20/25/10/20, apply the orientation override and cap their sum at 100. | UC-22 alternatives, UC-24 step 3; BR-SCO-18/20 |
| FR-015 | Students MUST see only their own participation history, filter by semester and activity, and inspect details. In revised UC-21 cases before a first official result, use existing Pending Verification/Overdue semantics when evaluable or show unavailable evidence. Do not turn a live proposal into an official outcome. After confirmation use the latest official outcome and evidence. Corrected accompanies the underlying outcome after an official correction. Reliable successful verification with missing Participation is an integrity exception. Explain and flag it without claiming Verified or replacing records or credit. | UC-23, BR-PAR-09, FR-004–007 |
| FR-016 | Students MUST see only their own historical policy version, semester total, category/section/rule and source breakdown, raw and effective effects, classification and assessment status. Distinguish confirmed zero, no records, incomplete assessment, unavailable configuration and integrity exceptions. Withhold an authoritative total for incomplete required inputs and unresolved integrity or configuration. | UC-24 steps 1–4 and alternatives; BR-ACC-04, BR-SCO-03/04/07/12/16–18/20 |
| FR-017 | Preserve one Student + Activity base claim, TrainingScore and its source constraints. Use policy-defined replacement or supplementary entitlements for other effective awards. Attribute internal credit to its designated semester, count effective awards and compatible adjustments once, and preserve unresolved duplicates, source or mapping conflicts for review without publishing an affected authoritative total. Consume Function 10 approvals only through an agreed source and identity contract. | UC-21 step 6 and A10, UC-24 steps 2–3, UC-25/28; BR-ACT-16/24, BR-SCO-01–05/08/09/11/15–17, BR-REQ-18; clarification 2026-12-05 |
| FR-018 | The system MUST enforce active-account authentication, staff activity or assigned-faculty scope, and student ownership on every protected operation. It MUST revalidate authority at confirmation and correction and deny access without disclosure or unauthorized mutation. Post-verification attendance corrections require the Activity Manager's attendance-correction authority for that activity as defined in FR-007. | UC-21–24; BR-ACC-01–04/06, BR-ADM-11/12, NFR-SEC-03/04 |
| FR-019 | Mutations MUST preserve existing records on cancellation and prevent duplicate effects when retried. Only reviewed, confirmed valid changes form the submission. The system MUST revalidate current values and authority at confirmation and reject stale or conflicting previews. On confirmation failure, none of the confirmed batch's attendance, participation, evidence lifecycle, score, or required audit changes, as applicable, may commit. | UC-21 A7/A9/A10, UC-22 steps 3–4; BR-PAR-08, BR-ADM-08/09, NFR-REL-01/03 |
| FR-020 | Each screen and independently loaded region MUST show loading, meaningful empty, error with retry where applicable, and success states. Confirmations MUST provide pending and result feedback and prevent duplicate submission. Errors MUST be understandable and avoid technical details. | UC-21 A1/A3/A9, UC-22 alternative flows, UC-23 A1/A4, UC-24 alternative flows; Constitution V, NFR-REL-05 |
| FR-021 | Function 7 MUST use Vietnamese by default and support English through the shared UC-08 language mechanism and fallback. Both languages MUST cover navigation, forms, controls, tables, filters, statuses, validation, warnings, notifications, previews, results, and all screen states, with appropriate date, number, and university terminology presentation. | UC-08, UC-21–24; NFR-LOC-01/02/04–06, NFR-SCA-INT-06 |
| FR-022 | Awards, delayed entries and corrections MUST use the approved policy and immutable interpretation bound to the designated semester. Preserve established bindings. For a uniquely current unbound semester, bind the latest applicable approved policy using the actual publication time. Honor explicit future designations and withhold unsupported historical semesters. Preserve historical credit and provenance. Missing or incompatible binding blocks affected changes. | UC-21 step 6, UC-22 steps 1/4, UC-24 step 1, UC-30; BR-SCO-07/10/12–14/19/20; Clarification 2026-12-05 |

### Non-functional Requirements

- **NFR-SEC-03/04/06** — Enforce authorization independently of visible controls. Keep actor, action, time, and before/after context on audited changes, protected from ordinary-user modification.
- **NFR-REL-01/03/04/05** — Preserve atomic related changes and accurate score totals. Explain data-integrity exceptions without asserting successful verification or an authoritative affected total. Notification delivery failure must be reported or retried separately from a successful business transaction. Keep errors understandable.
- **NFR-COM-02/05** — Provide PDF exports and applicable in-app and email notifications through the existing notification capability.
- **NFR-SCA-INT-05, NFR-MAI-07** — Preserve awarded values and applied policy provenance across activation. Respect approved changes for new credit within the designated effective semesters and the defined one-day window.
- **NFR-LOC-01–06, NFR-SCA-INT-06** — Preserve Vietnamese diacritics in display, search where activity search is used, notifications, and exports. Use Vietnam time, dd/MM/yyyy and 24-hour time, and appropriate number formatting. Support translation updates independently of business behavior.

### Key Entities

- **Activity, session, and registration** — Provide the completion event, designated scoring semester, attendance threshold, and the student's session associations and registration status.
- **Attendance List** — An explicit per-session saved state and revision with attendee membership only. A draft or legacy attendance row by itself establishes no saved list.
- **Participation proposal and official version** — A read-only proposal, immutable confirmed evidence/history, scoped operational Participation records and separate initial deadline and overdue flag.
- **Policy version and interpretation** — Category, section and rule, applicable limits and stable historical provenance.
- **Scoring evidence** — One current revision per real occurrence or logical semester assessment, with immutable history.
- **Score contribution** — An authorized activity, recognition, non-activity, or approved adjustment effect with student, rule or assessment group, semester and source provenance.
- **Data-integrity exception** — A flagged missing verified Participation record or duplicate activity award requiring authorized review. It does not replace the participation lifecycle or authorize a replacement record or award.
- **Audit record and notification** — Accountable change history and verification reminders or overdue messages.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** — Scoped completion order, configured-session cards, missing versus saved-empty progress, all manual and both file operations, invalid-row reasons and no inferred evidence pass in real integration and mock parity.
- **SC-002** — No new result exists with missing required evidence. Initial and repeated confirmation, including empty and unchanged eligibility under new evidence, produce exactly the expected versions. Reminder, equality, overdue, late success and deduplication match the original clock.
- **SC-003** — Distinct occurrence and assessment fixtures pass integer/rule/status validation, duplicate/replay, stale authority, correction/revocation and atomic rollback. Identical rows create at most one effect and unresolved conflicts create none.
- **SC-004** — Owned totals pass six-category, rule-limit, replacement/supplementary, signed deduction, orientation and classification fixtures. Verified eligible sources contribute once, and integrity, unavailable and incomplete inputs withhold affected authoritative totals. Historical policy and source values remain auditable.
- **SC-005** — Unauthorized, cancelled, stale and failed writes create zero unauthorized effects. Committed attendance changes and official confirmation have traceable deltas. Failed confirmation preserves the last official result and saved lists. Prior-semester evidence entries with unverifiable faculty remain blocked.
- **SC-006** — All release acceptance scenarios for the four use cases can be completed in either Vietnamese or English, with Vietnamese default and readable loading, empty, error, and success feedback.
- **SC-007** — Every UC-23 acceptance scenario shows the correct underlying outcome and any applicable Corrected indicator. Each missing-record exception withholds Verified and creates zero replacement records or awards.

## Assumptions

- The feature uses existing identities, activity and session selection, registration rosters, faculty and semester data, historical policy, shared UI, import/export, audit, and notifications where available. Existing Manager/Admin report behavior and existing consumer contracts are preserved.
- Controlled providers supply representative scope, historical policy and owner results for isolated acceptance.
- Scope comprises UC-21–UC-24 and their necessary integration with UC-08, registration, scoring policy, notifications, and authorized request outcomes. The request submission and approval workflows and staff report redesign are outside this feature.
- Data-integrity exceptions are explained and flagged for authorized review. Remediation and replacement-record workflows are outside Function 7.

### Dependencies and implementation gaps

- **Q08 faculty scope** — Student Affairs and Academic Data own Manager assignments and semester-effective membership. Function 7 consumes scope and revalidation and continues independently with controlled providers.
- **Policy, Activity and Registration** — Supply approved historical bindings and base-rule provenance, actual completion, accountable manager and qualifying session evidence. Keep required confirmation gated when evidence is missing.
- **Function 10 and legacy adjustments** — Q10/CHK028, Q12 and Q13 require approved remedies, identity, designated semester, effective adjustments and coordinated duplicate protection. See the [release gates](implementation-readiness.md#deferred-owner-decisions-before-shared-activation).
- **Shared delivery** — Shared locale, notices, equivalent consumer semantics and managed-target grants/rehearsal continue as owner gates. M4/E2 acceptance covers the earlier UC-21 and UC-23 baseline.

### Feature endpoints and API gaps

[OpenAPI 1.11.0](../../../docs/api/openapi.yaml) adds planned policy evidence and owned policy score operations. Existing criterion-based contracts retain their semantics and UC-21/UC-23 operations remain compatible. See the [operation matrix](contracts/participation-training-scores-api.md#operations).

### References

- [Current use cases](../../../docs/requirements/use-case-specifications.md) and [Function 7 requirements](../../../docs/requirements/function_7.md)
- [Business Rules](../../../docs/analysis-and-design/business-rules.md), [Vision and NFRs](../../../docs/requirements/vision-document.md), and [database business requirements](../../../docs/analysis-and-design/db/business-requirements.md)
- [Latest codebase assessment](../../../docs/analysis-and-design/function-7-codebase-assessment.md)
- [Project Constitution](../../../.specify/memory/constitution.md), [Spec Kit convention](../../../docs/guides/spec-kit-convention.md), and [project Spec Kit workflow](../../../docs/guides/vercel-spec-kit.md)
