# Feature Specification: Participation and Training Scores

**Feature Branch**: `feat/functional-group-7`

**Created**: 2026-12-05

**Status** — Revised UC-21 Phase A, ready for design review. Implementation and acceptance remain open.

**Input**: Function 7 for myHCMUS, covering UC-21 through UC-24.

## Clarifications

### Session 2026-12-05

- Q: Which faculty should determine who can enter or correct a student's prior-semester non-activity score after the student transfers? → A: Use the student's faculty in the scoring semester. Block the entry or correction until membership for that semester can be verified.

- Q: Which scoring policy governs awards, delayed entries, and corrections for a scoring semester? → A: Use that semester's approved policy regardless of processing date. New policies can take effect no earlier than the next semester's start. Activation leaves prior results and policy provenance intact. Block changes when no applicable approved policy can be established.
- Q: If verified participation and approved recognition already credit the same student, activity, and criterion for different amounts, which credit should count in the student's total? → A: Enforce one award per student and activity across both workflows, including concurrent attempts. Flag any existing duplicate as a data-integrity violation without automatically selecting, combining, or modifying records.

- Q: When a Manager lowers a cumulative count and credited occurrences appear to have different original values, which occurrences should the reduction reverse? → A: Valid occurrences of a criterion in one semester all use its single predefined value. Calculate the signed difference in counts times that semester's predefined value. No individual occurrence allocation is needed.

- Q: Who may correct attendance after verification? → A: The authorized Activity Manager may save the correction and explicitly reconfirm its score effect under the existing scoped attendance-correction authority.

- Supplied resolution · **Session evidence** — Reuse existing session associations and supported qualifying evidence. Missing support is a cross-feature dependency.
- Supplied resolution · **History** — UC-23 keeps Pending Verification, Overdue, Verified and Not Eligible with a Corrected indicator. Once available, the latest official version governs outcomes and evidence.
- Supplied resolution · **Policy** — Consume one approved fixed value per criterion and semester. Coordinate legacy configuration compatibility in Plan.
- Supplied resolution · **Existing and duplicate awards** — Verify eligible participation with valid existing independently authorized activity credit without a second award. The later source-boundary clarification governs what qualifies. Flag legacy duplicates and withhold affected totals as authoritative.
- Supplied resolution · **Deadline** — Use 120 elapsed hours from Completed, displayed in Vietnam time. Missing configuration does not change the deadline.
- Supplied resolution · **Import review** — Visibly group identical counts and require correction or exclusion of conflicting counts. Preserve confirmation atomicity.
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

### User Story 3 - Maintain cumulative non-activity scores (Priority: P1)

As an authorized Student Affairs Office Manager, I can submit cumulative occurrence counts for my assigned faculties and understand the resulting awards, deductions, and corrections before confirming them.

**Why this priority**: Count-based updates preserve university-defined scoring and prevent repeated submissions from creating new credit.

**Independent Test**: Use an assigned faculty, a historical semester, and configured positive and negative criteria. Submit higher, equal, and lower counts using manual entry and CSV/XLSX.

**Acceptance Scenarios**:

