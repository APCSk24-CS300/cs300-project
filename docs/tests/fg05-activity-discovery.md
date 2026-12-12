# Functional Group #5 Test Review & Coverage (`007-activity-discovery`)

- **Spec Covered**: `src/specs/007-activity-discovery/` (`UC-04` Browse/View Activity Details, `UC-05` Follow Activity, `UC-17` follower recipient handoff)
- **Functional Group**: `#5` — Activity Discovery
- **Target Branch Baseline**: `origin/dev` (`6cf8657`)

---

## 1. Provenance & How Tests Run

### Scope & Architecture
Activity Discovery (`src/specs/007-activity-discovery/`) spans:
- **Backend**: `ActivityDiscoveryRoute.ts`, `ActivityDiscoveryController.ts`, `ActivityDiscoveryService.ts`, `ActivityDiscoveryRepository.ts`, `validateActivityDiscoveryQuery.ts`, `ActivityDiscovery.ts`, plus shared public detail & registration boundary in `RegistrationRoute.ts` / `RegistrationController.ts` / `RegistrationService.ts` and `ActivityPublicRoute.ts`.
- **Frontend**: `src/client/src/features/activity-discovery/` (`ActivityDiscoveryView.tsx`, `service.ts`, `types.ts`), shared detail view (`src/client/src/features/registrations/components/ActivityRegistrationView.tsx`, `registration.mapper.ts`), calendar integration (`src/client/src/features/calendar/lib/load-events.ts`), MSW mocks (`src/client/src/mocks/handlers/activity-discovery.ts`), and `backend-path.ts` / `route-access.ts`.

### Test Execution Commands
- **Server** (`src/server/package.json` uses `node:test`; `tsx --test` handles TypeScript syntax across ESM imports):
  ```sh
  cd src/server && npx tsx --test \
    tests/unit/validateActivityDiscoveryQuery.test.ts \
    tests/unit/ActivityDiscoveryService.test.ts \
    tests/unit/RegistrationService.test.ts \
    tests/integration/activityDiscovery.test.ts \
    tests/integration/activityFollowerNotifications.test.ts \
    tests/integration/registration.test.ts
  ```
  (`activityDiscoveryPersistence.test.ts` and `activityDiscoveryHttpPersistence.test.ts` run against PostgreSQL when `DISCOVERY_TEST_DATABASE_URL` / `DISCOVERY_MIGRATION_TEST_DATABASE_URL` are exported.)
- **Client** (`src/client/vitest.config.ts` matches `include: ["src/**/*.test.{ts,tsx}"]`; `src/client/tests/` holds shared test harness utilities only):
  ```sh
  cd src/client && npx vitest run \
    src/features/activity-discovery/ \
    src/features/registrations/ \
    src/features/calendar/lib/load-events.test.ts \
    src/mocks/handlers/activity-discovery.test.ts \
    src/libs/backend-path.test.ts \
    src/libs/route-access.test.ts
  ```

---

## 2. Inventory of Previously Generated Tests (`dev`)

