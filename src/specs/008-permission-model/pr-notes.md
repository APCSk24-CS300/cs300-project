# Pull request notes: `feat/permission-model`

Branched from `dev` at `ff1ca75`. Part A amends spec 007; Part B is spec 008.

## Part A: cross-scope activity edit history (spec 007, FR-056 to FR-059)

- A change to an activity made from a parent scope (a faculty on a club activity, or the office) is marked in the audit row with `actorScope` and the organizations (D-099).
- New operation `GET /manager/activities/{activityId}/history` (contract 1.7.0) and a History tab on the manager's activity page (D-100).
- No migration and nothing to apply on Supabase for Part A.
- **Deferred**: the child organization is not notified of a parent-scope change (D-101); for the next functional group.
- Rows written before this change have no organization and show "Organization not recorded"; the old value `office-override` reads as `office`.

## Overlaps with other groups (Part A)

| Group | File | Change | Why |
|---|---|---|---|
| Profile | `src/server/tests/integration/profilePersistence.test.ts` | registers a resolver for the `@/` alias before loading the client API client | the test could not load on `dev` (D-103) |
| Activity discovery | `src/server/tests/integration/activityPublic.test.ts` (a 007 file about their path) | two checks no longer expect 404 for `/activities/landing` | their endpoint now exists (D-103) |
| Registration | `src/client/src/mocks/handlers/registrations.ts` | `GET /activities/{id}` falls through for ids only the manager mock holds | two mocks answer the same path (D-104) |
| Registration | `src/client/src/mocks/handlers/registrations.test.ts` | one stale path corrected to `/manager/registrations/activities` | failed on `dev` (D-104) |
| All client tests | `src/client/tests/setup.ts` | `fetch` gets a Node abort signal | on Node 24 every cancellable request failed in tests (D-104) |
| Administration (006) | audit log screen | shows the new marker keys inside the after values | same audit rows |

## Please check by hand (Part A)

- On the real database: edit a club activity as a faculty manager, open its History tab as the club manager, and look at the badge and the values.
- Activity discovery group: the real server answers `GET /activities/{activityId}` without a token with 401, while your mock shows the detail to a visitor.
