# Research

## R1 Library

**Decision**: `next-intl` 4.x, without i18n routing.

**Why a dependency is needed**: the interface needs interpolation and plurals in two languages, translation in both Server and Client Components, a request-scoped locale, typed keys and a missing-message hook. The platform gives only `Intl`.

| | next-intl | In-house dictionary + context |
|---|---|---|
| Server Components and metadata | built in (`getRequestConfig`, `getTranslations`) | needs a second server path |
| ICU plurals and interpolation | built in | to be written and tested |
| Typed keys | `AppConfig` augmentation | hand-written types |
| Missing messages | `onError`, `getMessageFallback` | to be written |
| Cost | one runtime dependency, one Next plugin | maintenance of a small i18n library |

Its peer range includes Next 16 and React 19. No middleware is needed without routing, so `src/proxy.ts` is untouched. The in-house option is only a fallback if the build fails with next-intl.

## R2 Locale source

Cookie `locale`, read on the server. Browser storage (as used by spec 008) cannot be read by the server and would flash English first.

## R3 Text produced outside React

Returning translated strings from libs, schemas and hooks would freeze the language held in state. They return a reference (`msg(key, values)`) that is translated while rendering, so a message on screen follows a language change. A private prefix keeps server and database text from ever being treated as a key.

## R4 Fallback and detection

Messages for `vi` are laid over the English ones, so a gap shows English. Detection: typed keys (build), a key-parity test, and a test provider whose `onError` throws.

## R5 Dates and numbers

`en` keeps `en-GB` (today's output, dd/MM/yyyy as NFR-LOC-04 requires). `vi` uses `vi-VN`. The plan prompt suggested `en-US`; it would turn numeric dates month-first, so it is not used.