### 2.1 Server Tests (`src/server/tests/`)
| File | Test Name | Lines | Validates |
| --- | --- | ---: | --- |
| `tests/integration/activityDiscovery.test.ts` | `activity catalog filters, shared detail, and follow state form one API flow` | 65–86 | FR-001 (401 anon, 200 student/manager), FR-003 (all 7 filters + `category`/`semester`), FR-004/005 (shared detail), FR-006/007 (idempotent POST follow, `/me/followed`, DELETE unfollow), FR-008 (manager POST 403), FR-009 (unknown 404), 405 on PUT follow |
| `tests/integration/activityDiscovery.test.ts` | `activity discovery rejects invalid filters and returns retryable service failures` | 88–97 | FR-003/US1-AC7 (`q` > 100 -> 400; `date` + `topic` invalid -> 400 with field list), FR-010 (store errors -> 503) |
| `tests/integration/activityDiscovery.test.ts` | `catalog matches lowercase topics and either semester, keeps unlimited capacity open, and excludes cancellations` | 99–115 | US1/FR-001/002/009/SC-002 (2nd semester filter, `topic=a`, `capacity: null` -> `availableSeats: null`, cancelled excluded from catalog, cancelled-after-publish -> 200 anon detail, draft-cancelled -> 404) |
| `tests/integration/activityDiscovery.test.ts` | `published cancellation remains readable and lets an existing follower unfollow only` | 117–129 | FR-009/US2-AC8/US3-AC6 (cancelled detail 200, POST follow 409, POST registration 404, DELETE follow 200) |
| `tests/integration/activityDiscovery.test.ts` | `closed and hidden activities reject new follows; expired sessions cannot write` | 131–142 | FR-006/US3-AC6 (unfollow closed 200; POST follow closed 409, hidden 404; expired JWT 401) |
| `tests/integration/activityDiscovery.test.ts` | `activity catalog is paged: defaults, bounds, and a hasMore flag that needs no COUNT` | 144–154 | Pagination defaults (`page=1, limit=12`) and invalid `page`/`limit` 400 bounds |
| `tests/integration/activityDiscoveryPersistence.test.ts` | `PostgreSQL catalog, detail and Follow persist together` *(PG optional)* | 9–47 | `discovery_fold` Vietnamese search, 7 combined filters in PG, TZ date, faculty eligibility, `InvalidDiscoveryFilter`, `hybrid`/`online` sessions, announcements newest first, `eligibleEnrollmentYears`, unscored activity, idempotent `setFollow`, 0 `Registration` writes, `access_mode` CHECK `23514` |
| `tests/integration/activityDiscoveryPersistence.test.ts` | `Group 11 alignment migrates populated legacy values and is safe to rerun` *(PG optional)* | 49–127 | Migrations `032`/`033` + rerun, topic/year/schedule/scoring-semester conversions, nullable capacity, `ActivityEligibleYear` RLS & `app_runtime` privilege, cancelled detail & follow retention |
| `tests/integration/activityDiscoveryHttpPersistence.test.ts` | `HTTP routes reach PostgreSQL catalog, shared detail and Follow without registration writes` *(PG optional)* | 6–40 | End-to-end HTTP -> PG `ActivityDiscoveryRepository`: manager catalog, unknown `facultyId` 400, detail, follow/unfollow, manager 403, 0 registration writes |
| `tests/integration/activityFollowerNotifications.test.ts` | `UC-17 change, announcement and deadline producers publish one intent per current follower` | 6–18 | FR-013/SC-007 `publishFollowerUpdate` deduplication across `activity.changed`, `activity.announcement`, `activity.deadline` |
| `tests/integration/activityFollowerNotifications.test.ts` | `UC-17 handoff sends no batch after every student unfollows` | 20–25 | FR-013/SC-007 empty follower list skips `publish()` |
| `tests/integration/registration.test.ts` *(007 parts)* | `GET /activities/:id returns detail...` & `public detail is anonymous, and only a previously published cancellation remains readable` | 104–130 | FR-004/005/009 anonymous detail privacy, cancelled-after-publish 200 vs cancelled-draft 404 |
| `tests/unit/RegistrationService.test.ts` *(007 parts)* | `getActivity hides drafts...` & `year eligibility extends the existing faculty rule...` | 32–53 | FR-004/009 draft/cancelled hiding, 72h default deadline, legacy `eligibleYearFrom`/`eligibleYearThrough` |
| `tests/integration/activityPublic.test.ts` & `activityAttachmentsPublic.test.ts` | 8 tests + 5 tests *(overlap w/ Activity Management)* | — | `ActivityPublicRoute` (attachments download active; `GET /:activityId` shadowed in production by `RegistrationRoute`) |

