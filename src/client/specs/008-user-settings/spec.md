# Feature Specification: Personal Settings

**Feature Branch**: `feat/settings`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Add a personal Settings page to myHCMUS, shared by every signed-in role (student, manager, administrator), where each user tunes how the app looks and behaves for them on this device." (appearance, date and time, security shortcuts, restore defaults, and a set of "Coming soon" items)

**Use cases**: UC-03 (Manage own profile) is the closest existing use case for the personal Settings page and its security section. UC-08 (Change interface language) appears only as a "Coming soon" item. No use case describes appearance or date and time preferences (see Documentation gaps).

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|------|--------|--------------|---------------|----------------------|--------|
| 2026-12-04 | First draft of the personal Settings specification. | D-001 to D-008 | spec.md (all), decisions.md, docs-changes.md, checklists/requirements.md | No plan or tasks yet | e59bd74 |
| 2026-12-04 | Clarification session: recorded the answers listed under Clarifications. | D-009 to D-013 | spec.md (Clarifications, User Stories 2 to 5, Edge Cases, FR-008, FR-009, FR-012, FR-019, FR-021, Key Entities, SC-008, SC-009, Assumptions, Documentation gaps), decisions.md, docs-changes.md | No plan or tasks yet | e59bd74 |
| 2026-12-04 | Autonomous clarification: six smaller questions decided without the user. | D-014 to D-019 | spec.md (Clarifications), decisions.md | Planned in plan.md | e59bd74 |
| 2026-12-04 | Analysis round 1: made SC-003, SC-006 and SC-008 testable. | D-023, D-024 | spec.md (SC-003, SC-006, SC-008), tasks.md, plan.md, decisions.md, pr-notes.md | T007, T015, T020 reworded | e59bd74 |
| 2026-12-04 | Phase D: SC-006 names the wordmark exemption. | D-028 | spec.md (SC-006) | T020 | fb8aea4 |
| 2026-12-04 | Requested by the user: Settings is also the last item of the side navigation; its icon is a gear. | D-030 | spec.md (FR-001) | T027 | 6d1c209 |
| 2026-12-04 | Requested by the user: two pastel themes, Blossom and Mint. | D-031 | spec.md (FR-005, FR-023) | T028 | 6d1c209 |
| 2026-12-04 | UI refinement batch: motion becomes one switch. Branding, About page and card spacing are recorded in decisions only. | D-032 to D-036 | spec.md (FR-007, FR-012, US2) | T029 to T032 | pending |

## Clarifications

### Session 2026-12-04

- Q: Should Settings be built on the redesigned interface (UI v2) on `feat/settings` or on the old interface? → A: Build on UI v2. The team approves the redesign first, or accepts that merging Settings also merges it.
- Q: When a user picks a different date or time format, which dates should change? → A: Every date and time shown on screen, for all roles. Server exports, reports and templates, and the browser's own date pickers, stay as they are. (This applies once the formats are built; see the last question.)
- Q: Which screens should become tighter when a user chooses Compact density? → A: Data tables only, wherever they appear (activities, registrations, accounts, audit logs, reports). Cards, forms and menus stay the same.
- Q: Where should the "Change password" shortcut in Settings take the user? → A: To the "Change password" section on My profile. Access rules stay as they are.
- Q: The project requirements fix dates as dd/MM/yyyy with a 24-hour clock; should the date and time format choices be built now? → A: No. Show date format and time format as "Coming soon" until the team agrees to change the requirement.

### Session 2026-12-04 (autonomous run; decided without the user)

- Q: How much smaller or larger are Small and Large text? → A: **Decided**: about 94% and 113% of Default.
- Q: How is a change confirmed? → A: **Decided**: a short status line on the Settings page, announced politely, that takes no focus.
- Q: Which session information is shown? → A: **Decided**: the signed-in name, email and role; nothing else.
- Q: What happens to progress and loading indicators when motion is reduced? → A: **Decided**: they stay visible without moving.
- Q: Can settings be changed without signing in? → A: **Decided**: no; stored settings still apply on public pages.
- Q: What does "Restore defaults" remove? → A: **Decided**: only the personal settings record; sign-in and other stored data are untouched.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Reach Settings and read comfortably in light or dark (Priority: P1)

