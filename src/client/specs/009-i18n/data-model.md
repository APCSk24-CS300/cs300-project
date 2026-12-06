# Data model

| Item | Values | Rules |
|------|--------|-------|
| Language choice | `en` (default), `vi` | cookie `locale`; any other value is read as `en`; kept on sign-out |
| Message catalogue | `src/messages/en.json`, `vi.json` | identical key sets; namespaced by area |

No server or database data changes.