### 2.2 Client Tests (`src/client/src/`)
| File | Test Name | Lines | Validates |
| --- | --- | ---: | --- |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `combines filters, clears them and shows an empty state` | 12–36 | FR-003, FR-010, FR-011 (axe), SC-006 (`More filters`, 7 filter inputs, empty state, Clear) |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `renders unlimited capacity and excludes cancelled activities from the catalog` | 37–46 | FR-001/002, SC-002 (`Unlimited`, no `Full`, cancelled hidden) |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `switches layouts and can hide activities with closed registration` | 47–60 | Grid/List toggle + `Hide closed registrations` checkbox |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `matches Vietnamese titles when accents are omitted` | 61–68 | FR-014, US1-AC6 accent-insensitive search |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `shows field feedback and retains valid selections after an invalid filter` | 69–79 | FR-003, US1-AC7 field error feedback while retaining `q` input |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `lets a student follow without registering and gives a manager a read-only catalog` | 80–95 | FR-001/006/007/008/013 follow persistence, 0 registrations, manager read-only |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `links a manager to the discovery detail without any three-dots menu` | 96–101 | Manager card links to `/manager/activity-discovery/:id` |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `shows one page of activities and loads the next on request` | 102–112 | `DISCOVERY_PAGE_SIZE=12` & `Load more activities` pagination |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `registers from the overview card and shows the resulting status` | 113–121 | Quick registration dialog from card + `Confirmed` badge |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `shows a schedule conflict from the overview and registers only after acknowledgement` | 122–133 | Quick-register `SCHEDULE_CONFLICT` warning + `Register anyway` |
| `features/activity-discovery/ActivityDiscoveryView.test.tsx` | `Shared activity detail` (3 tests) | 137–169 | Student detail + Follow, manager detail + `Edit` link, cancelled-after-publish unfollow-only |
| `features/registrations/components/registration-flows.test.tsx` | `shows public activity detail anonymously and the unavailable fallback when requested` | 127–136 | Anonymous detail privacy + `unavailableFallback` empty state |
| `mocks/handlers/registrations.test.ts` | `opens every homepage demo card and allows a student to act on its detail` | 44–53 | Anonymous detail for `act-001`..`act-005` + follow/register |
| `libs/semester.test.ts`, `libs/backend-path.test.ts`, `ManagerActivityTabs.test.tsx`, `SideNav.test.tsx` | Supporting 007 integration tests | — | Quarter formatting, `/api/backend` proxy allowlist, manager tabs & sidebar nav |

---

## 3. Refinements Made to Existing Tests

1. **`src/server/tests/integration/activityDiscovery.test.ts`**:
   - Upgraded fake `store.list` to respect `paging` (`offset`, `limit`) so pagination slicing and `hasMore: true` / `false` are actually exercised (previously ignored the 4th `paging` argument).
   - Updated fake `store.list` to return `isFollowed: null` for non-student callers (matching repository contract) and throw `InvalidDiscoveryFilter` for unknown `facultyId`.
   - Clarified test descriptions and added `administrator` role fixture to `FakeIdentityStore`.
2. **`src/server/tests/integration/activityDiscoveryPersistence.test.ts`**:
   - Removed duplicate `ALTER TABLE "ActivitySchedule"` statement at line 69.
   - Added online-session `location IS NULL` + `access_mode = 'online'` migration check and documented known `dev` defects at the `AuditLog` fixture and `service.follow` assertion.
3. **`src/client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx`**:
   - Strengthened `combines filters...` and `matches Vietnamese titles...` to verify non-matching cards (`Hackathon Night`, `Green Campus Cleanup`) are excluded from the DOM.
   - Replaced fragile `.querySelector('button:last-child')` in quick-register confirmation with accessible `within(dialog).getByRole('button', { name: 'Register' })`.
4. **`src/client/src/features/registrations/components/registration-flows.test.tsx`**:
   - Properly `unmount()`-ed the anonymous public detail render before mounting the `unavailableFallback` render and asserted `Follow activity` and `My registration` are omitted for anonymous viewers.

---

