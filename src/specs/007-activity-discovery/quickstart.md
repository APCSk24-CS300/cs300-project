# Activity Discovery validation guide

This guide validates the combined Activity Discovery and Activity Registration result described in [plan.md](./plan.md) and [activity-discovery-api.md](./contracts/activity-discovery-api.md). Run it after the planned additive migration and branch integration are implemented.

## Prerequisites

- PostgreSQL initialized from the repository schema and seed scripts, then `db/registration_schema.sql` and `db/activity_discovery_schema.sql` applied in that order. The Docker first-start script does this automatically.
- Server and client dependencies installed; valid Student and Activity Manager test accounts available.
- The shared detail route is mounted once and the student detail page contains the existing Register panel.

## Automated checks

From `src/server`, run `npm test`. Set `DISCOVERY_TEST_DATABASE_URL` to an isolated PostgreSQL database with Registration and Discovery migrations to include the persistence and follower-recipient tests. From `src/client`, run `npm test`, `npx tsc --noEmit`, and `npm run lint`. These checks must cover both actors, all filters and invalid values, accent-insensitive search, detail announcements and score, follow/unfollow idempotency, denied writes, and preserved registration behavior.

## End-to-end scenarios

1. Sign in as a Student. Open Activities, find a Vietnamese-titled activity by typing its title without diacritics, combine faculty/date/location/topic/score/status filters, then clear them. Confirm capacity, deadline, and score on each matching card.
2. Open detail. Confirm semester, all sessions, physical or online access, faculty/year eligibility, registration/cancellation deadlines, waiting-list availability, status, and published announcements. Confirm the existing Register panel still works.
3. Follow the activity twice, reload, and confirm one persisted follow. Confirm no registration or seat change. Unfollow and reload; confirm the state clears.
4. Sign in as an Activity Manager. Confirm catalog and detail read access, including filters, while follow writes are denied.
5. Hide/cancel or close an activity and confirm new Follow is denied; test expired session, invalid filters, no results, and retrieval failure states.
6. Trigger a relevant announcement or activity update through the owning feature and confirm UC-17 selects current followers, excludes users who unfollowed, and creates no duplicate recipient notification.

Expected result: all UC-04/UC-05 acceptance scenarios in [spec.md](./spec.md) pass, with the existing Activity Registration flows unchanged.