A signed-in student, manager or administrator opens the account menu, chooses "Settings", and picks a theme (Light, Dark or System). The whole app changes at once, and the choice is still there the next time any page is opened on this browser, including the landing and sign-in pages.

**Why this priority**: It creates the Settings page and its entry point, and delivers the most requested comfort option. Every later story adds to this page.

**Independent Test**: Sign in with each role, open Settings from the account menu, choose Dark, reload several pages, sign out, and confirm the landing and sign-in pages open dark without first flashing light.

**Acceptance Scenarios**:

1. **Given** a signed-in user of any role, **When** they open the account menu, **Then** "Settings" appears between "My profile" and "Log out" and opens the Settings page.
2. **Given** no session, **When** the Settings address is opened, **Then** the user is sent to sign in and returns to Settings afterwards, as for My profile.
3. **Given** a password change is pending, **When** the Settings address is opened, **Then** the user is sent to the change-password page.
4. **Given** the Settings page, **When** the user selects Dark, **Then** the app turns dark immediately, with no Save button, and a brief confirmation that does not interrupt.
5. **Given** the theme is System, **When** the operating system switches between light and dark, **Then** the open app follows without a reload.
6. **Given** the theme is Dark on this browser, **When** any page, including landing or sign-in, is loaded, **Then** the first thing painted is already dark.
7. **Given** a theme was chosen, **When** the user signs out and signs in again on the same browser, **Then** the choice is unchanged.

---

### User Story 2 - Adjust text size, motion and density (Priority: P2)

A user makes text smaller or larger, turns animations down, or switches data tables to a compact layout to see more rows.

**Why this priority**: These directly address long working sessions and discomfort with animation, and each is useful on its own once the page exists.

**Independent Test**: Change each of the three options in turn and observe the effect on a dashboard, a manager table and an administrator table, then reload.

**Acceptance Scenarios**:

1. **Given** the Settings page, **When** the user selects Large or Small text, **Then** text across the whole app changes size immediately and stays changed after a reload.
2. **Given** Large text on a 360 px wide screen, **When** any page is used, **Then** no content or action is lost and the page does not scroll sideways.
3. **Given** the "Reduce motion" switch is on, **When** the user moves around the app, **Then** non-essential animation is disabled even if the operating system allows motion.
4. **Given** the "Reduce motion" switch is off and the operating system asks for reduced motion, **When** the app is used, **Then** non-essential animation is disabled.
5. **Given** density is Compact, **When** a data table is shown, **Then** its rows take less vertical space, nothing is hidden, and controls stay easy to select; cards, forms and menus look as before.

---

### User Story 3 - Know the date and time conventions and set the week start (Priority: P3)

A user sees which date and time formats the app uses, learns that choosing other formats is planned, and sets which day starts the week.

**Why this priority**: It answers a likely question without changing how any date is shown, and records one preference for later.

**Independent Test**: Open the Date and time section, confirm the two format choices cannot be operated, choose Sunday as the first day of week, and reload.

**Acceptance Scenarios**:

1. **Given** the Date and time section, **When** it is displayed, **Then** date format and time format are marked "Coming soon", cannot be operated, and state the formats in use (dd/MM/yyyy and 24-hour).
2. **Given** any Settings choice, **When** any screen shows a date or time, **Then** it is written as dd/MM/yyyy with a 24-hour clock in Vietnam time (UTC+7).
3. **Given** the Settings page, **When** the user chooses Monday or Sunday as the first day of week, **Then** the choice is kept for future calendar views, and the page says so.

---

### User Story 4 - Check security information and restore defaults (Priority: P4)

A user checks which account and role they are signed in as, goes to change their password, or resets every setting to its default.

**Why this priority**: These are convenience actions over things that already exist.

**Independent Test**: Follow the password shortcut, then change several settings, restore defaults, cancel once and confirm once.

**Acceptance Scenarios**:

1. **Given** the Security section, **When** the user reads it, **Then** it shows the signed-in account and role, and none of it can be edited.
2. **Given** the Security section, **When** the user chooses the change-password shortcut, **Then** they arrive on My profile at its "Change password" section.
3. **Given** settings differ from the defaults, **When** the user chooses "Restore defaults", **Then** a confirmation is asked before anything changes.
4. **Given** the confirmation, **When** the user cancels, **Then** nothing changes; **When** they confirm, **Then** every setting returns to its default immediately.

