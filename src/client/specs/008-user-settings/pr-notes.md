# PR notes: Personal Settings (008)

## Branch

Work is on `feat/settings` (already a settings branch, so no new branch). At the start the only uncommitted files were this spec folder. The branch is 20 commits ahead of `origin/dev` and 1 behind it (`772478a add training score policy`, not merged here). **Merging this branch also merges the UI v2 redesign** (D-009).

## PROVISIONAL, confirm with user

- D-027: phases are committed although the full test run is not always clean; see Phase gates.
- D-028: the wordmark's gold "my" is excluded from the contrast criterion.
- D-023: the 25% extra rows of Compact density is measured on rows of text and badges; rows with buttons keep button sizes.

## Needs team agreement

- UI v2 merges with Settings (D-009).
- NFR-LOC-04 wording before date and time format choices can be built (D-013).
- No use case covers appearance preferences (D-005).

## Analysis rounds

| Round | Critical | High | Medium | Low | Result |
|-------|----------|------|--------|-----|--------|
| 1 | 0 | 2 (SC-006 "all screens" not checkable; SC-008 unclear for rows with buttons) | 2 (rich-text colors not in a task; SC-003 had no measurable point) | 1 (expired session has no task: existing behavior, unchanged) | fixed: spec.md, tasks.md, D-023, D-024 |
| 2 | 0 | 0 | 0 | 1 (the same expired-session note) | pass |

## Baseline gates (before any code change, commit 14b15fe)

| Gate | Result |
|------|--------|
| eslint | pass |
| tsc --noEmit | pass |
| build | pass |
| tests (`vitest run --maxWorkers=6`, D-022) | 1009 of 1010; `UniversityLinks` "an administrator sees the links first..." failed with the table still loading, and passed 6 of 6 when its file ran alone |

The planning commits (specify and clarify, plan, tasks, analyze) change documents only, so they rest on this run; no separate run was made for each.

## Phase gates

| Phase | eslint | tsc | build | tests | Notes |
|-------|--------|-----|-------|-------|-------|
| A (theme) | pass | pass | pass | 1051 of 1052 | `RichTextEditor` "lists toggle from the Lists menu..." did not find the opened menu. Its file imports nothing this feature changed; alone it passed 5 of 5 as a single test, and the whole file passed 2 of 3 runs. A first run of this phase also failed on a type error and on the raw-HTML guard; both were fixed (D-025) |
| B (text size, motion, density) | pass | pass | pass | 1062 of 1062 | 43 component files touched only to write pixel font sizes as rem (D-021) |
| C (date and time, security, restore, planned) | pass | pass | pass | 1068 of 1069 | the `RichTextEditor` list-menu test again (D-027). Its file then failed once alone (28 of 29) and passed 6 of 6 further runs alone |
| D (browser check fixes) | pass | pass | pass | 1069 of 1069 | server tests not run: no server file changed |

### About the intermittent `RichTextEditor` test

"lists toggle from the Lists menu, and the + menu adds a rule and a line break" fails now and then because the menu is not found after "Insert more". At the phase A run every file it imports was identical to the starting commit (`14b15fe`), so the intermittence is older than this feature. Since phase B three of those files differ from `14b15fe` only in font size units. The likely cause, not proven, is the editor's delayed `focus("end")` taking focus just after the menu opens. Worth a separate fix by its owner.

## Browser checks (headless Edge, production mock build)

| Check | Result |
|-------|--------|
| Stored theme already set when `<body>` is created (SC-003) | 20 of 20 loads for dark on a light system and 20 of 20 for light on a dark system; also signed-out `/` and `/login`. This reads the page state, not the screen: see T023 |
| System theme change while open (FR-005) | followed without reload |
| axe serious and critical, contrast included, 74 page loads in both themes (SC-006) | dark: none. Light: only the wordmark (D-028). Account menu in dark and the restore dialog with Settings: none |
| Large text at 360 px and 1920 px, 30 pages each (SC-007) | no sideways scrolling; this does not detect clipped content inside a card (T022) |
| Compact rows (SC-008) | user list 56.9 to 40.9 px (39% more rows); report tables 36.8 to 28.8 (28%); criteria tables 36.5 to 28.5 (28%). Rows with buttons 77 to 61, buttons stay 44 px. Audit logs and organization managers had no rows in the mock data, so were not measured |
| Reduced motion | "Reduce motion always" and the system setting both cut animations to 0.01 ms; "Follow system" leaves them |
| Keyboard order on Settings | section links, each choice group, change password, restore; all with a visible outline |
| Change password shortcut | opens `/profile#change-password` with that section focused and in view |
| Console errors | none in the final runs; one service worker update error on `/login` appeared once in the first scan |

