# myHCMUS PA5 Test Plan


## 1. Objectives and scope

Verify important account, profile, activity discovery, AI and registration workflows on a candidate build. Check approved success and rejection behavior, persistence and user-visible feedback. Record outcomes, defects, retests and release risks for PA5.

| Selected use case | Planned cases | Coverage |
| --- | ---: | --- |
| UC-01 Log in | 10 | Three roles, input validation, access failures and existing sessions. |
| UC-03 Manage own profile | 10 | View and edit, password, avatar, ownership and validation. |
| UC-04 Discover activities | 10 | Catalog, filters, search, detail visibility and retrieval retry. |
| UC-06 Chat with AI Student Assistant | 10 | Grounded activity and registration answers, conversational context, refusals and recovery. |
| UC-10 Register for an activity | 10 | Registration window, eligibility, session choice, conflicts, persistence and capacity. |
| UC-13 Join an activity waiting list | 10 | Opt-in, queue order, eligibility, leaving, promotion and unsupported situations. |
| **Total** | **60** |  |

The workbook holds the finalized case designs. The AI correctness cases require an enabled candidate and authorized live provider access. Record the AI blocker and its impact on PA5 if unavailable, since §A requires functional correctness evidence for AI-powered features. Production load, real student records, official university database integration and infrastructure fault exercises are outside the active functional suite.

## 2. Testing approach

| Stage | Responsible | Approach |
| --- | --- | --- |
| Development unit | Developers | Apply equivalence partitioning and boundary-value analysis to inputs and state rules. Reuse focused tests for cases already represented in the repository. |
| Development component | Developers | Check UI and API contracts, validation, dependency failures and persistence at component boundaries. Note where an existing test uses a fake store or provider. |
| Development system | Developers and Tester | Execute the selected use cases on an integrated candidate using isolated synthetic data. Verify visible results and persisted state where expected. Retest fixes and impacted flows. |
| Release | Business Analyst | Review requirements-based evidence, feasible NFR checks and remaining risk. The Team Leader joins the readiness decision. |

Manual checks are the default. Reuse named unit and API tests only for the coverage they provide. Use the system run for normal user workflows and live AI answer correctness. Playwright is optional for stable, repeatable smoke flows if available. 

## 3. Environment and tools

- **Candidate.** Identify the commit, URL, API mode and applied migration ledger. Use the Next.js/React/TypeScript client, Express/Node API and PostgreSQL through documented local Docker Compose or an approved test deployment. Use real API mode for integrated results. Record the Windows browser and version used. A local, disposable database permits fixture setup without affecting shared data.
- **Accounts and fixtures.** Use two distinct eligible students, an occupant or third student, an ineligible student (one of the same accounts where the fixture permits), a Manager, an Administrator and a disabled account. Prepare known phone/avatar values, one small JPG and PNG, a GIF, and published, draft and cancelled activities. Set known session times, visibility, capacity, faculty/year, booking and queue state. Schedule open/closed fixtures around the candidate server time with slack. Use browser profiles to keep accounts separate. Reset state between changes.
- **AI.** Confirm the provider, quota, database views, consent and candidate configuration before scoring integrated AI cases. Prepare distinct known titles, schedules and registration records. Compare claims and links with the fixture. Save redacted prompts, replies and source records.
- **Tools.** Use Excel for case and report workbooks, Jira for linked defects, DevTools for ordinary request interruption and evidence, and Spec Kit for traceability. Existing Vitest and `node:test` suites cover named checks. Browser DevTools may interrupt one client request when the workbook calls for it. Record this as a client-side failure simulation.

## 4. Schedule and responsibilities

The original PA5 test milestones were **9–16 December 2026**. The table preserves that window without assigning actual dates or claiming progress. Confirm dates and named owners before execution.

| Sequence within the original window | Responsible | Output |
| --- | --- | --- |
| Prepare cases and review expected results | Tester drafts, Developers check feasibility, BA reviews | Approved case list and recorded decisions |
| Prepare an isolated environment and verify readiness | Developers prepare, Tester checks | Candidate, account and fixture list |
| Execute functional checks and collect evidence | Developers and Tester | Results and linked defects |
| Fix, retest and check regressions | Developers fix, Tester retests, Team Leader tracks | Retest evidence and outstanding issues |
| Review selected NFRs, report and assess release | BA leads, Tester supplies records, Team Leader co-decides | Completed report and recorded readiness decision |

## 5. Entry, completion and release criteria

**Entry.** Record candidate build and environment. Confirm case sources, synthetic accounts and fixtures, including test files and date windows. Confirm access for roles and the intended database. Confirm AI provider and quota for UC-06. Defer unapproved expectations and record blocked prerequisites. Execute other ready cases independently.

**Test completion.** Record an execution outcome for each planned in-scope case. A blocked attempt has a date, reason and evidence and remains visible as unfinished execution. Document unattempted work and any approved scope change. Link each failed case to a bug report, retain fixed defects with retest evidence, complete the per-feature summary, and document outstanding issues and limitations. A completed report may contain failures. PA5 still calls for executing all designed in-scope cases.

**Release readiness.** The BA and Team Leader evaluate open critical and high-severity defects and their effect on core workflows, review selected NFR evidence and unresolved risks, then record Ready, Not Ready or Decision Pending with rationale. Evaluate important failures explicitly before signing off.