---

### User Story 5 - Know what is coming later (Priority: P5)

A user sees which preferences are planned but not yet available.

**Why this priority**: It sets expectations and adds no function.

**Independent Test**: Tab through the page and read it with a screen reader; the planned items are listed, cannot be operated, and are announced as unavailable.

**Acceptance Scenarios**:

1. **Given** the Settings page, **When** it is displayed, **Then** Date format, Time format, Language (Vietnamese / English), Notifications, Activity preferences, AI Assistant history controls and Active sessions / sign out everywhere are each marked "Coming soon".
2. **Given** a "Coming soon" item, **When** the user clicks, taps or tabs, **Then** nothing happens and it takes no keyboard focus as an operable control.
3. **Given** a screen reader, **When** a "Coming soon" item is read, **Then** it is announced as unavailable.

### Edge Cases

- A stored value is corrupted, unknown, of the wrong kind, or the whole stored record is unreadable: each affected setting falls back to its default, valid ones are kept, and no error is shown.
- The browser refuses to store data (for example, blocked storage or a full quota): choices still apply for the current visit, and the page says they will not be remembered.
- Two tabs are open: a change in one is reflected in the other without a reload.
- The theme is Light or Dark and the operating system theme changes: the app does not change.
- Several people use one browser: they share the same settings, because settings belong to the browser, not the account.
- A session expires while the Settings page is open: the user is treated as on any other signed-in page; the stored settings are unaffected.
- Dark theme with content that carries its own colors (activity descriptions with colored text, status badges, charts and bars, logos and photographs): text and indicators remain readable.

## Requirements *(mandatory)*

### Functional Requirements

**Access and layout**

- **FR-001**: The account menu MUST offer "Settings" between "My profile" and "Log out" for every signed-in role, and the side navigation of every role MUST end with "Settings" (it is not repeated among the dashboard shortcuts).
- **FR-002**: The Settings page MUST follow the same access rules as My profile: no session leads to sign-in (returning to Settings afterwards), and a pending password change leads to the change-password page.
- **FR-003**: Every role MUST see the same Settings content; only the account and role information differs.
- **FR-004**: The page MUST be organized into sections (Appearance, Date and time, Security, Restore defaults, and the planned items), with section navigation at the side on wide screens and stacked sections on narrow screens, usable from 360 px to 1920 px.

**Settings and behavior**

- **FR-005**: Users MUST be able to set Theme to Light, Dark, Blossom (pastel pink), Mint (pastel green) or System; System MUST follow the operating system, including changes while the app is open.
- **FR-006**: Users MUST be able to set Text size to Small, Default or Large, applied to the whole app.
- **FR-007**: Users MUST have one "Reduce motion" switch, off by default (off follows the device setting, on always reduces); when motion is reduced, non-essential animation MUST be disabled while progress and state changes remain perceivable.
- **FR-008**: Users MUST be able to set Density to Comfortable or Compact, changing the row spacing of every data table (activities, registrations, accounts, audit logs, reports and any other) without hiding content or removing actions. Cards, forms, menus and navigation MUST NOT change.
- **FR-009**: Date format and Time format MUST be shown as "Coming soon" under the rules of FR-021, stating the formats in use (dd/MM/yyyy, 24-hour). This feature MUST NOT change how any date or time is displayed; they stay in Vietnam time (UTC+7).
- **FR-010**: Users MUST be able to set the first day of week to Monday or Sunday; the value is kept for future calendar views.
- **FR-011**: Every change MUST take effect immediately without a Save action; any confirmation MUST be brief, MUST NOT move focus or block use, and MUST be announced to assistive technology.
- **FR-012**: The defaults MUST be: Theme System, Text size Default, Reduce motion off, Density Comfortable, Week starts Monday.

**Storage**

- **FR-013**: Settings MUST be kept on the current browser only, MUST persist across reloads, sign-out and sign-in, and MUST NOT be sent to the server.
- **FR-014**: The chosen theme MUST be applied before the first paint of every page, public and signed-in, so that no other theme is visible first.
- **FR-015**: Missing, corrupted or unknown stored values MUST fall back to their defaults without any error.
- **FR-016**: If settings cannot be stored, the app MUST keep working, apply choices for the current visit, and tell the user they will not be remembered.
- **FR-017**: A change made in one open tab MUST be applied in other open tabs of the same browser.

