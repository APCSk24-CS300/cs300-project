# Activity Discovery verification

Date: 2026-12-01. Integration baseline: `origin/feat/activity-registration` reconciled with this feature; Registration's `/activities/open`, registration mutations, waiting list and `RegisterPanel` remain in place. One GET `/activities/{activityId}` handler and one corresponding mock are active.

## Automated results

- Backend full suite in a temporary dependency copy: **200 passed, 1 skipped, 0 failed**. The skipped `profilePersistence` case requires its separate `PROFILE_TEST_DATABASE_URL` and is unrelated to Discovery. The run set `DISCOVERY_TEST_DATABASE_URL` to the isolated PostgreSQL fixture.
- Focused Discovery/Registration HTTP, repository, recipient and year-eligibility tests: **46 passed** before the final HTTP-to-PostgreSQL case; that added case passed separately and in the full suite.
- Client full Vitest suite: **498 passed, 0 failed**. The final Discovery follow-reload assertion was also rerun in its focused suite.
- Client `tsc --noEmit` and `npm run lint -- --quiet`: **passed**.
- `db/activity_discovery_schema.sql` applied twice to an isolated PostgreSQL 18 fixture: **passed**. The fixture verified combined filters, Vietnamese accent folding, score, hybrid/online sessions, announcement order, unique Follow, Unfollow, unchanged Registration rows, and invalid session-access rejection.
- OpenAPI YAML parsed; `git diff --check` passed.

## Scenario coverage

1. Student catalog: combined faculty/date/location/topic/score/status filters, accent-insensitive Vietnamese search, active filters, reset, empty and validation states are covered by client and PostgreSQL tests.
2. Shared detail: semester, score, eligibility years, session access and announcements are covered by repository and client tests; existing registration/session/waitlist tests pass.
3. Follow: repeated Follow, persisted status after reload, Unfollow and unchanged Registration rows are covered by client, HTTP and PostgreSQL tests.
4. Activity Manager: catalog and detail read access, with Follow and registration controls absent/denied, are covered by UI and HTTP tests.
5. Closed/hidden activities, expired tokens, invalid filters and retrieval failure responses are covered by HTTP/UI tests.
6. UC-17 handoff: PostgreSQL test selects only current followers after an Unfollow, once per event recipient. UC-17 remains responsible for creating and delivering notifications.

## Environment limits

The local PostgreSQL installation lacks the optional `vector` extension used by the repository's AI schema, so the database test used an isolated activity fixture with the Registration-compatible columns plus the Discovery migration. The production Docker first-start script applies the full schema, Registration migration, then Discovery migration. A Next.js production build reached font loading and stopped because this environment could not fetch the existing Geist fonts from Google; client type checking, lint and all Vitest tests passed. No existing font configuration was changed.