1. **Given** an authorized Manager selects an assigned faculty and semester, **When** manual or CSV/XLSX entries are submitted for review, **Then** the preview shows existing and submitted counts, signed changes, validation errors, and warnings, before any mutation (FR-009–012).
2. **Given** an invalid student, a missing, negative, fractional, or otherwise invalid count, missing or inapplicable policy, or a student outside the selected faculty, **When** entries are validated, **Then** affected rows are identified with reasons and may be corrected or excluded. An invalid or unsupported file yields an actionable error and no score change (FR-010, FR-012).
3. **Given** an existing count of two and a submitted count of three, **When** the submission is confirmed, **Then** the newly credited occurrence contributes +4 when the semester's predefined value is +4, or −4 when it is −4. The first two occurrences retain their recorded effects. **When** the same confirmed count is resubmitted, **Then** it is shown as Unchanged and produces no new score effect (FR-011).
4. **Given** an existing count of two and an allowed correction to zero, **When** the Manager reviews it, **Then** the reduction and signed impact are highlighted. With that semester's predefined value of +4 the correction is −8, and with a value of −4 it is +8. A policy introduced for a later semester has no effect on either result. **When** the Manager explicitly confirms, **Then** the audit records the before/after counts, signed effect, actor, reason, and time. Cancelling leaves records unchanged (FR-011–013).
5. **Given** an otherwise valid entry would take accumulated scores above a limit, **When** the Manager confirms it, **Then** the full entry is preserved and limits apply to calculated totals (FR-014).
6. **Given** two Managers preview the same current count, **When** one commits a change and the other tries to confirm the stale preview, **Then** the stale confirmation is refused and the Manager can refresh. **Given** a failure while saving a confirmed batch, **When** the operation returns an error, **Then** none of that batch's count, score, or required audit changes are committed. Rows rejected or excluded during preview are outside the confirmed batch (FR-013, FR-018–020).
7. **Given** a Manager lacks an assigned faculty or attempts to operate on an unassigned faculty, **When** they open or submit the workflow, **Then** access to the affected faculty operation is denied (FR-009, FR-018).
8. **Given** a student's faculty has changed since the selected prior semester, **When** a Manager reviews or confirms an entry or correction, **Then** the student's verified faculty for that scoring semester governs the check against the Manager's authorized faculties. If membership for that semester cannot be verified, the affected entry or correction is blocked with a reason and no score change (FR-009, FR-018).
9. **Given** repeated counts for the same student, criterion, and semester, **When** the Manager previews them, **Then** identical valid counts are visibly flagged and grouped into one selectable effective entry with the original input-row references. **When** the Manager selects and confirms it, **Then** only that entry may produce a score effect. Different counts make the affected key non-confirmable until the conflict is corrected or excluded. Neither a sum nor the highest count is chosen automatically (FR-010, FR-012, FR-019).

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

As a student, I can view my own training score by semester and understand the records that contribute to each criterion.

**Why this priority**: A total with source detail lets students understand their progress and corrections.

**Independent Test**: Use historical semester fixtures containing each authorized score source, a cross-semester activity, and an approved correction.

**Acceptance Scenarios**:

1. **Given** authorized contributing records and a semester policy, **When** I select the semester and open a criterion, **Then** I see the bounded semester total, criterion breakdown, and contributing awards, deductions, and approved adjustments (FR-014, FR-016).
2. **Given** attendance without verified participation, independently authorized internal Appeal credit, an invalidated participation-derived contribution, or an approved adjustment already applied to a source, **When** the total is calculated, **Then** credit based solely on unverified attendance and the invalidated participation-derived contribution are excluded. Valid independently authorized Appeal credit remains included, and the approved adjustment contributes only once (FR-006, FR-007, FR-017).
3. **Given** an activity spans two semesters or a later semester changes its scoring policy, **When** I switch semesters, **Then** activity credit appears only in the designated scoring semester and the earlier semester retains its applicable historical rules (FR-016, FR-017).
4. **Given** no score data, a retrieval failure, or another student's reference, **When** I request scores, **Then** I see an explained empty or zero state, a retryable error without misleading totals, or an access denial, respectively (FR-016, FR-018, FR-020).
5. **Given** a new policy is approved during one semester for a later semester, **When** it activates at or after the next semester's start, **Then** existing awards are unchanged. New credit in the designated later semester uses its approved value. Delayed entries and corrections for the earlier semester still use that earlier semester's approved value, even when processed after activation (FR-011, FR-022).
6. **Given** no applicable approved policy can be established, **When** a score change is attempted, **Then** the change is blocked and the missing configuration is reported (FR-022).
7. **Given** participation and an internal Appeal both attempt to award a student credit for one activity, **When** either award is recorded, **Then** at most one award exists and it uses the activity's designated scoring semester, even if the Appeal is approved later. An internal Appeal without a valid Activity ID fails at the Requests boundary. A distinct activity under the same criterion can still contribute credit. Valid external Recognition uses its approved target semester without an internal Activity ID (FR-017, FR-022).
8. **Given** legacy duplicates for the same student and activity, including awards of different values, **When** the score view encounters them, **Then** it explains that the affected total cannot be confirmed, flags the violation for authorized review, and leaves both awards and their audit history intact without selecting, summing, overwriting, or deleting either award (FR-017).

