# Specification Quality Checklist: Requests System

**Purpose** Review the Function 10 specification for completeness and readiness for planning.\
**Created and reviewed** 2026-12-06 · **Feature** [Requests System](../spec.md)\
**Review ownership** Built-in Specify requirements-quality review. A checked item records a satisfied quality criterion. An unchecked item identifies an outstanding decision, acceptance condition or verification. **Result** 15 of 16 satisfied. Real-mode release evidence remains open.

## Content Quality

- [x] CHK001 Requirements describe observable behavior. The endpoints inventory identifies existing operations and gaps required by Constitution II. Detailed design remains with Plan.
- [x] CHK002 Each story names the student's or Manager's goal, the reason for its priority and a test that can start from prepared records.
- [x] CHK003 Student and Manager journeys use business terms. The status table, entities and occurrence, assessment and revocation examples explain terms needed to evaluate the outcomes.
- [x] CHK004 All mandatory template sections are present, together with role visibility, per-screen states, API gaps, source authority, dependencies, decision backlog and acceptance evidence.

## Requirement Completeness

- [x] CHK005 No inline clarification markers remain. D5 records the confirmed filing-faculty rule.
- [x] CHK006 The confirmed current-faculty and scoring-semester rule makes window selection testable, including after a transfer.
- [x] CHK007 Each success criterion gives an observable numerator, count, threshold or invariant and names the records, actor or comparison needed to measure it.
- [x] CHK008 Success criteria use task completion, visibility, status, timing, usability, persistence and score outcomes. Constitution-required environment checks are identified separately.
- [x] CHK009 S2.2, S3.2 and S4.4 specify the applicable window and outcomes for filing and edits. S5.14 and S5.15 cover scoped configuration.
- [x] CHK010 Edge cases cover private evidence, duplicates and legitimate repeats, missing records, semester and faculty changes, information rounds, concurrent actions, rollback, retries and notification outages.
- [x] CHK011 The boundary identifies five use cases, three request types and the lawful source and authorized effect needed for each scoring path. The ownership section and API gaps specify what remains with other features.
- [x] CHK012 Assumptions, historical evidence, current working-copy observations, owner decisions and integration gates are identified independently. Each backlog item references affected requirements and scenarios.

## Feature Readiness

- [x] CHK013 FR-006 and FR-018 have definitive acceptance coverage for faculty window selection. FR-037 retains configuration acceptance coverage.
- [x] CHK014 Five independently testable stories cover the primary flows. US2/UC-26 and US3/UC-33 have distinct subjects, assignment cases, duplicate keys, submission tests and approval scenarios.
- [ ] CHK015 SC-001–SC-011 define release evidence. Real-mode evidence for Function 10 remains pending, including faculty-window enforcement and G1–G5.
- [x] CHK016 The specification leaves new API shapes, data models, migration sequencing, component design and scoring implementation to the owners in later phases.

## Notes

**Source coverage audit.** Each row uses the flow labels in the latest Function 10 requirements. The range for each story includes any additional integrity or accessibility scenarios.

| Use case | Scenario inventory | Source flows traced |
| --- | --- | --- |
| UC-25 | S1.1–S1.6 (6) | Basic and A1–A7 |
| UC-26 | S2.1–S2.7 (7) | Basic and A1, A2, A4, A6–A9 |
| UC-33 | S3.1–S3.6 (6) | Basic and A1, A2, A4, A6–A9 |
| UC-27 | S4.1–S4.8 (8) | Basic and A1–A11, all three request types and all seven statuses |
| UC-28 and supporting window configuration | S5.1–S5.15 (15) | Basic and A1–A10, including distinct approvals S5.2–S5.4 and faculty window configuration S5.14–S5.15 for UC-26/UC-33 |

**Review record.** The baseline Specify review established use-case coverage and preserved owner and release gates. The targeted revision preserves existing IDs and adds FR-037, S5.14–S5.15 and SC-011. Eligible filings enter ordinary UC-28 review with potential matches displayed. Confirmed duplicate decisions require an authorized reviewer and a recorded reason. No real-mode tests were executed.

**Readiness.** Ready for feature-wide Plan. Function 7 CHK028, G1-G5 and real-mode evidence remain open.

### Archived questions from the Specify review

These prompts are retained as review history. The accepted decisions and current owner dependencies are in the specification’s clarification history and backlog.

#### Question 1 · Lawful source for an internal award (D2)

**Context.** FR-027 says “A new internal award requires a valid authorized participation source under the current contract.”\
**What we need to know.** Which authorized participation evidence can support a new internal award when a score is missing?

| Option | Answer | Implication |
| --- | --- | --- |
| A | Require an existing official eligible participation result. | If it is absent, the official participation workflow must resolve eligibility before this award can be approved. |
| B | Permit a request-driven correction through the authorized Function 7 official-result process. | The owners must specify proof and authority for the correction, how it becomes official and what is preserved on reconfirmation before award creation. |
| C | Defer new awards via UC-26 and initially permit only corrections to compatible existing awards. | Missing-score submissions remain trackable while approval requiring a new award stays gated. |
| Custom | Supply the lawful source, authorizing actor and required proof. | Owners verify that it fits the source constraint and official reconciliation rules. |

#### Question 2 · External criterion resolution (D3)

**Context.** S5.2 says “An omitted proposed criterion requires authoritative resolution before scoring.”\
**What we need to know.** Who resolves an omitted or inapplicable external scoring criterion and on what authority?

**Resolved by R26.** The authorized reviewing Manager selects the applicable rule using submitted evidence and the published semester policy. Activity category is independent of scoring. Option B describes the authority.

| Option | Answer | Implication |
| --- | --- | --- |
| B | The authorized faculty reviewer selects from historically applicable criteria using documented evidence rules. | The decision records who selected the criterion and the evidence and policy supporting it. |
| C | A designated policy owner determines the applicable criterion case by case. | Students can submit without a proposal. Scoring awaits the owner's determination. |
| Custom | Identify the authority and resolution rule, including invalid proposals. | The rule can then be tested independently of the external event and semester decisions. |

#### Question 3 · Non-activity occurrence and count (D4)

**Context.** S5.4 starts with “verified evidence for an authorized count change”.\
**What we need to know.** What evidence and authorization determine the cumulative count change for a non-activity appeal?

| Option | Answer | Implication |
| --- | --- | --- |
| A | An authoritative record establishes the corrected cumulative count. | Compare that count with the current UC-22 count and apply the signed difference after verifying authority. |
| B | An authorized reviewer verifies a distinct occurrence or reversal against prior effects. | Establish the authorized delta, recheck intervening direct entries and derive the resulting UC-22 cumulative count. |
| C | The non-activity scoring owner must supply a case-specific determination before approval. | Submission and non-scoring review remain available while a score-changing decision awaits an authorized count. |
| Custom | Define the proof, decision authority and treatment of repeated occurrences. | The resulting count and request lineage must remain compatible with UC-22. |

**Current disposition** D2’s agreed award-source rule retains the Function 7 CHK028 integration gate. D3 records historical rule selection. D4 records the shared occurrence, assessment, outcome and status lifecycle.
