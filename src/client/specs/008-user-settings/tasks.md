# Tasks: Personal Settings

**Input**: spec.md, plan.md, research.md, data-model.md, contracts/preferences.md, quickstart.md

Paths are relative to `src/client`. `[X]` done and verified, `[ ]` open, **BLOCKED** needs a person.

## Change Log

| Date | Change | Decision IDs | Tasks touched | Commit |
|------|--------|--------------|---------------|--------|
| 2026-12-04 | First task list. | D-014 to D-022 | all | 38fc0fb |
| 2026-12-04 | Analysis round 1. | D-023, D-024 | T007, T015, T020 | 38fc0fb |
| 2026-12-04 | Phase A done; script location changed. | D-025 to D-027 | T002 to T011 | c4e4db4 |
| 2026-12-04 | Phase B done. | D-020, D-021 | T012 to T015 | 50a307e |
| 2026-12-04 | Phase C done; the planned-items component is `PlannedItem.tsx` with `PlannedSection.tsx`. | D-016, D-019 | T016 to T019 | b222f68 |
| 2026-12-04 | Phase D: automated checks done; manual checks marked BLOCKED, T026 added. | D-028, D-029 | T020 to T026 | fb8aea4 |
| 2026-12-04 | Added T027. | D-030 | T027 | 6d1c209 |
| 2026-12-04 | Added T028. | D-031 | T028 | 6d1c209 |
| 2026-12-04 | Added T029 to T032. | D-032 to D-036 | T029 to T032 | pending |

## Phase 1: Setup (plan phase A)

- [X] T001 Record the baseline gate results (eslint, tsc --noEmit, build, test suite alone) before any code change, in `specs/008-user-settings/pr-notes.md`

## Phase 2: Foundational (plan phase A)

- [X] T002 [P] Write tests for parsing, defaults, storage failure, cross-tab updates and `<html>` attributes in `src/features/settings/store.test.ts` (FR-012, FR-013, FR-015 to FR-017)
- [X] T003 Create types, defaults and the field-by-field parser (theme light|dark|system, textSize small|default|large, motion system|reduce, density comfortable|compact, weekStart monday|sunday; unknown values become the default) in `src/features/settings/preferences.ts`
- [X] T004 Create the store over key `myhcmus.settings` with subscribe, update, reset, memory fallback, cross-tab and system-theme listeners, and attribute application in `src/features/settings/store.ts` and `src/features/settings/hooks/usePreferences.ts`

## Phase 3: User Story 1 - Settings page and theme (P1, plan phase A) 🎯 MVP

**Independent test**: open Settings from the account menu with each role, choose Dark, reload public and signed-in pages.

- [X] T005 [P] [US1] Test the before-paint script (stored values, system theme, corrupt data, storage that throws, same result as the store, size under 2 KB) and its place in `<head>` in `src/features/settings/boot-script.test.ts`, for the static file of D-025 (FR-014, FR-015)
- [X] T006 [US1] Create the before-paint script `public/settings-boot.js`, load it in `src/app/layout.tsx` with `suppressHydrationWarning` on `<html>`, and mount `src/features/settings/components/PreferencesSync.tsx` (FR-005, FR-014)
- [X] T007 [US1] Add dark color tokens (including the rich-text `--color-rich-*` tokens, status colors, skeletons and overlays) and the separate blue and red text tokens to `src/app/globals.css`; replace the one literal white in `src/features/activity-discovery/ActivityDiscoveryView.tsx` with the surface token (FR-023)
- [X] T008 [P] [US1] Test the menu order and the route rules for `/settings` in `src/components/layout/AccountMenu.test.tsx`, `src/libs/route-access.test.ts` and `src/proxy.test.ts` (FR-001, FR-002)
- [X] T009 [US1] Add the "Settings" menu item in `src/components/layout/AccountMenu.tsx`, an icon in `src/components/icons/NavIcons.tsx`, and `SETTINGS_PATH` to the shared protected paths in `src/libs/route-access.ts`
- [X] T010 [P] [US1] Test the page for all three roles: sections, theme choice applied at once, announced confirmation without focus change, storage warning, axe, in `src/features/settings/components/SettingsPage.test.tsx` (FR-003, FR-004, FR-011, FR-016, FR-022)
- [X] T011 [US1] Create the page with section navigation, loading placeholder, status line and Theme group in `src/features/settings/components/SettingsPage.tsx`, with `src/app/(protected)/settings/page.tsx` and `loading.tsx`; give `src/components/ui/RadioGroup.tsx` an option to omit the Required/Optional note

## Phase 4: User Story 2 - Text size, motion, density (P2, plan phase B)

**Independent test**: change each option and see it on a dashboard, a manager table and an administrator table, then reload.

- [X] T012 [P] [US2] Test the three groups, the `<html>` attributes, the style rules and `useReducedMotion` in `src/features/settings/components/SettingsPage.test.tsx`, `src/features/settings/styles.test.ts` and `src/hooks/useReducedMotion.test.ts` (FR-006 to FR-008)
- [X] T013 [US2] Add the Text size group, root font size rules in `src/app/globals.css`, and rewrite pixel font sizes as the same rem value across `src/**/*.tsx` (FR-006)
- [X] T014 [US2] Add the Motion group; apply the reduced-motion rules and variant to `data-motion="reduce"` in `src/app/globals.css`, `src/hooks/useReducedMotion.ts` and `src/libs/scroll.ts` (FR-007)
- [X] T015 [US2] Add the Density group and the compact table rule in `src/app/globals.css`: tighter vertical cell padding only, buttons keep their size, single-line rows at least 20% shorter (FR-008, SC-008)