### User Story 6 - Use Function 7 in Vietnamese or English (Priority: P2)

As a student or Manager, I can use the feature in my selected interface language.

**Why this priority**: Users must understand score effects, corrections, and decisions in either supported language. This is a release requirement across the preceding stories.

**Independent Test**: Use the shared language control with representative screens and feedback from all four use cases.

**Acceptance Scenarios**:

1. **Given** no language choice has been made, **When** a Function 7 page opens, **Then** it uses Vietnamese. **When** I switch between Vietnamese and English, **Then** navigation, form and table labels, statuses, validation, previews, results, and applicable notifications use the selected language (FR-021).
2. **Given** localized dates, numbers, or Vietnamese names and diacritics, **When** I view records or obtain a supported export, **Then** presentation follows the applicable locale and university terminology and preserves diacritics. If a translation cannot load, the shared fallback keeps the workflow usable (FR-021).

### Edge Cases

- Empty activities, sessions, rosters, history, and score results are distinct from retrieval failure.
- Unknown or mismatched student and session identifiers, duplicate rows, invalid counts, and unavailable policies must produce actionable review feedback.
- A pre-start cancellation or roster change can invalidate a preview. Historical attendance remains available for audit and does not make a cancelled registration eligible.
- At 120 elapsed hours initial verification remains on time. Initial overdue is a separate indicator after that instant until first confirmation, including when attendance or scoring configuration is missing.
- Repeated submissions, conflicting attempts, cancellation, and persistence failures must preserve consistent committed results.
- Full valid score effects remain available for inspection even when displayed totals reach the applicable bounds.
- A delayed award or correction can be processed after a later semester adopts different points. The processing date does not change the policy or fixed value for the designated scoring semester.
- A missing Participation record backed by reliable evidence of successful verification and a legacy duplicate award are data-integrity exceptions. Explain and flag the affected result for authorized review without automatic remediation.
- Legacy records with ambiguous criteria or unavailable policy cannot be used to fabricate credit. See the dependencies for unsupported session configurations.

## Requirements *(mandatory)*

### Functional Requirements

