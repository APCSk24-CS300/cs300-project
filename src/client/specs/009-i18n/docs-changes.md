# Documentation and API gaps

## API gaps

None. No endpoint or field is added or changed.

## Documentation gaps (not edited; `docs/requirements` is read-only)

| ID | Where | Gap |
|----|-------|-----|
| DOC-I18N-1 | vision-document.md NFR-LOC-01 | Says Vietnamese is the default; this feature ships English as the default on request. The team should change the requirement or the default (one constant, `DEFAULT_LOCALE` in `src/client/src/i18n/config.ts`). |
| DOC-I18N-2 | use-case-specifications.md UC-08 | Should state that the choice is per browser, not stored on the account. |
| DOC-I18N-3 | vision-document.md NFR-LOC-02, LOC-03, LOC-05 | Server-side items (exports, PDF, email, diacritic-insensitive search) are outside this client feature. |
