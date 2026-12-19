# Contract: messages and locale

- Cookie: `locale=en|vi; Path=/; Max-Age=31536000; SameSite=Lax`.
- `<html lang>` equals the locale.
- Components use `useTranslations("<namespace>")`. Sentences are never concatenated; use ICU arguments and plurals.
- Code outside React returns `msg("<full.key>", values?)`. Render it through `useMessage()`. Values may themselves be references.
- Plain strings given to `useMessage()` are returned unchanged.
- Database content is never passed to a translation function as a key.
