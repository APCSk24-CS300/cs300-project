# Implementation Plan: Vietnamese and English Interface

**Branch**: `feat/i18n` | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

## Summary

Frontend-only. next-intl in "without i18n routing" mode, with the locale in a `locale` cookie. The root layout renders `<html lang>` and the messages on the server, so the first paint is correct. Changing language writes the cookie and calls `router.refresh()`, which keeps client state. Text produced outside React (libs, schemas, mappers, hooks) is carried as an encoded message reference and translated at render time.

## Technical Context

**Language/Version**: TypeScript, React 19.3, Next 16.4 App Router
**Primary Dependencies**: new: `next-intl` 4.x (justified in [research.md](research.md))
**Storage**: cookie `locale` (`vi` | `en`), 1 year, `Path=/`, `SameSite=Lax`
**Testing**: Vitest, Testing Library, axe-core
**Project Type**: web application, client only
**Constraints**: no URL change; `src/proxy.ts`, route access and navigation paths unchanged; no API, server or database change

Note on the prompts file: it mentions "SettingsProvider, useSettings, cookie-based no-flash script". Spec 008 actually shipped a browser-storage store, `usePreferences` and `public/settings-boot.js`. The language does not go into that record: the cookie is its only source of truth, because the server must read it.

## Constitution Check

| Principle | Check |
|-----------|-------|
| I App Router, TypeScript | Server Components stay server components; typed message keys. Pass. |
| II Feature-first | Shared i18n code lives in `src/i18n`; feature text stays used by its feature. Pass. |
| III-V HTTP, services, DTOs | Unchanged. Pass. |
| VI Tokens and layering | `LanguageSwitcher` in `components/layout`, token utilities only. Pass. |
| VII Data states | Unchanged; their text is translated. Pass. |
| VIII Accessibility | Switcher is real buttons with names and pressed state; `lang` follows the choice. Pass. |
| Dependencies | next-intl justified in research.md. Pass. |

Re-checked after design: no violation.

## Design

1. **`src/i18n/`**: `config.ts` (locales, default, cookie name, parser, Intl tags), `messages.ts` (messages for a locale, with English filling gaps), `request.ts` (`getRequestConfig`, reads the cookie), `message.ts` (`msg`, `translateMessage`), `useMessage.ts`, `useChangeLocale.ts`, `types.d.ts` (typed keys).
2. **Root layout**: `<html lang={locale}>`, `NextIntlClientProvider`, `generateMetadata`. `next.config.ts` gets the next-intl plugin.
3. **Message references**: `msg("errors.forbidden")` returns a string with a private prefix. Only such strings are translated; any other string (server text, database content) is returned unchanged.
4. **Language controls**: Settings gets a "Language" section with a `RadioGroup`; `LanguageSwitcher` goes in the public site header and the sign-in layout.
5. **Dates**: formatters take an optional locale, default English (`en-GB`, today's output). Vietnamese uses `vi-VN` with the same options and time zone.

## Changes in `src/libs` (behavior and ids unchanged)

| File | Change |
|------|--------|
| `roles.ts` | `ROLE_LABEL` values become message keys |
| `navigation.ts` | `NavItem.label` becomes a message key; ids, hrefs, order, status unchanged |
| `error-messages.ts` | `toUserMessage` returns message references; server text still passed through; same branching |
| `format.ts` | optional locale and invalid-date text; defaults give today's output |
| other libs with user text | found by the audit; message references only |

## Source Code (`src/client`)

```text
next.config.ts                      # next-intl plugin
src/i18n/                           # new
src/messages/{en,vi}.json           # new
src/app/layout.tsx                  # lang, provider
src/app/**/page.tsx                 # generateMetadata
src/components/layout/LanguageSwitcher.tsx
src/features/settings/components/LanguageSection.tsx
src/components/**, src/features/**  # strings replaced
tests/setup.ts, tests/intl.tsx      # English provider around every render
```

## Risks

- Reading a cookie in the root layout makes every page render per request. Accepted: the choice must be right on the first paint without URL prefixes.
- Large edit across other groups' screens. Mitigation: text-only changes; the existing English assertions must keep passing.
- Vietnamese copy needs a human reviewer.

## Complexity Tracking

None.