## 4. Additional Test Cases Added Against Current `dev`

1. **`src/server/tests/unit/validateActivityDiscoveryQuery.test.ts`** *(NEW)*:
   - Covers empty query defaults, trimming, length limits (`q` 100/101, filter 80/81), whitespace-only & non-string/array inputs, leap-year/invalid calendar dates (`2028-02-29` vs `2026-02-29`/`2026-02-30`), `topic` & `registrationStatus` enum validation, `facultyId` & `scoreCriterionId` regex/length bounds, `page` & `limit` bounds, and multi-field error accumulation.
2. **`src/server/tests/unit/ActivityDiscoveryService.test.ts`** *(NEW)*:
   - Covers `follow()` (`ok`, `closed`, `not_found`), `unfollow()`, `followerIds()`, and `publishFollowerUpdate()` (deduplication, empty follower short-circuit, publisher error propagation).
3. **`src/server/tests/unit/RegistrationService.test.ts`** *(extended)*:
   - Added unit cases for canonical `eligibleYears: number[]` (matching, non-matching, empty = all years), `capacity: null` (unlimited seats, `availableSeats: null`, never `full`), and `status: 'cancelled'` with `wasPublished: true` vs `false`.
4. **`src/server/tests/integration/activityDiscovery.test.ts`** *(extended)*:
   - Added `GET /api/v1/activities/landing` coverage (`act-*` priority, fallback, missing-date exclusion, 2+3 slicing, `full` -> `closed`, image mapping, `503` on store failure, `405` on `POST`).
   - Added real multi-item pagination (`hasMore: true` on page 1, `hasMore: false` on last page), `InvalidDiscoveryFilter` -> `400 UNKNOWN_FILTER_VALUE`, manager/admin/anonymous RBAC & privacy matrix, invalid Bearer token -> `401`, malformed `activityId` on follow -> `404`, and `503` on follow/unfollow/`/me/followed` failures.
5. **`src/client/src/features/activity-discovery/service.test.ts`** *(NEW)*:
   - Verifies `listActivities` query serialization, `AbortSignal` forwarding, `hasMore` fallback, and `setActivityFollow` URL encoding (`POST`/`DELETE`).
6. **`src/client/src/mocks/handlers/activity-discovery.test.ts`** *(NEW)*:
   - Verifies MSW `/activities`, `/activities/me/followed`, and `/activities/:id/follow` auth/RBAC, all 7 filters, invalid filter `400`s, pagination, student isolation, and `409`/`404` error responses.
7. **`src/client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx`** *(extended)*:
   - Added catalog error + Retry & `401` session-expired recovery, `loadMore` failure status keeping page 1, follow error preservation (`401`/`409`/`500`) & closed-activity unfollow behavior, multi-session quick-register validation, waitlist registration (`Join waiting list?`), conflict `"Don't register"` dismissal, `hideClosed` empty state + clear reset, lifecycle tags (`Ongoing`/`Completed`), and shared `ActivityRegistrationView` FR-004 fields (`Show more`/`Show less`, `eligibleEnrollmentYears`, `minAttendedSessions`, `score`, `accessLink`, announcements, detail Retry, and detail follow errors).
8. **`src/client/src/features/registrations/mappers/registration.mapper.test.ts`** *(extended)*:
   - Added `mapActivityDetail` tests for 007 fields (`activityStatus`, `semesters`, `scoringSemester`, `topic`, `eligibleEnrollmentYears`, `minAttendedSessions`, `score`, `announcements`, `isFollowed`, session `accessMode`/`accessLink`, `capacity: null`).
9. **`src/client/src/features/calendar/lib/load-events.test.ts`** *(NEW)*:
   - Verifies `loadCalendarEvents` pagination across open activities (`OPEN_PAGES = 5`), deduplication against calendar entries, and graceful degradation when `listActivities` fails.
