# Decisions: Personal Settings (008)

All decisions below belong to the change-log row of 2026-12-04, "First draft of the personal Settings specification".

| ID | Decision | Reason | Status |
|----|----------|--------|--------|
| D-001 | The spec lives in `src/client/specs/008-user-settings`; the root `.specify/feature.json` points to it. | Frontend-only feature (CLAUDE.md, Specs). | Decided |
| D-002 | The change-password shortcut goes to the form on My profile. | The standalone change-password page is only open while a change is pending. | Superseded by D-012 |
| D-003 | Date and time formats apply to everything shown on screen, not to server files or browser date inputs. Time zone stays UTC+7. | The user need is reading dates; NFR-LOC-04 fixes the time zone. | Superseded by D-010 |
| D-004 | Users may choose formats other than those in NFR-LOC-04; the defaults comply with it. | Requested by the feature; needs a requirement wording change. | Superseded by D-013 |
| D-005 | Traceability uses UC-03 (nearest) and UC-08 (planned language item). | No use case covers appearance preferences. | Needs team agreement |
| D-006 | Settings belong to the browser, are shared by accounts that use it, and survive sign-out. | Stated in the request (per device, persists across sign-out). | Decided |
| D-007 | A change in one tab applies in other open tabs. | "Changes apply immediately" should hold for every open view. | Assumed |
| D-008 | If storage cannot be written, choices apply for the visit and the page says so. | The app must not fail or silently lose a choice. | Assumed |
| D-009 | Settings is built on UI v2; the team approves the redesign first or accepts that it merges with Settings. | Both themes need one base, and UI v2 covers every screen on the branch. Change-log row: 2026-12-04, "Clarification session". | Decided |
| D-010 | Date and time formats apply to every date and time on screen, for all roles, not to server files or the browser's date pickers. Time zone stays UTC+7. | Confirms D-003; a choice that changes only some screens would look like a fault. Change-log row: 2026-12-04, "Clarification session". | Decided |
| D-011 | Compact density changes data tables only, wherever they appear; cards, forms, menus and navigation stay the same. | Tables are where more rows help. Most use the shared table; the criteria table and the report tables are written separately and are included. Change-log row: 2026-12-04, "Clarification session". | Decided |
| D-012 | The change-password shortcut opens My profile at its "Change password" section; no access rule changes. | Confirms D-002. Change-log row: 2026-12-04, "Clarification session". | Decided |
| D-013 | Date format and time format are shown as "Coming soon" until the team agrees to change NFR-LOC-04. When built, their scope follows D-010. First day of week stays selectable. | NFR-LOC-04 allows only dd/MM/yyyy and 24-hour today. Supersedes D-004. Change-log row: 2026-12-04, "Clarification session". | Decided |
| D-014 | Small text is 93.75% and Large 112.5% of Default. | Readable steps that keep layouts intact. Rejected: bigger steps (overflow risk at 360 px). Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-015 | A change is confirmed by a polite status line on the page. | Non-intrusive. Rejected: toast component (none exists; would be a new variant). Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-016 | Session information is name, email and role. | Already known to the app. Rejected: expiry time or devices (not part of the request, or unknown). Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-017 | With reduced motion, indicators stay visible but still. | Progress must remain perceivable. Rejected: hiding them. Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-018 | Signed-out pages apply stored settings but offer no control. | Smallest scope. Rejected: a theme toggle on public pages. Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-019 | Restore defaults removes only the settings record. | Least surprising. Rejected: clearing all storage (would sign the user out). Change-log row: 2026-12-04, "Autonomous clarification". | Decided |
| D-020 | Dark theme uses token overrides, with separate text tokens for blue and red. | White text sits on those fills. Rejected: per-component dark classes; dark `on-primary`. Change-log row: 2026-12-04, "First plan". | Decided |
| D-021 | Pixel font sizes are rewritten as the same value in rem. | So Text size reaches them with no change at Default. Rejected: CSS zoom (breakpoints do not follow). Change-log row: 2026-12-04, "First plan". | Decided |
| D-022 | The client test gate runs `npx vitest run --maxWorkers=6`. | With default parallelism, 3 manager activity form tests time out on this machine while passing alone and with 6 workers. Rejected: raising timeouts in teammates' tests. Change-log row: 2026-12-04, "First plan". | Decided |
| D-023 | **PROVISIONAL, confirm with user.** SC-008's 25% applies to rows of text and badges; rows holding buttons keep button sizes. | Smaller buttons would hurt FR-008 ("without removing actions", easy to select). Rejected: shrinking buttons in compact. Change-log row: 2026-12-04, "Analysis round 1". | Provisional |
| D-024 | SC-006 "all screens" means public pages, each role's side-navigation pages, My profile and Settings; the bar is no serious or critical automated violation. | A finite list can be checked. Rejected: every dialog and detail state (left to the manual review T022). Change-log row: 2026-12-04, "Analysis round 1". | Decided |