| ID | Requirement | Traceability |
| --- | --- | --- |
| FR-001 | Attendance & Result MUST list only scoped Completed activities. Search and filters MUST precede pagination and known actual completion times MUST sort ascending. Display completion, deadline, progress, result state and overdue separately. The activity detail MUST show actual configured sessions as vertically ordered cards with scheduled times, counts, list state and Create or Manage. The session page MUST support only linked Confirmed registrations and attendance after Completed across all scheduling types. | UC-21 steps 1–3, A1/A4; BR-PAR-01–03/05, BR-ACT-14/23, BR-REG-09/21 |
| FR-002 | The session editor MUST support reviewed manual Create, Add, Remove, Replace and Delete, including search, row checkboxes, explicitly scoped select-all, bulk removal, counts and cancel. A saved empty list completes that session. Deleting the list makes it Missing. Student-number CSV/XLSX MUST parse before operation selection, support Create, Add, Remove and Replace, deduplicate input, show row dispositions and proposed additions/removals/final counts and allow repair or exclusion. Replace MUST acknowledge the final proposal and removals. Empty or invalid-only files MUST NOT clear attendance. | UC-21 steps 3–4, A2–A3; BR-PAR-03–05 |
| FR-003 | Revalidate live scope, Completed status, Confirmed registration and session associations on save. Preserve registration and historical attendance across edits. Report unsupported configured-session or registration evidence without inferring sessions or students. Registration and Activity Management retain ownership of the activity-start cancellation cutoff. | UC-21 A1/A3/A4, UC-11/14; BR-REG-11/19/25, BR-PAR-02/05 |
| FR-004 | Generate a read-only proposal only for a Completed activity with at least one configured session, a saved list for every session, supported qualifying associations and a valid configured threshold. Evaluate distinct valid attended sessions for each Confirmed registration and show added, removed and unchanged participants against the latest official list. Preserve a separate progress count and report blockers. | UC-21 step 5, A1/A5; BR-PAR-07/10 |
| FR-005 | The initial deadline MUST be 120 elapsed hours after the actual Completed transition and displayed in Vietnam time. Initial overdue begins strictly after equality with no official version. The revised API reports missing reliable completion as `COMPLETION_UNAVAILABLE`. Existing legacy readers keep `COMPLETION_ANCHOR_UNAVAILABLE`. Send the responsible Manager one reminder due 24 hours before the deadline and one overdue notice due strictly after it while the initial obligation is open. First official confirmation, including an empty version, ends it. Inputs and reconfirmation MUST NOT restart the clock. Allow and record late initial confirmation. | UC-21 A7, UC-17; BR-PAR-12, BR-NOT-11/13 |
| FR-006 | Explicit confirmation of fresh, eligible evidence MUST create an immutable official version with the confirming Manager, confirmation time, participant identities and reproducible evidence, together with Participation reconciliation, applicable activity-credit effects and required audit in a single transaction. Support an empty participant list. Use the activity's designated semester and approved fixed historical criterion policy. Missing or inconsistent configuration MUST block confirmation independently of attendance recording. Display the latest official list by default in a scoped popup with history. | UC-21 step 6, A4/A6; BR-PAR-06/07/11, BR-ACT-16/24, BR-SCO-19/20 |
| FR-007 | Result state MUST be Incomplete Attendance, Pending Verification, Verified or Pending Reconfirmation. Attendance saves MUST preserve official participation and credits. Evidence changes after confirmation, including deletion, MUST mark Pending Reconfirmation. Reconfirmation MUST reconcile the complete eligible list, preserving still-eligible records, invalidating newly ineligible dependent results, creating or reactivating newly eligible records under one award identity, and preserving valid independently authorized credit and approved adjustments. Exact retries and unchanged evidence MUST produce zero duplicate effects. Changed evidence with unchanged eligibility MAY be confirmed as a new version. Audit attendance deltas, destructive reasons when prior results are affected, and compact version/score changes. Provide scoped operation history. | UC-21 A3–A6/A9, BR-PAR-08/11, BR-ADM-08/09 |
| FR-008 | Authorized Managers MUST be able to export a bilingual PDF of the latest official version once one exists, including during Pending Reconfirmation. Use the confirmed activity information, version, confirmer and timestamp, participant identities, attendance evidence and count. PDF MUST omit live proposals and expose no historical version selector. | UC-21 A8; BR-PAR-13, BR-ADM-07, NFR-COM-02 |
| FR-009 | The system MUST let an authorized Student Affairs Office Manager select an assigned faculty and semester and manage only eligible students belonging to that selected faculty. For the current semester, use authoritative current faculty under the existing eligibility rules. For a prior-semester entry or correction, the student's verified faculty in the selected scoring semester MUST govern authorization. If membership for that semester cannot be verified, the system MUST block the affected entry or correction until it can be verified. | UC-22 steps 1–4, A3–A5, A13; BR-ACC-03, BR-SCO-16/17, BR-ADM-11 |
| FR-010 | The system MUST accept student IDs, criteria, and cumulative counts through individual or multiple manual entries or CSV/XLSX import. Counts MUST be nonnegative whole numbers and comply with applicable policy restrictions. Missing, negative, fractional, or otherwise invalid counts MUST be rejected. The system MUST validate faculty membership, authorization, policy, and file validity and, for the same student, criterion, and semester, MUST visibly flag identical valid counts and group them into one effective entry that the Manager can explicitly select for confirmation. Duplicate input-row references MUST remain available for review, and individual duplicate inputs MUST NOT be confirmable or produce separate score effects. Different counts MUST be flagged as conflicts and make the affected key non-confirmable until the conflict is corrected or excluded. The system MUST NOT sum counts or automatically choose the highest. | UC-22 steps 2–5, A1–A6, A9; BR-ACC-02/03, BR-SCO-07/16/17 |
| FR-011 | The system MUST treat each count as cumulative for its student, criterion, and semester. Each criterion MUST have exactly one predefined point value per occurrence under the approved policy for that semester. All qualifying occurrences MUST use that value. The signed change MUST equal (submitted count − existing count) × the selected semester's predefined points per occurrence. A higher count applies the signed award or deduction, an equal count produces no score change, and a lower count applies the signed correction only after explicit Manager confirmation. Managers MUST NOT override points. | UC-22 step 5, A6/A8/A12, special requirements; BR-SCO-03/07/12/16/17/19/20; clarification 2026-12-05 |
| FR-012 | Before confirming, the Manager MUST see existing and submitted counts, signed impact, warnings, and valid and rejected entries with reasons, and be able to correct or exclude rejected entries. Reduced counts, including a permitted correction to zero, MUST be highlighted and require explicit confirmation of the correction. | UC-22 steps 6–7, A9–A10/A14; BR-SCO-10/16/17 |
| FR-013 | On confirmation the system MUST record valid count changes and corrections, recalculate affected scores, preserve before/after counts and score effects with issuer, reason, and time, and show processing results. Cancelled, unchanged, unauthorized, and failed entries MUST produce no score change. | UC-22 steps 7–9, A8–A11/A14; BR-SCO-10/16/17, BR-ADM-09 |
| FR-014 | The system MUST preserve the full value of otherwise valid score entries, apply the applicable criterion maxima when calculating totals, and keep the semester total in the 0–100 range. Accumulated excess alone MUST NOT cause rejection or truncation of the underlying entry. | UC-22 A7, UC-24 step 3; BR-SCO-18/20 |
| FR-015 | Students MUST see only their own participation history, filter by semester and activity, and inspect details. In revised UC-21 cases before a first official result, use existing Pending Verification/Overdue semantics when evaluable or show unavailable evidence. Do not turn a live proposal into an official outcome. After confirmation use the latest official outcome and evidence. Corrected accompanies the underlying outcome after an official correction. Reliable successful verification with missing Participation is an integrity exception. Explain and flag it without claiming Verified or replacing records or credit. | UC-23, BR-PAR-09, FR-004–007 |
| FR-016 | Students MUST be able to select a semester, view their own total and criterion breakdown under its applicable historical policy, and inspect contributing authorized awards, deductions, and adjustments. | UC-24 steps 1–5, A1/A4–A7; BR-ACC-04, BR-SCO-03/04/07/12/16–18/20 |
| FR-017 | The system MUST enforce one award per student and activity at the time of awarding through participation or an internal Activity Appeal, including concurrent attempts. An existing award MUST block a second award regardless of criterion or source, while distinct activities under one criterion may each earn credit. Existing valid independently authorized credit for that activity MUST NOT block eligible verification under FR-006. Existing awards MUST be changed only through authorized corrections or adjustments. When existing duplicate awards are detected, the system MUST flag a data-integrity violation for authorized review, preserve the records and audit history, and withhold affected totals as authoritative until resolution. It MUST NOT automatically select, sum, overwrite, or delete an award. The calculation MUST include only authorized sources, count an approved adjustment once, and attribute all credit associated with an internal activity to its designated scoring semester under the applicable policy regardless of processing date. Internal Appeals MUST reference a valid Activity ID at the Requests boundary. External Recognition MUST use its existing approved source identity and applicable target semester. Source or semester violations MUST be flagged without inferring or repairing an activity identity. | UC-21 step 8, UC-24 steps 2–3 and A2–A4/A7–A8, UC-25/28; BR-ACT-16/24, BR-SCO-01–05/08/09/11/15–17, BR-REQ-18; clarification 2026-12-05 |
| FR-018 | The system MUST enforce active-account authentication, staff activity or assigned-faculty scope, and student ownership on every protected operation. It MUST revalidate authority at confirmation and correction and deny access without disclosure or unauthorized mutation. Post-verification attendance corrections require the Activity Manager's attendance-correction authority for that activity as defined in FR-007. | UC-21–24; BR-ACC-01–04/06, BR-ADM-11/12, NFR-SEC-03/04 |
| FR-019 | Mutations MUST preserve existing records on cancellation and prevent duplicate effects when retried. Only reviewed, confirmed valid changes form the submission. The system MUST revalidate current values and authority at confirmation and reject stale or conflicting previews. On confirmation failure, none of the confirmed batch's attendance, participation, occurrence-count, score, or required audit changes, as applicable, may commit. | UC-21 A7/A9/A10, UC-22 A8/A10/A11/A14; BR-PAR-08, BR-ADM-08/09, NFR-REL-01/03 |
| FR-020 | Each screen and independently loaded region MUST show loading, meaningful empty, error with retry where applicable, and success states. Confirmations MUST provide pending and result feedback and prevent duplicate submission. Errors MUST be understandable and avoid technical details. | UC-21 A1/A3/A9, UC-22 A2/A9/A11, UC-23 A1/A4, UC-24 A1/A5; Constitution V, NFR-REL-05 |
| FR-021 | Function 7 MUST use Vietnamese by default and support English through the shared UC-08 language mechanism and fallback. Both languages MUST cover navigation, forms, controls, tables, filters, statuses, validation, warnings, notifications, previews, results, and all screen states, with appropriate date, number, and university terminology presentation. | UC-08, UC-21–24; NFR-LOC-01/02/04–06, NFR-SCA-INT-06 |
| FR-022 | Awards, delayed entries, and corrections MUST use the approved policy for the designated scoring semester regardless of processing date. New policies MUST take effect no earlier than the start of the next semester and MUST NOT take effect during an ongoing semester or apply retroactively. Activation MUST leave previously awarded values and applied policies intact. The system MUST preserve historical policies, awarded values, and audit history, and MUST block a score change with a missing-configuration explanation when no applicable approved policy can be established. | UC-21 step 8, UC-22 A6/A12, UC-24 A4, UC-30; BR-SCO-07/10/12–14/19/20; Clarification 2026-12-05 |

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
- **Criterion and applicable scoring policy** — A single predefined value per criterion and scoring semester, applicable limits, and historical policy provenance.
- **Non-activity occurrence count** — Cumulative qualifying occurrences per student, criterion, and semester, with its changes and signed effects.
- **Score contribution** — An authorized activity, recognition, non-activity, or approved adjustment effect with student, criterion, semester, and source provenance.
- **Data-integrity exception** — A flagged missing verified Participation record or duplicate activity award requiring authorized review. It does not replace the participation lifecycle or authorize a replacement record or award.
- **Audit record and notification** — Accountable change history and verification reminders or overdue messages.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** — Scoped completion order, configured-session cards, missing versus saved-empty progress, all manual and both file operations, invalid-row reasons and no inferred evidence pass in real integration and mock parity.
- **SC-002** — No new result exists with missing required evidence. Initial and repeated confirmation, including empty and unchanged eligibility under new evidence, produce exactly the expected versions. Reminder, equality, overdue, late success and deduplication match the original clock.
- **SC-003** — All higher, equal, and lower count examples match the signed difference formula for both positive and negative semester-specific values. Equal counts produce zero additional credit, and every reduction requires explicit confirmation. Identical valid rows yield one explicitly confirmable effective entry with reviewable input-row references and no separate duplicate effects. A key with unresolved conflicting rows produces zero score changes.
- **SC-004** — Across all award-source and historical-semester acceptance cases, students see each eligible effect once, with credit based solely on unverified attendance and invalidated participation-derived contributions excluded, valid independently authorized internal Appeal credit preserved, no duplicate cross-semester credit, and a total within 0–100. Valid source values remain intact above aggregate caps. Policy activation changes zero existing awards. Concurrent award attempts result in at most one credit per student and activity. Verification with valid existing activity credit creates zero new awards. Detected duplicates are flagged and affected totals are withheld as authoritative without changing source records. Original values and applied versions remain auditable.
- **SC-005** — Unauthorized, cancelled, stale and failed writes create zero unauthorized effects. Committed attendance changes and official confirmation have traceable deltas. Failed confirmation preserves the last official result and saved lists. Prior-semester count entries with unverifiable faculty remain blocked.
- **SC-006** — All release acceptance scenarios for the four use cases can be completed in either Vietnamese or English, with Vietnamese default and readable loading, empty, error, and success feedback.
- **SC-007** — Every UC-23 acceptance scenario shows the correct underlying outcome and any applicable Corrected indicator. Each missing-record exception withholds Verified and creates zero replacement records or awards.

