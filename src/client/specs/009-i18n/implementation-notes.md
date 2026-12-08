# Implementation notes: 009 i18n

Run on 2026-12-06, on branch `feat/i18n` (from `feat/settings`), without user input. Nothing was pushed.

## 1. Decisions made on your behalf

### Clarify answers

| Question | Answer | Source |
|----------|--------|--------|
| Default language, browser detection | English; no detection | prompts file |
| Guest choice after sign-in | The switcher is in the public header and the choice carries over | prompts file |
| Server error messages | Known codes are translated on the client; unknown messages are shown as returned | prompts file |
| Vietnamese tone | Full diacritics, polite university tone, "bạn" | prompts file |
| Month-first numeric dates in English? | No: dd/MM/yyyy and 24-hour in both languages (NFR-LOC-04) | decided |
| Does "Restore defaults" reset the language? | No | decided (conservative) |
| Live sync between open tabs? | No; another tab follows at its next refresh or reload | decided (conservative) |

### Library

`next-intl` 4.16.3 without i18n routing (one new runtime dependency and its Next plugin). It covers Server and Client
Components, metadata, ICU plurals, typed keys and missing-message reporting; an in-house dictionary would have had to
rebuild all of these. The locale is a `locale` cookie read on the server, so the first paint is already correct.
`proxy.ts`, route access and URLs are unchanged. Comparison in `research.md`.

### Design and ambiguities

- **Message references.** Code outside React (libs, schemas, hooks, state) returns `msg(key, values)`, a prefixed
  string translated while rendering, so a message already on screen follows a language change. Only prefixed strings
  are ever translated; server and database text passes through unchanged.
- **English catalogue is the source.** Existing English content constants (`*_CONTENT`) are built from `en.json`.
- **Dates.** The prompt suggested `en-US` for English; `en-GB` is kept because `en-US` is month-first. Vietnamese uses
  `vi-VN`. The visible differences are Vietnamese month names ("15:00 5 thg 12, 2026") and, for some numeric
  date-times, time first ("15:00 05/12/2026"). Date-only values and activity time spans read the same in both.
- **Number grouping.** The interface has no grouped numbers (no formatter produces thousands separators), so there was
  nothing to localize.
- **Assistant follow-up.** The message sent after confirming registrations from the chat is written in the interface
  language, because it appears as the user's own chat message.
- **Prompt versus code.** `SettingsProvider`, `useSettings` and a "no-flash script" for language, named in the prompt,
  do not exist; spec 008 uses a `localStorage` store. Spec 008's date and time format choices are still "Coming
  soon", so there is no chosen format to honor.
- The root `<title>` fallback stays the static "myHCMUS". The Vietnamese font subset was added to the Geist fonts.
- Reading the cookie in the root layout makes every page render per request. This is the cost of a correct first paint
  without URL prefixes.
- The speckit artifacts were written directly rather than through interactive question loops.

## 2. Problems and how they were resolved

