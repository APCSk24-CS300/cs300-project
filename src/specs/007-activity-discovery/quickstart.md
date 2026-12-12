# Activity Discovery validation guide

This guide validates Activity Discovery against the canonical Activity Management schema and the shared Activity Registration experience. See [plan.md](./plan.md), [data-model.md](./data-model.md), and [activity-discovery-api.md](./contracts/activity-discovery-api.md).

## Prerequisites

- For Supabase, apply the deploy baseline (`20261130074049`–`20261201000000`), then Activity Registration (`20261202103000`), legacy Discovery (`20261202103100`), canonical alignment (`20261202103200`), and eligible-year runtime access (`20261202103300`). For Docker, run the documented schema/seed/hub/registration/discovery order. The same canonical fields and runtime access must be present in both environments.
- Have an isolated PostgreSQL database with published, ongoing, completed, cancelled-after-publish, cancelled-draft, unlimited-capacity, single/multi-semester, and eligibility fixtures.
- Install server/client dependencies; use Student and Activity Manager accounts plus an unauthenticated browser session.
- Ensure the shared `/activities/{activityId}` handler is mounted once and the public activity page reuses `ActivityRegistrationView`.

## Automated checks

From `src/server`, run `npm test`; run the Discovery persistence suite against the isolated PostgreSQL database. From `src/client`, run `npm test`, `npx tsc --noEmit`, and `npm run lint`. Migration checks apply the alignment script twice, verify data conversion, verify clear aborts for conflicting or unbounded legacy year data, and confirm no duplicate Discovery columns/check constraints remain.

## End-to-end scenarios

1. As Student and Activity Manager, search a Vietnamese title without diacritics and combine faculty/date/location/topic/score/status filters. Confirm topic values map to lowercase storage and invalid filters retain prior valid selections.
2. Open a detail page signed out. Confirm description, all semesters, scoring semester, sessions/access, eligibility, capacity or Unlimited, deadlines, status, score/minimum sessions and announcements load; private registration/follow state and actions are absent.
3. Open a published activity while signed in as Student. Confirm registration state, selection and Register panel retain existing behavior. Follow, reload, Unfollow, then confirm no registration or capacity change.
4. Open a previously published cancelled activity directly. Confirm public detail and final status remain visible, it is absent from registrable catalog results, no new Follow/registration is offered, and an existing follower can Unfollow. A cancelled draft and an unpublished activity show the unavailable fallback.
5. Open activities with limited and unlimited capacity, one/two semesters, no eligibility rows and explicit enrollment-year rows. Confirm null capacity never appears Full and student eligibility is correct.
6. Sign in as Activity Manager. Confirm catalog/detail reads work, student-specific state is absent, and Follow endpoints remain denied.
7. Trigger an activity change, announcement or deadline through the owning feature. Confirm UC-17 receives current follower IDs once each and excludes users who unfollowed before the event.

Expected result: all UC-04/UC-05 acceptance scenarios pass, Activity Management schema constraints remain authoritative, and Registration flows remain intact. Activity records are not seeded from incomplete homepage fixtures; missing records exercise the unavailable fallback until authoritative content exists.