## Assumptions

- The feature uses existing identities, activity and session selection, registration rosters, faculty and semester data, historical policy, shared UI, import/export, audit, and notifications where available. Existing Manager/Admin report behavior and existing consumer contracts are preserved.
- For acceptance examples, an otherwise valid first submission has no prior occurrences and starts from a count of zero. A qualifying occurrence count is a nonnegative whole number.
- Scope comprises UC-21–UC-24 and their necessary integration with UC-08, registration, scoring policy, notifications, and authorized request outcomes. The request submission and approval workflows and staff report redesign are outside this feature.
- Data-integrity exceptions are explained and flagged for authorized review. Remediation and replacement-record workflows are outside Function 7.

### Dependencies and implementation gaps

- **Activity Management and Registration** — Confirm the actual Completed event, responsible Manager and supported qualifying links for actual sessions. Missing required links and the activity-start cutoff remain owner work for every scheduling type.
- **Criterion and policy configuration** — Provide the activity's single applicable criterion and approved semester-specific predefined values. Reuse UC-30 activation without rewriting prior awards and retain the approved semester policy across delayed entries and occurrence-count corrections. Independent attendance, eligibility, review, and UI development can continue using mock, test, or disposable local environments. Any temporary bypass is restricted to those environments. In normal use, final verification stays incomplete until required scoring configuration exists. The verification deadline and notification obligations still apply.
- **Policy compatibility** — Coordinate existing weights and minimums with the policy owner during Plan. Function 7 consumes the single approved semester value and applies documented limits. Any proposed rule that changes the supplied fixed value or aggregation limits needs explicit business approval.
- **System Administration, Requests, and Notifications** — Provide assigned-faculty authority and verifiable student faculty membership for the selected prior semester. Provide approved internal Appeal effects with a valid Activity ID, approved external Recognition effects using the existing source identity, and shared Student + Activity uniqueness at award time, and delivery for verification reminders and overdue notices.
- **Shared delivery** — Close the missing user-facing operations and standalone cumulative, signed scoring capability in Plan. Plan owns the canonical contract update under Constitution II, compatibility, detailed data and concurrency design, migration and integration choices, notification scheduling and delivery, audit evidence and exception routing, and cross-feature award enforcement.

