# Quickstart: Validate the Homepage Overview

## Prerequisites

From repository root `src/`, install client dependencies using the repository lockfile and use the existing client mock setup. Sign in with test accounts for student, manager and administrator. No migration is needed.

## Commands

```sh
cd client
npx vitest run src/features/dashboard src/proxy.test.ts
npx eslint src/features/dashboard src/proxy.ts src/proxy.test.ts
npx tsc --noEmit
npm run dev
```

Use the repository's normal package manager if it differs from `npm`.

## End-to-end checks

1. Sign in as each role. Its dashboard is one navigation away and shows only that role's source data and available destinations. Direct navigation to another role's route is denied or redirected.
2. For a student, include confirmed, waitlisted, pending and cancelled registrations. Only a confirmed, non-cancelled registration with a future selected session contributes to upcoming. Check registration-date versus session-date labels and year/all switch.
3. For a manager, include in-scope and out-of-scope fixture activities. The source returns only in-scope records. Verification is not inferred from registrations.
4. For an administrator, verify report totals use the date filter and verified participation comes from the report field. Zero students produces an empty score state.
5. Return empty data, then fail one source. Empty data shows zero or explanation; failure shows Retry and no fabricated number while other sources work. Retry after restoring the source.
6. Select a summary link. It opens a permitted feature in one action. A removed linked record gets the destination's normal unavailable feedback.

See [data-model.md](data-model.md) for state rules and [contracts/overview-ui.md](contracts/overview-ui.md) for source/destination mappings.

## Implementation validation record (2026-12-07)

- `cd client && npx vitest run src/features/dashboard src/proxy.test.ts`: passed, 48 tests. Coverage includes each role, registration states, cancelled activities, duplicate sessions, year boundaries, null activity dates, zero score reports, period filtering, stale responses, retry isolation, available destinations and cross-role dashboard guards.
- `cd client && npx eslint src/features/dashboard src/proxy.ts src/proxy.test.ts`: passed.
- `cd client && npx tsc --noEmit`: passed.
- `git diff --check`: passed.
- Keyboard labels, reporting-period control, textual date basis, loading/error/forbidden states and links were reviewed; role dashboard accessibility tests passed.
- Source limitation: the student adapter paths `/participation/me` and `/training-scores/me` are not present in this checkout's backend routes, OpenAPI document or MSW handlers. Student score/request and manager verification cards therefore remain static unavailable explanations without invented values or retry actions. Reconnect those metrics only after an authoritative scoped contract is available. Administrator score and verified participation continue to use the existing report service.
- The role, period and failure scenarios were exercised with service mocks. A signed-in browser walkthrough was not run in this environment.