| Problem | Resolution |
|---------|------------|
| Two tests already failed before any change (see section 7) | Left as they were; not caused by this feature |
| A one-off conversion script read Vietnamese text with the Windows code page and truncated `vi.json` | Restored the file from the last commit (only this run's own edits were affected) and fixed the script to use UTF-8; the key-parity test passes |
| The same script once replaced text inside a code comment | Corrected; the script now skips comments |
| `en.json` held literal `&amp;` in two dashboard texts | Fixed |
| A role description and form hints could have rendered a raw message reference | `AccountForm` translates the description; `FormField` now translates `hint` |
| A missing `useLocale` import broke the activity description preview during phase 6 | Caught by type check and tests before the commit; fixed |
| `RichTextEditor.test.tsx` "lists toggle from the Lists menu" sometimes fails in a full run | Passes on its own; load-related timing |
| The client test suite is slow on this machine | Full runs were done on each phase commit in a separate git worktree while work continued |
| No browser automation tool for the manual walk | Drove a headless Edge (temporary profile) over the DevTools protocol against a local mock-mode build; stopped the server afterwards |

## 3. Skipped or deferred

| Item | Why |
|------|-----|
| Database content (titles, descriptions, categories, faculties, organizations, permission names, service links) | Out of scope: shown as stored |
| Server-written messages with unknown codes, import row messages, registration warnings and conflict details, AI replies | Shown as returned (clarify answer); translating them needs backend work |
| Server email, exports and PDF language; account-level storage of the choice | Needs changes outside `src/client` (see `docs-changes.md`) |
| `src/app/test/page.tsx` | Developer scratch page |
| Image placeholder text inside the rich-text editor surface ("Image {id}") | Produced by a Tiptap node outside React; changing it means passing a translator into the editor schema |
| Activity topic code on the student activity page ("a", "b", "neither") | Shown raw today in English too; mapping it would change the English display |
| Page titles for pages that had none (dashboards, profile, most admin and manager pages) | They show "myHCMUS" as before; adding titles is a separate change |
| Native date inputs | Their placeholder follows the browser's own language, not the page's |
| Reason text already stored in an assistant chat or a registration outcome | Kept in the language it was written in |
| A human review of the Vietnamese copy | Needs a native reviewer; terms to check are in section 6 |
| `docker compose` end-to-end smoke test in real mode | No backend or API change; the walk was done in mock mode as the prompt asked |

## 4. Changed files in `libs/` and other shared code

### `src/libs` (ids, hrefs, order, codes and branching unchanged)

| File | Change | Reason |
|------|--------|--------|
| `roles.ts` | `ROLE_LABEL` values are message keys | Role names follow the language |
| `navigation.ts` | `NavItem.label` is a message key | Navigation follows the language |
| `error-messages.ts` | `toUserMessage` returns message references; server text still passes through | Error copy follows the language |
| `rich-document.ts` | `TEXT_COLOR_LABEL`, `TEXT_ALIGN_LABEL` are message keys | Editor menu names |
| `format.ts` | `formatActivityTime` takes optional `{ locale, invalid }`; the defaults give the old output | FR-010 |

`libs/validation/password.ts`, `route-access.ts`, `api-client.ts` and `proxy.ts` are unchanged.

### Other shared code

| File | Change | Reason |
|------|--------|--------|
| `next.config.ts`, `package.json` | next-intl plugin and dependency | Library setup |
| `app/layout.tsx` | `<html lang>`, `NextIntlClientProvider`, Vietnamese font subset; the layout is now async | First paint in the chosen language |
| `app/**/page.tsx` | Page headers translated; static `metadata` became `generateMetadata` | FR-007 |
| `src/i18n/*`, `src/messages/{en,vi}.json` | New | Locale, catalogues, message references |
| `components/layout/*` | Texts translated; new `LanguageSwitcher` in the public header | US2, FR-007 |
| `components/ui/*` | Texts translated. `DataTable` (caption, headers), `ErrorState` (title, description), `FormField` (error, hint) and `RadioGroup` (error) also accept message references; `RenderBoundary` takes an already translated `what` | Shared components receive references from non-React code |
| `mocks/MockProvider.tsx` | "Starting demo" label translated | FR-007 |
| `features/settings` | New `LanguageSection`; "Language" removed from "Coming soon" | US1 |
| `features/**` | Strings replaced by catalogue entries, including other groups' screens (University Service Hub, Profile, AI assistant). Text-only changes, no refactoring or restyling. `historyValue` and `toPreviewModel` take a translator or locale | FR-007; list these in the PR description |

## 5. Tests

### Added

| File | What it proves |
|------|----------------|
| `src/i18n/i18n.test.tsx` | Key parity, no empty text, every entry formats, English fallback, missing key fails a test, database text is never translated |
| `src/i18n/switching.test.tsx` | Switching in Settings keeps typed input and stores the cookie; public header switcher by keyboard; accessibility in Vietnamese |
| `src/i18n/dates.test.ts` | Month names follow the language; numeric dates stay day-first, 24-hour |
| `src/i18n/a11y-vi.test.tsx` | No serious accessibility violation, and no raw reference, on five screens in Vietnamese (SC-006) |

### Helpers

`tests/intl.tsx` (new) wraps every render in the provider, English unless the cookie says otherwise; `tests/english.ts`
(new) turns keys and references into English for unit tests; `tests/setup.ts` installs the wrapper and clears the cookie;
`tests/navigation-mock.ts` makes `router.refresh()` re-read the locale, as the server does.

### Modified (expected English text is unchanged)

| File | Reason |
|------|--------|
| `libs/navigation.test.ts`, `components/layout/SideNav.test.tsx`, `features/dashboard/components/RoleDashboard.test.tsx`, `features/services/components/UniversityLinks.test.tsx` | Labels are now keys |
| `libs/error-messages.test.ts`, `features/admin-users/schema/new-account.schema.test.ts`, `features/services/admin/schema/serviceLink.schema.test.ts`, `features/services/admin/components/AdminServiceLinks.test.tsx`, `features/manager-reports/components/ManagerReportsView.test.tsx` | Messages are now references, resolved to English before comparing |
| `features/settings/components/SettingsPage.test.tsx` | "Language" moved from "Coming soon" to a working section with its own section link |

## 6. Remaining hard-coded strings and Vietnamese review

### Strings intentionally left in code

- Names: team members, "myHCMUS", "VNU-HCMUS", technology names, and the preview service names in
  `features/landing/config/services.ts` (Moodle, Student Portal, Course Registration Portal, Special Programs Portal,
  Tuition Payment, Student Handbook 2025).
- Symbols and examples: "Ctrl", "Aa", "https://" placeholders.
- Internal `Error` messages in mappers, services and hooks that are not shown to users.
- English constants kept for tests and mocks: `PASSWORD_HINT`, `PASSWORD_TOO_SHORT`, `ASSISTANT_CONTENT` plural
  helpers, the `"Invalid date"` default of `formatActivityTime` (screens pass the translated text).
- `src/app/test/page.tsx`, the editor's image placeholder and the activity topic code (section 3).
- Mock data (`src/mocks`) stands in for database content.

### Vietnamese terms a human should review

| Term | Question |
|------|----------|
| Quản lý (role "manager") | Or "Người quản lý hoạt động"? |
| điểm rèn luyện (training score, DRS) | Whether "DRS" should also appear |
| phúc khảo (appeal) | Fits score appeals; check for recognition requests |
| công bố (publish), bản nháp (draft) | Preferred wording for activities |
| Không thuộc (topic "neither") | Reads oddly on its own |
| đơn vị tổ chức / đơn vị / đơn vị đào tạo | Organization versus faculty wording |
| danh bạ (directory, admin dashboard) | Natural in this context? |
| Nhật ký hệ thống (audit log), Trang tổng quan (dashboard), Liên kết trường (University Links) | Preferred names |
| "15:00 05/12/2026" next to "05/12/2026, 15:00 - 17:30" | The `vi-VN` order puts time first; confirm or align the two |

### Vietnamese glossary

Register: polite university tone, full diacritics. The reader is "bạn"; text written as the user's own words (the
assistant's suggested questions and the follow-up after confirming) uses "tôi".

| English | Vietnamese |
|---------|------------|
| activity | hoạt động |
| training score / training points (DRS) | điểm rèn luyện |
| registration, register | đăng ký |
| waiting list | danh sách chờ |
| appeal | phúc khảo |
| organization (unit) | đơn vị (tổ chức) |
| organization manager | người quản lý đơn vị |
| faculty | khoa |
| semester | học kỳ |
| session | buổi |
| score criterion | tiêu chí điểm |
| audit log | nhật ký hệ thống |
| dashboard | trang tổng quan |
| role: student / manager / administrator | Sinh viên / Quản lý / Quản trị viên |
| draft / publish | bản nháp / công bố |
| attendance | điểm danh |
| Student Affairs Office | Phòng Công tác sinh viên |
| AI Student Assistant | Trợ lý AI cho sinh viên |

## Manual walk (mock mode, headless Edge)

Guest pages and every available screen of the three roles were opened in both languages, including one detail page per
role. Results: `<html lang>` matched the language everywhere; no raw message reference and no console error was
reported; the choice survived a reload; switching in Settings took 59 to 87 ms (SC-001: under 2 s). The server-rendered
HTML of `/about` with the `vi` cookie already had `lang="vi"` and a Vietnamese title. The one interface leftover found,
raw status codes in the administrator report's "By status" table, was fixed (English display unchanged). Remaining
English on Vietnamese screens was mock data or permission names. This was an automated walk with a few screenshots
checked by eye, not a full human review of every screen.

## 7. Lint, test and build status

### Baseline before any change (branch point `feat/settings`)

- lint: pass.
- test: 125 files passed, 2 failed (2 tests): `features/settings/styles.test.ts` (pixel text size in
  `features/assistant/components/ChatMarkdown.tsx`) and `features/admin-users/components/AccountDetailsView.test.tsx`
  ("asks for the reason first"). The second one did not fail in any later full run, so it appears to be
  timing-dependent.

### Per phase

| Phase | Lint, build | Full test run |
|-------|-------------|---------------|
| 1 | pass | no saved full run; covered by the phase 2 run |
| 2, 3 | pass | only `styles.test` fails |
| 4 | pass | 1129/1131: `styles.test` and the `RichTextEditor` timing test |
| 5 | pass | 1130/1131: `styles.test` |
| 6 | pass | 1133/1135: `styles.test` and the `RichTextEditor` timing test |
| 7 | pass | affected tests only (copy changes) |

### Final

Run on the final code (phase 8):

- `npm run lint`: pass.
- `npm run build`: pass.
- `npm test`: 130 files passed, 1 failed; **1139 of 1140 tests pass**. The failure is
  `features/settings/styles.test.ts` (pixel text size in `features/assistant/components/ChatMarkdown.tsx`), which failed
  before this feature started. Fixing it is a styling change in the AI assistant group's file, so it was left alone.
- Server tests: not run; nothing under `src/server` or `src/db` changed.