### Requirement status

The Phase A workflow governs revised UC-21. Owner integrations, migrations and real acceptance remain open.

### Documentation alignment

UC-22 A7 and BR-SCO-20 agree on preserving valid source values and capping totals. BR-PAR-12, BR-NOT-13, and the confirmed decisions use the Completed transition as the deadline anchor and permit late verification with audit. The current registration cutoff and missing criterion integration are implementation gaps. The narrower wording of BR-SCO-08 and NFR-REL-03 still omits sources explicitly authorized by UC-24 and BR-SCO-02/16/17. This specification follows UC-24's explicit source list and excludes credit based solely on unverified attendance. Independently approved recognition remains an authorized source. The older OpenAPI scope note remains a later contract-alignment item.

The next-semester effective-date wording was confirmed in Clarify. The [Business Rules row](../../../docs/analysis-and-design/business-rules.md#L113) contains the exact wording with an incomplete identifier, `BR-SCO-`. The complete identifier remains unavailable. BR-SCO-12–14, UC-30 A5/A10, and NFR-SCA-INT-05 provide related traceability, and BR-SCO-19 supports the fixed value. FR-022 aligns with the [database requirement](../../../docs/analysis-and-design/db/business-requirements.md#L223), UC-30 A5, BR-ADM-02, and the [existing UC-30 test](../../server/tests/integration/adminConfig.test.ts#L177) that activation preserves awarded scores. FR-017 applies the confirmed Student + Activity award identity across participation and recognition. BR-SCO-15 and the database design describe deduplication for the same criterion. Function 7 enforces the confirmed activity-level boundary even when inconsistent or legacy data uses different criteria.

**Requests and activity ownership alignment** — [UC-25](../../../docs/requirements/use-case-specifications.md#L398), [BR-REQ-01/02 and BR-SCO-15](../../../docs/analysis-and-design/business-rules.md#L107), and the [database later-semester rule](../../../docs/analysis-and-design/db/business-requirements.md#L231) still describe internal recognition or later-semester attribution. The confirmed Function 7 boundary uses internal Appeal plus the designated activity scoring semester. The Requests owner must align the shared rules and producer before release. The existing database describes several assigned Managers. Function 7 uses one accountable activity owner and retains existing activity scope and authorized assignments, with no collaborative editing model.

### Feature endpoints and API gaps

The [API operation matrix](contracts/participation-training-scores-api.md#operations) maps UC-21–UC-24 to [OpenAPI 1.8.1](../../../docs/api/openapi.yaml) and its [change log](../../../docs/api/openapi-changes.md).

- UC-21 uses the OpenAPI 1.8.1 Attendance & Result operations in the [operation matrix](contracts/participation-training-scores-api.md#operations). B1 serves the scoped Completed queue/detail, progress, session lists and drafts, manual list deletion and operation history. Revised client wiring, whole-activity proposals, version history, official confirmation and latest-only PDF remain gaps.
- UC-22 reserves `listNonActivityScoreFaculties`, `listNonActivityScoreSemesters`, `listNonActivityScoreCriteria`, `createNonActivityScorePreview`, `getNonActivityScorePreview`, `repairNonActivityScorePreview`, `cancelNonActivityScorePreview` and `confirmNonActivityScorePreview`. Faculty scope, prior membership and scoring policy remain prerequisites.
- UC-23 serves `listOwnParticipation`, `getOwnParticipation` and `listOwnTrainingScoreSemesters` in real mode. Official-version compatibility is open. UC-24 reserves `getOwnTrainingScores` and `listOwnScoreContributions`. CHK028 stays a Requests-owned release gate.

The [Plan screen matrix](plan.md#frontend-and-localization) maps role visibility and screen states.

### References

- [Current use cases](../../../docs/requirements/use-case-specifications.md) and [Function 7 requirements](../../../docs/requirements/function_7.md)
- [Business Rules](../../../docs/analysis-and-design/business-rules.md), [Vision and NFRs](../../../docs/requirements/vision-document.md), and [database business requirements](../../../docs/analysis-and-design/db/business-requirements.md)
- [Latest codebase assessment](../../../docs/analysis-and-design/function-7-codebase-assessment.md)
- [Project Constitution](../../../.specify/memory/constitution.md), [Spec Kit convention](../../../docs/guides/spec-kit-convention.md), and [project Spec Kit workflow](../../../docs/guides/vercel-spec-kit.md)