Blossom and Mint (D-031): 74 page loads. Reported: the exempt wordmark, and the white label of the current side-navigation item, where the scanner cannot see the gradient highlight behind the text (checked on screenshots: white on the deep theme color).

Not scanned: dialogs and tabs inside detail pages, import wizard steps after file selection, editor pop-ups, and the registration detail (no link in the mock list).

## Manual checks left for you

T022 (look at both themes), T023 (flash on reload), T024 (reduced motion and screen reader), T025 (Firefox), T026 (real mode with Docker). Steps are in tasks.md.

## New dependencies and environment variables

None. No server, database, migration or contract change.

## Files touched in other groups or shared code

| Area | Files | Change |
|------|-------|--------|
| Side navigation and dashboard | `libs/navigation.ts`, `features/dashboard/components/RoleDashboard.tsx` | "Settings" last in each role's list; left out of shortcuts (D-030) |
| Account menu | `components/layout/AccountMenu.tsx`, `components/icons/NavIcons.tsx` | "Settings" item and icon |
| Root layout | `app/layout.tsx` | before-paint script, preference sync, default page title, `suppressHydrationWarning` |
| Route guards | `libs/route-access.ts` (`proxy.ts` itself unchanged) | `/settings` protected for every role; password section anchor |
| Theme tokens | `app/globals.css` | dark tokens, separate blue and red text tokens, text size, density, reduced motion |
| Date formatting helpers | none | unchanged (SC-009) |
| Profile | `features/profile/components/ProfilePage.tsx` | anchor and focus for the password section |
| Auth | `features/auth/components/AuthLayout.tsx` | logo plate stays light |
| Activity discovery | `features/activity-discovery/ActivityDiscoveryView.tsx` | literal white replaced by the surface token |
| Shared components | `components/ui/RadioGroup.tsx` | optional `requirementNote` |
| Motion helpers | `hooks/useReducedMotion.ts`, `libs/scroll.ts` | honor the Settings choice |
| Pixel text sizes | 43 `.tsx` files across layout, ui, activities, admin, assistant, auth, dashboard, landing, manager, profile and services | `text-[15px]` written as `text-[0.9375rem]` and the like; identical at Default |

`public/settings-boot.js` and `features/settings/` are new.

## UI refinement batch (D-032 to D-036)

- **Team members**: taken from `docs/management/team-contract.md` (names and primary roles). No placeholders. Student numbers and phones are left out. Please confirm that "Group 1" is correct (the contract gives a team name, not a number) and that everyone agrees to be named on a public page.
- **No Contact section** on About: no team contact or repository link exists in the repo documents. Add one if you want it.
- **New asset**: `public/images/hcmus-logo.svg` (150 KB, supplied by you, unmodified).
- **Other groups touched**: University Service Hub cards (`ServiceCard`, `ServiceGrid`, `ServiceGridSkeleton`, new `card-styles.ts`), landing (`ServicesSection` grid class, footer config), auth layout, signed-in shell, public activity page, `types/site.ts` footer link type.
- **Test changes, intentional**: the Settings tests for the old motion radio buttons now test the switch; `ServiceHub.test.tsx` gained a shared-style test.
- **Browser checks** (headless Edge, mock build; light, dark, Blossom): `/about`, sign-in, services at 375/768/1280, signed-in footer, settings, admin link list: no page-level sideways scrolling; cards in a row have equal height, 16 px padding and gap, actions aligned; the credit line is hidden in print; no new axe findings beyond the two known ones (wordmark, current navigation label).
- **Check by eye**: the school logo is small (36 px tall) and its ring text is hard to read at that size; the About page; Mint theme on the new footer.