**Security section and reset**

- **FR-018**: The Security section MUST show, read-only, the signed-in account and role as already known to the app; it MUST NOT show information the app does not already have.
- **FR-019**: The Security section MUST offer a shortcut that opens My profile at its "Change password" section; access rules, including those of the standalone page for a forced password change, MUST stay unchanged.
- **FR-020**: Users MUST be able to restore all settings to their defaults in one action that requires confirmation and can be cancelled with no effect.

**Planned items**

- **FR-021**: Date format, Time format, Language, Notifications (per-role types; in-app and email channels), Activity preferences (interested categories and faculties; calendar export), AI Assistant history controls, and Active sessions / sign out everywhere MUST be shown as "Coming soon", MUST NOT be operable, and MUST be announced as unavailable by screen readers.

**Accessibility**

- **FR-022**: Every control MUST be usable by keyboard, have a visible focus indicator, a text label, and belong to a named group.
- **FR-023**: Every theme MUST meet WCAG AA contrast on every screen of the app, at all text sizes and densities.

### Screen states

- **Loading**: the page shows a placeholder until the stored settings and the signed-in account are known; a control never shows a value that is not the stored one.
- **Empty**: with nothing stored, the page shows the defaults.
- **Error**: unreadable stored values fall back silently (FR-015); storage that cannot be written is explained on the page (FR-016).

### Key Entities

- **Personal settings**: one record per browser holding theme, text size, motion, density and first day of week. It belongs to the browser, not to an account.
- **Session information**: the signed-in account and its single role, already known to the app; read-only here.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A signed-in user of any role can open Settings and change the theme in under 15 seconds, using at most three selections from any signed-in page.
- **SC-002**: Every change is visible within 1 second, with no reload.
- **SC-003**: Across 20 consecutive loads of public and signed-in pages with a stored theme that differs from the operating system's, no load shows the other theme first; in particular the stored theme is already in place when the page body begins to be built.
- **SC-004**: 100% of settings keep their value after reload and after sign-out and sign-in on the same browser.
- **SC-005**: With any stored value replaced by invalid data, every page still opens with no visible error.
- **SC-006**: The public pages, every page reachable from each role's side navigation, My profile and Settings have no automated accessibility violation of serious or critical impact, including WCAG AA contrast, in every theme (the myHCMUS wordmark, a logotype that WCAG 1.4.3 exempts, is not counted); the Settings page can be completed with the keyboard alone.
- **SC-007**: With Large text, no page between 360 px and 1920 px loses content or actions.
- **SC-008**: With Compact density, a data table whose rows are one line of text or badges shows at least 25% more rows in the same height than with Comfortable. Rows that hold buttons shrink only as far as those buttons, which keep their size.
- **SC-009**: Whatever is chosen on Settings, 100% of dates and times keep the format they had before this feature.

## Assumptions

- The feature is built on the refreshed interface already on `feat/settings` (the "UI v2" work), and both themes are defined for that interface. Before Settings merges, the team either approves the redesign or accepts that it merges together with Settings.
- Settings are personal comfort preferences and hold nothing sensitive, so keeping them after sign-out on a shared computer is acceptable.
- Choosing a date or time format is deferred until NFR-LOC-04 is changed. When it is built, it applies to every date and time on screen, not to server files or browser date pickers.
- "First day of week" has no visible effect until a calendar view exists.
- "Information already known to the app" means the account name, email and role. Session lists, devices and sign-in history are not available and are not shown.
- The default theme "System" means a user whose operating system is dark sees a dark app without choosing anything.
- No new server data is needed. **API gaps**: none; nothing in this feature reads or writes through the API.
- Out of scope: server-side persistence and account sync, translation, notification delivery, session management, and administrator system configuration.

## Documentation gaps

Recorded in `docs-changes.md`; `docs/requirements/` is read-only for this feature.

- No use case covers personal appearance or date and time preferences. Proposed: extend UC-03, or add a use case.
- NFR-LOC-04 requires dd/MM/yyyy and 24-hour time. Letting a user choose another format needs the requirement to read "by default"; until the team agrees, the two format choices stay "Coming soon".
