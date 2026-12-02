# Verification: Activity Discovery

Date: 2026-12-02

## Implementation coverage

- Added a public activity detail route with an unavailable fallback, shared details, waiting-list availability for every viewer, lifecycle/status context, and the existing student registration panel.
- Catalog cards show lifecycle status and registration state. Canceled-after-publication details remain readable; new registrations and follows stay closed while an existing follower can Unfollow.
- Updated the constitution to the repository's Next.js/React client stack as approved for T025.
- Added API, client, migration conversion/rerun, privacy, cancellation, and Follow regression cases. Homepage activities have no authoritative Supabase descriptions or registration facts, so none were fabricated or seeded.

## Checks run

- Full client suite, serial: 69 test files, 501 tests passed.
- Client TypeScript (`npx tsc --noEmit`): passed.
- Client ESLint (`npm run lint`): passed in the preceding validation pass.
- Full server suite (`npm test`): 206 tests, 202 passed, 4 skipped, 0 failed.
- Server TypeScript (`tsc --noEmit`): passed.
- Populated migration regression against isolated PostgreSQL passed in the preceding implementation pass. It checked legacy conversion, rerunning migration 032, eligibility year conversion, preserved access/link/location and scoring-semester data, nullable capacity, no duplicate Discovery columns, and ActivityEligibleYear RLS/runtime grant. The server persistence test also verifies cancellation visibility and Follow retention.
- `git diff --check`: passed before final documentation updates; rerun as the final check.

## Remaining verification limits

- T023 remains open. The isolated populated conversion and rerun regression passed, and Activity migrations 032/033 were applied and rerun. A fresh complete deployment-order replay could not include `20261130090000_ai_assistant.sql` because the local PostgreSQL instance lacks the `vector` extension; the local server is PostgreSQL 18.6 while the plan targets PostgreSQL 17. The disposable PostgreSQL instance was unavailable for a fresh replay in this pass.
- T024 remains open for the manual quickstart scenarios, including the UC-17 notification flow. Automated server/client coverage, client lint and type checks passed; these do not exercise every manual scenario against a deployed stack.
- The four skipped server tests are unrelated conditional tests; the migration persistence test passed when run with its isolated database URL in the previous pass.

## Web-hosting readiness pass

- The Next.js production build passed. It emitted a warning that `metadataBase` is unset and therefore used `http://localhost:3000` for social metadata URLs.
- A clean temporary install using `npm ci --omit=dev --ignore-scripts` succeeded and included the production `tsx` dependency. The server started with that production-only dependency tree. Its root endpoint returned 200; `/health` and the shared `/api/v1/activities/:activityId` detail route returned their database-unavailable 503 responses against deliberately invalid local database credentials, confirming the handlers were mounted.
- The Docker daemon was unavailable, so the image itself was not built or launched. These local checks do not establish hosted database connectivity or production environment-variable correctness.
- `activityFollowerNotifications.test.ts` exercises the UC-17 handoff service with fake publishers, but no production activity-change, announcement, or deadline producers call it in this codebase. T029 remains open for integration with those producers.
- T030 and T031 remain open: the full migration sequence needs PostgreSQL with `vector`, and the real-mode feature flows need a hosted-equivalent database/API configuration. No Vercel connector or project deployment was available in this workspace.

## Hosted MCP connectivity check

- Supabase MCP project `cs300-project` (`irefklcsezfcuvirzsib`) is `ACTIVE_HEALTHY` on PostgreSQL 17.12. The hosted migration history includes the baseline and all Activity Registration/Discovery migrations through `20261202103300_activity_eligible_year_runtime_access`.
- Read-only hosted schema inspection confirmed the canonical `Activity` discovery columns, `ActivityEligibleYear`, `ActivityFollow`, and related activity tables are present. The `app_runtime` role exists and has SELECT access to `Activity`, `ActivityEligibleYear`, and `ActivityFollow`; RLS is enabled on `ActivityEligibleYear`.
- Code wiring is present end to end: the frontend uses `/api/backend` in real mode; its allowlist permits `activities`, `activities/{id}`, and `activities/{id}/follow`; the Next.js forwarder passes the bearer token to `BACKEND_API_URL`; Express mounts discovery routes before registration routes under `/api/v1/activities`.
- This validates the hosted database connection and application route wiring, but does not prove a deployed HTTP request reaches the backend. The currently enabled Vercel-named MCP tools manage Supabase, and expose no Vercel deployment/project controls. The client is a Next.js app under `client/`; the API is a separate Express process under `server/` and needs its own reachable deployment plus `BACKEND_API_URL` configured in Vercel. No such API deployment or Vercel project was verifiable in this check.
- Supabase MCP's warning-level security checks found the existing `public.rls_auto_enable()` SECURITY DEFINER function executable by `anon` and `authenticated`, and `public.discovery_fold` with a mutable search path. Review these before treating the exposed database API as production hardened.
