# Tasks: Vietnamese and English Interface

Paths are relative to `src/client`. `[X]` done and verified, `[ ]` open, **BLOCKED** needs a person. Each phase ends with `npm run lint`, `npm test`, `npm run build` and one local commit.

## Phase 1: Setup (blocks everything)

- [X] T001 Record the baseline gate results in `specs/009-i18n/implementation-notes.md`
- [X] T002 Add `next-intl` to `package.json`; add the plugin in `next.config.ts`
- [X] T003 Create `src/i18n/{config,messages,request,message,useMessage,types.d}.ts` and `src/messages/{en,vi}.json` (cookie `locale`, values `en`|`vi`, anything else is `en`; English fills Vietnamese gaps)
- [X] T004 Set `<html lang>`, the provider and `generateMetadata` in `src/app/layout.tsx` (FR-005, FR-011); the root title is the brand name, so it stays static
- [X] T005 Wrap every test render in an English provider whose `onError` throws, in `tests/setup.ts` and `tests/intl.tsx` (FR-012)
- [X] T006 [P] Tests for key parity, locale parsing, fallback and message references in `src/i18n/i18n.test.tsx` (SC-002)

## Phase 2: User Stories 1 and 2 - language controls (P1)

- [X] T007 [US1] Create `src/i18n/useChangeLocale.ts` (writes the cookie, sets `lang`, `router.refresh()`) (FR-004)
- [X] T008 [US1] Add `src/features/settings/components/LanguageSection.tsx` (RadioGroup), remove the "Language" planned item, translate the Settings page (FR-002)
- [X] T009 [US2] Add `src/components/layout/LanguageSwitcher.tsx` to `src/components/layout/SiteHeader.tsx` and `src/features/auth/components/AuthLayout.tsx` (FR-003)
- [X] T010 [P] [US1] Tests: switching in Settings updates text, `lang` and cookie and keeps input; switcher on the landing page; axe in Vietnamese, in `src/i18n/switching.test.tsx` (SC-006)

## Phase 3: User Story 3 - shell and shared components

- [X] T011 [US3] Translate `src/components/layout/**` (AppShell, AppHeader, SiteHeader, SiteFooter, SideNav, AccountMenu, PageHeader)
- [X] T036 [US3] Translate user text in `src/hooks/**`, `src/config/branding.ts`, `src/providers/**` and `src/mocks/MockProvider.tsx` if it renders any
- [X] T012 [US3] Translate `src/components/ui/**` (states, dialogs, pagination, badges, DataTable, FormField, RadioGroup, PasswordInput, rich text, skeletons, progress)

## Phase 4: User Story 3 - libs references and validation

- [X] T013 [US3] Role labels as keys in `src/libs/roles.ts` and its users
- [X] T014 [US3] Navigation labels as keys in `src/libs/navigation.ts` and its users (ids and hrefs unchanged)
- [X] T015 [US3] `src/libs/error-messages.ts` returns message references; every caller renders them (FR-009)
- [X] T016 [US3] Validation messages as references in `src/features/**/schema`, `src/features/profile/validation` and `src/libs/validation`
- [X] T037 [US3] Audit the remaining `src/libs/**` files for user text; change to message references only, no logic change

## Phase 5: User Story 3 - feature areas

- [X] T017 [P] [US3] `src/features/landing`, `src/features/activities`, `src/features/about`
- [X] T018 [P] [US3] `src/features/auth` (login, change password, logout, session guard)
- [X] T019 [P] [US3] `src/features/dashboard`
- [X] T020 [P] [US3] `src/features/services` including `admin`
- [X] T021 [P] [US3] `src/features/profile`
- [X] T022 [P] [US3] `src/features/admin-users`, `src/features/admin-lookups` (existing assertions on moved text are adapted, FR-007)
- [X] T023 [P] [US3] `src/features/admin-organizations`
- [X] T024 [P] [US3] `src/features/admin-audit`, `src/features/admin-config`, `src/features/admin-reports`
- [X] T025 [P] [US3] `src/features/manager-activities`
- [X] T026 [P] [US3] `src/features/manager-reports`, `src/features/registrations`
- [X] T027 [P] [US3] `src/features/activity-discovery`, `src/features/assistant`
- [X] T028 [US3] Page titles and loading files in `src/app/**` (FR-007)

## Phase 6: User Story 4 - dates and numbers

- [X] T029 [US4] Optional locale in `src/libs/format.ts` and every formatter and any number grouping; numeric dates stay dd/MM/yyyy (FR-010)
- [X] T030 [US4] Vietnamese and English date snapshot test in `src/i18n/dates.test.ts`

## Phase 7: Vietnamese copy review

- [X] T031 Review `src/messages/vi.json` against the glossary in `specs/009-i18n/implementation-notes.md` (FR-013)

## Phase 8: Audit

- [X] T032 Search `src/**` for remaining hard-coded interface strings and list them (SC-005)
- [X] T033 Accessibility checks in Vietnamese on representative screens (SC-006)
- [X] T034 Manual walk in mock mode, three roles, both languages, including the 2-second check of SC-001 (`specs/009-i18n/quickstart.md`)
- [X] T035 Record API and documentation gaps in `specs/009-i18n/docs-changes.md`; finish `implementation-notes.md`

## Dependencies

Phase 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. Within Phase 5 the areas are independent.
