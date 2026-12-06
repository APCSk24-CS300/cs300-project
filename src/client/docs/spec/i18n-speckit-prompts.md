# Speckit prompts — myHCMUS Language / i18n (spec 009)

Run inside `src/client` (opencode, commands use `.`).
Branch: `feat/i18n-settings` created **from `feat/settings`** (it needs the Settings page and SettingsProvider). Local only, do not push.

Order: `/speckit.specify` → `/speckit.clarify` → `/speckit.plan` → `/speckit.tasks` → `/speckit.analyze` → `/speckit.implement`

---

## 1. `/speckit.specify`

```
/speckit.specify Make myHCMUS available in Vietnamese and English, switchable by each user, replacing the "Language — Coming soon" item in Settings with a working option.

Why: most users are HCMUS students and staff who prefer Vietnamese, while the UI is English only today; exchange students and some staff need English.

Who: every visitor, signed in or not (landing, login, all role areas: student, manager, administrator).

Requirements:
- Languages: Tiếng Việt and English. Default English.
- Where to switch: the Language option in Settings (signed-in users) and a compact language switcher in the public header (landing/login) so guests can switch before signing in.
- The choice applies immediately to the whole app without losing the current page or form input, persists on this browser across reloads and sign-out/sign-in, and is applied on the first paint (no flash of the other language).
- The URL does not change with the language (no /vi or /en prefixes); existing links and redirects keep working.
- Everything the app itself writes is translated: navigation, headers, buttons, labels, placeholders, helper text, validation messages, empty/error/loading states, dialogs, toasts, badges (including "Coming soon"), role names, status labels, page titles, accessible labels (aria-label, sr-only text) and error messages shown for API failures.
- Content that comes from the database (activity titles, organization names, announcements, service names, user names) is shown as stored, not translated.
- Dates, times and numbers follow the selected language (e.g. Vietnamese month/day names), while still honoring the date/time format chosen in Settings.
- The page's language attribute matches the selected language so screen readers pronounce text correctly.
- A missing translation never breaks the page: it falls back to English, and missing keys are detectable in development/tests.

Out of scope: translating database content, server-side email/notification language, more than two languages, right-to-left support, storing the language on the user account.
```

---

## 2. `/speckit.clarify`

Suggested answers if asked:
- Default language: **English** (keeps the current tests stable). Browser auto-detection: **no**.
- Guests: the switcher is in the public header; the choice carries over after sign-in.
- Server error messages: map known error codes to translated messages on the client. Unknown messages are shown as returned.
- Vietnamese text uses full diacritics, in a natural and polite university tone (use "bạn"; avoid machine-translated phrasing).

---

## 3. `/speckit.plan`

```
/speckit.plan Tech context for i18n:

Stack: Next.js App Router (check src/client/AGENTS.md and node_modules/next/dist/docs; this version has breaking changes), React 19, Tailwind v4, Vitest + Testing Library + axe, MSW mock mode. Builds on spec 008 (SettingsProvider, useSettings, cookie-based no-flash script).

Library: use next-intl in "without i18n routing" mode (locale from a cookie, no URL prefix, works in Server and Client Components, ICU plurals/interpolation, typed message keys). Document this dependency justification in research.md (constitution: new dependencies need a reason) and compare it briefly with a small in-house dictionary + React context. Pick the in-house option only if next-intl doesn't fit this Next version.

Locale resolution:
- One source of truth: a `locale` cookie ("vi" | "en"), default "en". It is read on the server for the request config (getRequestConfig) and for <html lang>, so the first render is correct (no flash, no hydration mismatch).
- The language field in useSettings writes the cookie and triggers router.refresh() so Server Components re-render. Client state and form input must survive.
- Do NOT change src/proxy.ts, route-access, or navigation paths. If the library needs middleware, merge only what's needed into the existing proxy, and list it explicitly.

Messages:
- src/messages/en.json and src/messages/vi.json, namespaced by feature/area: common, nav, auth, landing, dashboard, services, profile, settings, adminUsers, auditLogs, manager…, errors, validation, roles, status.
- Typed keys: TypeScript augmentation so a missing key or misspelled namespace is a compile error. A test asserts that vi.json and en.json have identical key sets.
- No string concatenation for sentences; use ICU placeholders and plurals.

What changes in code:
- Replace hard-coded UI strings in components/**, features/**/components/**, app/** pages/layouts/loading files with translation calls.
- libs/roles.ts ROLE_LABEL, the navigation labels in libs/navigation.ts, and libs/error-messages.ts: change them to return translation KEYS (keep ids/hrefs/logic identical), and resolve the keys in UI. List every libs change in the plan; behavior must stay the same.
- zod validation messages: emit keys and translate them where FormField shows the error.
- Date/number formatting: pass the locale (vi-VN / en-US) together with the Settings date/time format to the format helpers, using optional params with current defaults unchanged.
- Page metadata titles translated via generateMetadata where pages define titles.
- Public header gets a LanguageSwitcher (accessible, keyboard operable); Settings → Language becomes a real RadioGroup, no longer Coming soon.

Constitution checks: no business logic in components; logic and API untouched; dependency justified; tests required.

Testing:
- Test setup renders with an IntlProvider wrapper (English), so existing tests keep their English text assertions. Update a test only when text it asserted was moved into keys incorrectly.
- New tests: key parity en/vi; no missing keys at render (the onError handler throws in tests); switching language in Settings updates text and <html lang> and persists via cookie; LanguageSwitcher on the landing page; a Vietnamese date-format snapshot; axe passes in vi.
- Add a dev-only check or ESLint rule (e.g. a no-literal-string rule scoped to JSX text) if cheap; otherwise do a grep audit task listing any remaining hard-coded strings.
- npm run lint, npm test and npm run build must pass.
```

---

## 4. `/speckit.tasks`

```
/speckit.tasks Phase the work so the app stays green after every phase:
1) setup: dependency, request config, cookie locale, <html lang>, test wrapper, key-parity test;
2) Settings language option + public LanguageSwitcher;
3) shell: AppShell, header, SideNav, AccountMenu, footer, PageHeader, shared components/ui (EmptyState, ErrorState, LoadingState, ConfirmDialog, Pagination, ComingSoonBadge, DataTable);
4) roles/navigation/error-messages keys + validation messages;
5) one task per feature area (landing, auth/login/change-password, dashboards, services, profile, settings, admin users, admin services, audit logs, each manager page, each student page) — mark these [P] parallel;
6) date/number locale;
7) Vietnamese copy review pass (consistent terms glossary: hoạt động, điểm rèn luyện (DRS), đăng ký, phúc khảo, đơn vị tổ chức, học kỳ…);
8) hard-coded string audit, a11y, manual check in mock mode for all 3 roles in both languages.
```

---

## 5. `/speckit.analyze`

```
/speckit.analyze Verify: every user-visible string in the spec's list has a task; libs changes keep behavior and ids identical; database content is never passed through translation; key parity and missing-key tests exist.
```

---

## 6. `/speckit.implement`

```
/speckit.implement Work on feat/i18n, commit locally per phase, don't push. Run tests after each phase. Final report: dependency added and why, files changed in libs/ (with reason), the glossary used for Vietnamese terms, remaining hard-coded strings (if any), tests added and updated.
```