# AI Usage Notes

**Project:** myHCMUS  
**Course:** CS300 - Software Engineering  
**Purpose:** Record the AI tools, prompts, tasks, generated content, and the student's review or validation activities.

> **Scope note:** This document consolidates the OpenCode history, the Claude Code terminal excerpts, and the prompts available in the conversation records. Repeated continuation messages and routine status questions are grouped or omitted where they do not introduce a new task.

## 1. OpenCode

### Session 1: Spec Kit setup and Landing Page specification

- **Tool:** OpenCode 1.19.5
- **Model:** `deepseek-v4.1-flash-free`
- **Provider / platform:** OpenCode CLI in the terminal
- **Access time:** November 13, 2026, 00:13-02:46 (UTC+7)
- **Purpose:** Establish frontend engineering principles and prepare the myHCMUS public Landing Page specification and implementation artifacts.

**Prompts used**

1. `/speckit.constitution Establish engineering principles for the myHCMUS frontend.`
2. `/speckit.specify Build the public Landing Page at route \`/\`.`
3. `Clarify the Landing Page specification for myHCMUS.`
4. `Create the technical implementation plan for the myHCMUS Landing Page.`
5. `Generate an implementation task breakdown for the myHCMUS Landing Page.`

**AI-generated or AI-assisted content**

The AI helped create or refine the frontend Constitution, feature specification, clarification records, implementation plan, research notes, data model, contracts, quickstart guide, checklist, and task breakdown.

**Student contribution and validation**

The student provided the project context and requirements, answered clarification questions, and made decisions about expected behavior. The generated artifacts were intended to be checked against the actual project requirements before implementation.

### Session 2: Landing Page implementation and review

- **Tool:** OpenCode 1.19.5
- **Model:** `deepseek-v4.1-flash-free`
- **Provider / platform:** OpenCode CLI in the terminal
- **Access time:** November 13, 2026, 09:55-21:02 (UTC+7)
- **Purpose:** Analyze, implement, refine, and review the myHCMUS public Landing Page.

**Prompts used**

1. `Perform a consistency analysis of the myHCMUS Landing Page feature.`
2. `Implement the myHCMUS Landing Page according to the finalized specification, implementation plan, and task breakdown.`
3. `Before I leave, please: finish the current operation safely, review the changes, save progress to the project files, identify unfinished tasks and update \`PROGRESS.md\`.`
4. `Please resume the previous task. Read \`PROGRESS.md\`, inspect the current project state, verify completed work, and continue implementing the next unfinished task.`
5. `From landing page, user can navigate to login only, cannot go to the dashboard. Please change the button from SiteHeader to login only.`
6. `Add 2 more placeholder HCMUS services to cover 6 services. All cards are inaccessible and display-only, with a gradient-transparent blur overlay implying 'Login for more'.`
7. `Review the current landing page implementation against \`docs/spec/landing-page-spec.md\`. Do not modify files.`

**AI-generated or AI-assisted content**

The AI generated or modified application source code, UI components, services, hooks, mappers, tests, `PROGRESS.md`, task documentation, and related project files.

**Student contribution and validation**

The student supplied requirements and implementation decisions, requested specific behavior changes, asked the AI to preserve and resume progress, and requested a read-only review. The session history records TypeScript, lint, build, and test checks at different checkpoints. The final review identified remaining differences that required the student's inspection, including authenticated header behavior and service-card interactions.

## 2. Claude Code

### Session 1: Documentation and API contract alignment

- **Tool:** Claude Code CLI
- **Model / version:** The pasted terminal excerpt shows Claude Code v2.1.356 with Sonnet 5.5.
- **Platform:** Windows terminal, in the myHCMUS repository.
- **Access time:** The excerpt contains evening timestamps (approximately 8:22 PM-10:34 PM), but does not establish a reliable calendar date for the entire session.
- **Purpose:** Compare project documentation with the implemented source code, identify inconsistencies, and update the documentation files owned by the student.

**Prompts used**