10. **`src/client/src/libs/route-access.test.ts`** *(extended)*:
    - Verifies anonymous public access to `/activities/ACT001` (`allow`, `noStore: false`) and role isolation on `/student/activities` and `/manager/activity-discovery`.

---

## 5. Observed `dev` Discrepancies & Defects (Not Modified on This Branch)

| Area | Location on `dev` | Observed Discrepancy / Defect |
| --- | --- | --- |
| `AuditLog` publish mismatch | `ManagerActivityRepository.ts:422` vs `ActivityDiscoveryRepository.ts:79,110,138` & `RegistrationRepository.ts:36` | Writer logs `('Activity', 'activity.publish')`, while Discovery/Registration query `('activity', 'publish')`. Real DB cancelled-after-publish activities therefore return `404` and vanish from `/me/followed` (masked by manual fixture in `activityDiscoveryPersistence.test.ts:101`). |
| Cancelled/ongoing follow status | `ActivityDiscoveryRepository.ts:24-27,91` & `ActivityDiscoveryService.ts:13-18` | `registration_state` ignores `a.status`, and `service.follow()` checks `registrationState === 'closed'` only, causing `POST /follow` on cancelled/ongoing/completed activities to return `404 not_found` instead of `409 closed` (codified in `activityDiscoveryPersistence.test.ts:109`). |
| Catalog card FR-002 omissions | `ActivityDiscoveryView.tsx:94-100` | Catalog cards omit registration deadline (`registrationClosesAt`) and score points (`score.basePoints`); `myRegistration` badge replaces `registrationState`. |
| Detail unlimited capacity omission | `ActivityRegistrationView.tsx:172` | Guards places card with `activity.capacity !== null`; `Facts` has no capacity row, so unlimited capacity (`null`) shows no `"Unlimited"` indicator on the detail page (FR-004). |
| Active filter overwrite on 400 | `ActivityDiscoveryView.tsx:58,72-81,87` | `submit()` updates `active` before validation completes; on `400`, `Active filters` displays the invalid filter, and `q`/`location`/`topic`/`registrationStatus` don't display server field errors. |
| Quick-register & Follow UX gaps | `ActivityDiscoveryView.tsx:65,99` & `ActivityRegistrationView.tsx:80-83,106` | Catalog "Join Waitlist" isn't disabled when `waitlistEnabled === false`; quick-register leaves card seat counts stale; `ActivityRegistrationView` displays raw lowercase topic, hardcodes `/student/activities` on non-fallback 404, and doesn't reset local state on `activityId` change. |
| Anonymous detail & dead routes | `RegistrationController.ts:29-31,89-112`, `ActivityDiscoveryController.ts:62-70`, `app.ts:442-450` | Anonymous `GET /activities/:id` passes literal `"undefined"` as `userId` and omits `descriptionDoc`/`files`; `ActivityDiscoveryController.get` and `ActivityPublicRoute` `GET /:activityId` are unmounted/shadowed in production (while `activityPublic.test.ts` tests the shadowed route via `preferInjectedPublicStore`). |
| Repository & validator quirks | `ActivityDiscoveryRepository.ts:83,88,150`, `validateActivityDiscoveryQuery.ts:18` | `get()` joins `"Registration"` instead of `"RegistrationSession"` (reporting activity-wide `confirmedCount` on each session); `q`/`location` LIKE patterns don't escape `%`/`_`; validator checks `length > max` before `trim()`. |
| UC-17 dead handoff | `ActivityDiscoveryService.ts:21-27` | `publishFollowerUpdate()` has no production callers (`ManagerActivityRepository` queries `"ActivityFollow"` directly). |
| MSW mock mismatches | `src/client/src/mocks/handlers/activity-discovery.ts:22,29,36-44`, `registrations.ts:344,362,367` | Catalog mock hardcodes `myRegistration: null` and `scoreCriterionId === '99'`; `/me/followed` doesn't exclude drafts or handle `capacity === null`; registration detail mock blocks `admin` with `403` and sets `eligible: false` instead of `null` for anon/manager. |