## Phase 5: User Story 3 - Date and time (P3, plan phase C)

**Independent test**: both format choices cannot be operated; week start Sunday survives a reload.

- [X] T016 [US3] Test and build the Date and time section (two "Coming soon" formats stating dd/MM/yyyy and 24-hour; week start group with its note) in `src/features/settings/components/DateTimeSection.tsx` (FR-009, FR-010)

## Phase 6: User Story 4 - Security and restore (P4, plan phase C)

**Independent test**: follow the password shortcut; restore defaults, cancel once, confirm once.

- [X] T017 [US4] Test and build the read-only account, email and role and the shortcut to `/profile#change-password` in `src/features/settings/components/SecuritySection.tsx`; scroll to and focus that section in `src/features/profile/components/ProfilePage.tsx` (FR-018, FR-019)
- [X] T018 [US4] Test and build "Restore defaults" with the shared ConfirmDialog, removing only the settings record, in `src/features/settings/components/RestoreSection.tsx` (FR-020)

## Phase 7: User Story 5 - Planned items (P5, plan phase C)

**Independent test**: planned items are listed, take no focus and read as unavailable.

- [X] T019 [US5] Test and build the planned items with the shared ComingSoonBadge, announced as unavailable, in `src/features/settings/components/PlannedItem.tsx` (FR-021, FR-022)

## Phase 8: Verification and notes (plan phase D)

- [X] T020 Run headless-browser checks on a production mock build: stored theme present when the body starts, on 20 loads of public and signed-in pages (SC-003); axe serious and critical violations, including contrast, on `/`, `/login`, every side-navigation page of each role, `/profile` and `/settings` in both themes (SC-006, FR-023); Large text at 360 px and 1920 px (SC-007); compact row count (SC-008); reduced motion; keyboard order; fix what they find and record results in `specs/008-user-settings/pr-notes.md`
- [X] T021 Confirm dates render as before (SC-009: existing tests unchanged, no date helper edited), update `README.md` and finish `specs/008-user-settings/{pr-notes.md,docs-changes.md,quickstart.md}`
- [ ] T022 **BLOCKED** (needs a person): visual review of both themes on every screen. Steps: follow quickstart.md, choose Dark, and visit each side-navigation item as student, manager and administrator, then repeat in Light; look for unreadable text, light patches, and logos or photos that disappear
- [ ] T023 **BLOCKED** (needs a person): no flash on reload. Steps: choose Dark while the operating system is light; in DevTools set network to "Slow 4G" and disable cache; reload `/`, `/login`, `/settings` 20 times in total and watch for any light frame; repeat with Light on a dark system
- [ ] T024 **BLOCKED** (needs a person): reduced motion and screen reader. Steps: turn "Reduce motion" on, navigate between pages and open dialogs, menu and drawer; then turn on the system setting with the switch off; with NVDA or Narrator read the planned items and change one setting
- [ ] T025 **BLOCKED** (needs a person): Firefox. Steps: repeat quickstart.md steps 1 to 6 in current Firefox
- [ ] T026 **BLOCKED** (needs a person): end-to-end in real mode, not run in this session. Steps: from `src/`, `docker compose up --build`, run the client with `NEXT_PUBLIC_API_MODE=real`, sign in with a seeded account, open Settings, follow "Change password", sign out and in again; do not run `docker compose down -v` unless you mean to delete the data
- [X] T027 [US1] Add "Settings" as the last side-navigation item of each role with a gear icon, kept out of the dashboard shortcuts, in `src/libs/navigation.ts`, `src/components/icons/NavIcons.tsx` and `src/features/dashboard/components/RoleDashboard.tsx` (FR-001)
- [X] T028 [US1] Add the pastel themes Blossom and Mint to `src/features/settings/preferences.ts`, `public/settings-boot.js`, `src/features/settings/components/AppearanceSection.tsx` and `src/app/globals.css` (FR-005, FR-023)
- [X] T029 Add the group credit line, About Us link and school co-branding to the footers, from `src/config/branding.ts` (D-032, D-034)
- [X] T030 Add the public `/about` page from `src/features/about/` with its test (D-033)
- [X] T031 [US2] Replace the motion choice with the shared `src/components/ui/Switch.tsx` (D-035)
- [X] T032 Give every university link card one shared style in `src/features/services/components/card-styles.ts` (D-036)

## Dependencies and order

Setup, then Foundational, then US1. US2 to US5 each need only US1's page. Phase 8 comes last.

## Parallel opportunities

T002, T005, T008 and T010 are test files that can be written side by side. US2 to US5 touch separate section files, but share `globals.css` and `SettingsPage.tsx`, so one person does them in order.

## Implementation strategy

MVP is phases 1 to 3. Commits follow plan phases A, B, C and D.