1. `Review the documentation in \`docs/\` against the implementation in \`src/\`. Write your findings and suggested changes into one new report file. Do not edit any existing documentation files.`
2. `What is the minimum password length required on the server side and the client side?`
3. `The requirement says the minimum password length is 8, but the OpenAPI contract says 6. Write a brief issue description that I can send to the team.`
4. `Which files did I create that need to be changed based on the mismatches you found? Do not include files that I did not create.`
5. `Aight, update those 6 files.`
6. `Commit all the changes in one commit and push them to the \`chore/thinh-verify-docs\` branch. Also write a brief description.`

**AI-generated or AI-assisted content**

The AI created a documentation review report and updated the student's documentation, including the OpenAPI contract and change log, user-flow documentation, and role-specific page documentation. It also renamed the Organizer page document to the Manager page document. It validated YAML parsing and generated OpenAPI TypeScript types. It then created a commit and pushed the documentation changes.

**Student contribution and validation**

The student defined the scope, asked the AI to distinguish personally authored files from teammates' files, and approved the documentation update and Git operations. The password requirement discrepancy was left as a team decision rather than silently resolved. The AI reported that client tests were not run as part of the documentation-only task.

### Session 2: Contribution evidence and pull request mapping

- **Tool:** Claude Code CLI
- **Model / version:** Claude Code v2.1.356 with Sonnet 5.5, as shown in the supplied terminal excerpt.
- **Platform:** Windows terminal, in the myHCMUS repository.
- **Access time:** The excerpt shows an evening session; the exact date and complete start/end time are not available in the retained excerpt.
- **Purpose:** Add relevant pull request links to the evidence column of the student's contribution spreadsheet.

**Prompt used**

1. `I've updated my contribution spreadsheet. Please add the relevant pull request links to the evidence column in \`thinh-contribution.xls\`. Preserve the existing content and formatting as much as possible.`

**AI-generated or AI-assisted content**

The AI inspected the contribution rows, matched contribution descriptions to relevant pull requests using repository history, and updated the evidence column for 11 contribution entries. It preserved existing text and adjusted column width and text wrapping. The mapping was inferred from merge history; the terminal excerpt notes that PR titles were not independently retrieved through the GitHub CLI.

**Student contribution and validation**

The student updated the contribution spreadsheet and instructed the AI to add supporting PR evidence. The student should verify every PR link against the actual contribution and confirm that the spreadsheet opens correctly.

### Session 3: Test-case review and quality assessment

- **Tool:** Claude Code CLI
- **Model / version:** The supplied terminal history includes Claude Code v2.1.356 with Sonnet 5.5.
- **Platform:** Windows terminal, in the myHCMUS repository.
- **Access time:** The excerpt contains evening timestamps (approximately 7:34 PM-8:46 PM); the exact calendar date for the full test-review session is not established by the available excerpt.
- **Purpose:** Review automated test cases created by the student, compare them with Spec Kit artifacts, assess test quality and coverage, and document findings.

**Prompts used**

1. `Review and refine all the test cases I created based on my Spec Kit artifacts on the \`chore/thinh-test-review\` branch. Focus on automated tests, review their quality, and write the findings in a report. Do not modify the tests yet.`
2. `Fix all failing tests, rerun the test suites, and document what was changed and the final results.`
3. `Review all previously generated test cases and understand what each test case validates. Refine the generated test cases where necessary: fix incorrect expected results, add missing edge cases, improve test descriptions, and add test cases for features that are not covered yet.`
4. `Move the test review report to \`docs/tests/thinh\`.`

**AI-generated or AI-assisted content**

The AI inspected the test files and Spec Kit artifacts, generated a test review report, and later modified test code and test setup while attempting to resolve failures. The report was moved to `docs/tests/thinh/test-review.md`.

The initial review covered approximately 1,290 test cases across 192 test files. The AI reported baseline results of 1,477 server tests (1,367 passed, 6 failed, 104 skipped) and 1,592 client tests (1,567 passed, 25 failed). It identified failures in both student-created and teammate-created tests, along with flaky tests, duplicate test names, loose assertions, and manual verification tasks.

During the subsequent fix attempt, the AI modified server and client tests and test setup. The available transcript indicates that some client failures were investigated as timing-related or pre-existing. The final additional review and coverage-expansion pass was not confirmed as completed because the Claude Code session stopped after a subscription/payment restriction appeared.

**Student contribution and validation**

The student selected the branch and scope, asked for an initial review before code changes, then explicitly authorized test fixes and a further quality-improvement pass. The student requested that the AI explain what each test validates, correct expected results, add edge cases, improve descriptions, and cover missing features. The final client-wide test results and completion of the additional coverage pass must not be claimed as verified based on the available transcript.

### Session 4: Admin reference data implementation and verification

- **Tool:** Claude Code CLI
- **Model / version:** The available terminal excerpt shows Claude Code v2.1.356 with Sonnet 5.5.
- **Platform:** Windows terminal, in the myHCMUS repository.
- **Access time:** The retained excerpt contains several sessions labelled Monday, including late-night work, but does not provide a complete reliable calendar date for all prompts.
- **Purpose:** Continue implementation and verification of the admin reference data feature, including programs, calendars, locations, and organizations.

**Prompts visible in the retained excerpt**

1. `Continue till end.`
2. `Is everything finished?`
3. `Server failed.`

**AI-generated or AI-assisted content**

The AI worked on the admin reference data feature, including API contract changes, database migrations, release and rollback scripts, database tests, server implementation, client data foundations, mocks, and admin UI components. The available excerpt reports a pushed commit on `fix/admin-reference-data`, successful type checking, linting, build, a PostgreSQL integration test, database test results, and a real-mode smoke test. It also records remaining pre-existing test failures and items that were not exercised.

**Student contribution and validation**

The student instructed the AI to continue the work, asked whether it was complete, and reported that the server had failed. The terminal output distinguishes local verification from hosted rollout: the Supabase migrations had not been applied to the hosted database. The reported test and smoke-test results should be understood with the limitations stated in the terminal output.


## 3. Summary of AI-generated content and independent work

### AI-generated or AI-assisted content

Across the recorded sessions, AI assistance was used for:

- Drafting and refining the frontend Constitution, feature specification, implementation plan, task breakdown, and related Spec Kit artifacts.
- Implementing and refining the public Landing Page, including components, services, hooks, mappers, and tests.
- Reviewing documentation against the source code and updating API and client-flow documentation.
- Mapping contribution descriptions to pull requests and updating the contribution spreadsheet.
- Reviewing automated tests, identifying coverage and quality issues, modifying tests, and documenting test results.
- Assisting with admin reference data implementation, database migrations, API contracts, tests, and verification.

### Student's independent work and responsibility

The student supplied project requirements, chose the scope of each task, answered clarification questions, made implementation decisions, selected which files could be changed, and explicitly approved changes that modified source code or documentation. The student also reviewed AI outputs, requested corrections, and directed validation activities.

AI-generated code, tests, documentation, and spreadsheet updates must be reviewed by the student. Test results should be rerun against the final submitted repository state. The student remains responsible for understanding the implementation and being able to explain the submitted work.

## 4. Evidence and limitations

- OpenCode evidence: `ai-session-speckit-setup(1).json`, `ai-session-landingpage-implementation(1).json`, and the existing `ai-note.md`.
- Claude Code evidence: terminal excerpts and session summaries supplied in the conversation, including the documentation review, contribution spreadsheet update, test review, and admin reference data work.
- Some Claude Code excerpts do not contain a complete calendar date or exact start/end time. Those fields are explicitly marked as unavailable rather than inferred.
- The prompt list is a consolidated record of the prompts visible in the available histories. It is not represented as a complete verbatim export of every message in every AI session.
- Screenshots were not included in the available OpenCode note. The terminal excerpts and original session histories should be retained as supporting evidence.
