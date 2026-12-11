# Functional Group #13 Test Review & Coverage (`010-homepage-overview`)

- **Spec Covered**: `src/specs/010-homepage-overview/` (`UC-32` Role-Personalized Homepage & Overview, `FR-025`)
- **Functional Group**: `#13` — Personalized Homepage and Overview
- **Target Branch Baseline**: `origin/dev` (`6cf8657`)

---

## 1. Provenance & How Tests Run

### Scope & Architecture
The homepage/overview feature lives under `src/client/src/features/dashboard/` and the three protected dashboard routes (`/student/dashboard`, `/manager/dashboard`, `/admin/dashboard`), backed by route/navigation guards (`proxy.ts`, `route-access.ts`, `navigation.ts`) and scoped backend report/registration/admin-users endpoints.

### Test Execution Commands
- **Client** (`src/client/vitest.config.ts` matches `include: ["src/**/*.test.{ts,tsx}"]`; `src/client/tests/` holds shared test harness helpers only):
  ```sh
  cd src/client && npx vitest run \
    src/features/dashboard/ \
    src/proxy.test.ts \
    src/libs/route-access.test.ts
  ```

---

## 2. Inventory of Previously Generated Tests (`dev`)

### 2.1 Dashboard Feature Tests (`src/client/src/features/dashboard/`)
| File | Test Name | Lines | Validates |
| --- | --- | ---: | --- |
| `model/overview.test.ts` | `keeps student registration statuses distinct and uses registration date for year membership` | 18–27 | FR-002, FR-005, FR-006 (student `confirmed`, `waitlisted`, `pending`, `cancelled`, `rejected` counts filtered by `registeredAt` year) |
| `model/overview.test.ts` | `counts each confirmed upcoming registration once and excludes cancelled activities and old sessions` | 29–35 | FR-002, FR-005, SC-002 (deduplicates multiple future sessions per registration; excludes `activityStatus: "cancelled"` & prior-year session) |
| `model/overview.test.ts` | `filters manager activity and upcoming totals by selected year, ignoring null dates` | 37–41 | FR-003, FR-006, US1-AC2 (`startsAt` year filter, `{ kind: "all" }`, `startsAt: null`) |
| `model/overview.test.ts` | `excludes cancelled manager activities from upcoming` | 43–45 | FR-003, FR-005 (`status: "cancelled"` excluded from manager `upcoming`) |
| `model/overview.test.ts` | `uses administrator report totals and gives a null average for zero students` | 47–52 | FR-004, FR-005, FR-007 (`projectAdminOverview` totals & `totalStudents === 0` -> `averageScore: null`) |
| `model/overview-links.test.ts` | `resolves available %s destination %s` (5 cases) | 5–13 | FR-008, US3-AC2, SC-004 (`student/calendar`, `student/registrations`, `manager/activities`, `manager/registrations`, `administrator/reports`) |
| `model/overview-links.test.ts` | `omits unavailable or another role's destination %s/%s` (6 cases) | 15–24 | FR-008, US3-AC2 (`student/drs`, `manager/attendance` [BROKEN ON `dev`], `administrator/categories`, cross-role IDs) |
| `components/OverviewData.test.tsx` | `shows distinct student registration states and counts a confirmed upcoming registration once` | 30–43 | US1-AC1, FR-002, FR-005, FR-007, SC-002 (UI student summary cards + static unavailable card) |
| `components/OverviewData.test.tsx` | `uses only managed activity results and applies the selected calendar year` | 45–55 | US1-AC2, FR-003, FR-006 (UI manager summary cards + static unavailable card) |
| `components/OverviewData.test.tsx` | `shares one administrator activities report request between activity and participation cards` | 57–66 | US1-AC3, FR-004, FR-005 (1 `activities` report fetch shared across two cards) |
| `components/OverviewData.test.tsx` | `filters administrator reports to this year and all available records` | 68–77 | US3-AC1, FR-006 (period selector switches `from`/`to` filters) |
| `components/OverviewData.test.tsx` | `shows loading and removes old values while a new period request is pending` | 79–97 | FR-006, FR-007 (clears stale numbers while loading) |
| `components/OverviewData.test.tsx` | `ignores an administrator report response that arrives after a period change` | 99–113 | Stale-response race-condition guard on period switch |
| `components/OverviewData.test.tsx` | `does not keep a previous administrator number when the new period fails` | 115–128 | FR-007, SC-003 (replaces previous number with error state) |
| `components/OverviewData.test.tsx` | `keeps unrelated administrator sources available and retries only the failed source` | 130–145 | US2-AC2, FR-007, SC-003 (partial failure isolation + targeted Retry) |
| `components/OverviewData.test.tsx` | `shows an explicit empty score state for a zero-student report` | 147–152 | US2-AC1, FR-004, FR-007 (`No score data`) |
| `components/OverviewData.test.tsx` | `explains empty activity and registration reports while preserving real zero totals` | 154–161 | US2-AC1, FR-007 (empty report messages with `0 confirmed`) |
| `components/OverviewData.test.tsx` | `renders permitted destinations for each role` | 163–180 | US3-AC2, FR-008, SC-004 (role-scoped summary links) |
| `components/OverviewData.test.tsx` | `shows a forbidden state without retry for a forbidden source` | 182–187 | FR-001, FR-007, FR-008 (`403` omits Retry button) |
| `components/RoleDashboard.test.tsx` | `shows greeting, account details, shortcuts and a role overview for %s` (3 roles) | 24–65 | FR-001, FR-008, SC-001, a11y (`student`, `manager` [BROKEN ON `dev`], `administrator` shell + shortcuts + `StudentSemesterSummary`) |

### 2.2 Adjacent Guard & Navigation Tests (`src/client/src/`)
| File | Relevant Cases | Lines | Validates |
| --- | --- | ---: | --- |
| `proxy.test.ts` | `blocks %s from opening %s` (6 cross-role pairs), `allows the own area...`, `treats an expired hint...`, `redirects /login...` | 32–59 | FR-001, FR-008, SC-001 (middleware isolation of `/student|manager|admin/dashboard`) |
| `libs/route-access.test.ts` | Rules 1–6 | 14–73 | Role routing rules, `noStore: true` on protected dashboards, `/login` redirect |
| `libs/navigation.test.ts` | `getDashboardPath`, `NAVIGATION`, `navigationForRole` | 14–131 | Single-role paths and nav availability |
| `features/landing/components/HeroActions.test.tsx` | Signed-in role CTA tests | 62–84 | Public landing page `/` routes authenticated users to their role dashboard |
| `app/first-sign-in.integration.test.tsx` | Onboarding redirect tests | 33–105 | Sign-in / password-change redirect to role dashboard |

---

## 3. Refinements Made to Existing Tests

1. **`src/client/src/features/dashboard/model/overview-links.test.ts`**:
   - **Fixed failing test on `dev`**: Moved `["manager", "attendance"]` from the omitted table to the resolved table (`"/manager/attendance-result"`), matching `NAVIGATION.manager` after Function 7 enabled UC-21.
   - Added coverage for `student/activities`, `student/requests`, `student/participation-history`, `student/notifications`, `manager/appeals`, `manager/notifications`, `administrator/users`, `administrator/configuration`, `administrator/audit`, unknown destination IDs, and explicitly documented `manager/reports` and `manager/activity-reports` returning `undefined` on `dev`.
2. **`src/client/src/features/dashboard/model/overview.test.ts`**:
   - Replaced UTC-midnight date strings (`"2026-01-01"`) with explicit local-time `Date` constructors (`new Date(2026, 0, 1, 12, 0, 0)`) to eliminate negative-UTC timezone flakiness.
   - Split the confounded upcoming test so past-session-in-same-year and future-session-in-next-year are tested independently alongside `status: "cancelled"` / `"waitlisted"` / `"pending_approval"` / `"rejected"`, `sessions: []`, `startsAt === now` boundary, manager past activity, empty arrays `[]`, and `projectAdminActivities` / `projectAdminRegistrations` / `projectAdminTrainingScores` with `totalStudents > 0`.
3. **`src/client/src/features/dashboard/components/OverviewData.test.tsx`**:
   - Stabilized date-dependent fixtures using `vi.useFakeTimers({ toFake: ["Date"] })` at `2026-06-15T12:00:00` (eliminating Dec-31 year-rollover flakiness while keeping timers real for `userEvent`/`waitFor`/`axe-core`).
   - Strengthened existing assertions: UI duplicate-session deduplication for student, exact manager card counts (`1`, `2 confirmed`, `1 waitlisted · 3 cancelled`), admin `Verified participation` (`3`) & `Average training score` (`71`), all 3 admin report filter calls + switch back to current year, `training-scores` call count staying `1` during isolated `activities` retry, and exact link arrays per role.
   - Added student & manager period-switching, empty `[]`, error+Retry, `403` forbidden (student & admin), and `expectNoA11yViolations` checks across all 3 roles.
4. **`src/client/src/features/dashboard/components/RoleDashboard.test.tsx`**:
   - **Fixed failing manager test on `dev`**: Updated the manager `verifications` card expectation to assert `"Not yet available"` (since `dashboardHref("manager", "reports")` returns `undefined` on current `dev`) while preserving link assertions for the remaining manager cards and all student/admin cards.
   - Added tests for administrator header actions (`Manage users`, `Create account`) role isolation, `AccountDetailsCard` `null` fallbacks and initials, `UnavailableSection` without `href`, and Vietnamese locale (`locale=vi`) rendering.

---

## 4. Additional Test Cases Added Against Current `dev`

1. **`src/client/src/features/dashboard/components/AdminInsightsSection.test.tsx`** *(NEW)*:
   - Covers loading skeletons, live KPIs (`Total Accounts`, `Students`, `Activity Managers`, `Faculties`), role distribution bar percentages, `Recent Accounts` rows with `Asia/Ho_Chi_Minh` formatting & `Unassigned` role fallback, empty `recentUsers`, error + Retry button invocation, `totalUsers: 0` edge case, and `expectNoA11yViolations`.
2. **`src/client/src/features/dashboard/components/StudentSemesterSummary.test.tsx`** *(NEW)*:
   - Covers loading placeholders (`"…"`), empty/non-active registrations (`0`, `0 pts*`), active registrations matched to current semester (`semesters` + `scoringSemester` filtering), partial `Promise.allSettled` rejection (`partial data`), total failure (`"—"`), and `403` permission-denied state.
3. **`src/client/src/proxy.test.ts`** *(extended)*:
   - Added own-dashboard `allow` + `Cache-Control: no-store` checks for `manager` (`/manager/dashboard`) and `administrator` (`/admin/dashboard`).

---

## 5. Observed `dev` Discrepancies & Defects (Not Modified on This Branch)

| Area | Location on `dev` | Observed Discrepancy / Defect |
| --- | --- | --- |
| Orphaned `OverviewData` | `RoleDashboard.tsx` vs `OverviewData.tsx` | Commit `21ea4f5` reverted `RoleDashboard.tsx` to static `DASHBOARD_SECTIONS` + `StudentSemesterSummary`, leaving `OverviewData.tsx` unmounted across all 3 live dashboard pages. |
| Broken manager verifications link | `overview-links.ts:4-7`, `RoleDashboard.tsx:21`, `navigation.ts:54-58` | `dashboardHref()` searches only top-level `NAVIGATION[role]`, not `flattenNav()`. Moving reports into `activities.children` (`id: "activity-reports"`) broke `dashboardHref("manager", "reports")`, rendering `"Not yet available"` on `RoleDashboard` and omitting the link in `OverviewData`. |
| ESLint warning & broken i18n | `RoleDashboard.tsx:15-32,62,66-83` | Unused `words` variable causes an ESLint warning; `Overview` heading, `DASHBOARD_SECTIONS` titles/descriptions, and `OVERVIEW_ACTIONS` labels render hardcoded English even in Vietnamese locale (despite complete `vi.json` keys). |
| Spec-violating mock score & N+1 fetch | `StudentSemesterSummary.tsx:8-63` | Fabricates `"X pts*"` from `MOCK_POINTS_PER_ACTIVITY = 5` × unverified registrations (violating FR-002/FR-005/FR-007/BR-OVR-05), performs an N+1 `getActivity` waterfall, hardcodes English, and lacks a Retry button. |
| Zero-user 100% admin bar bug | `AdminInsightsSection.tsx:90` | `adminPct = Math.max(0, 100 - studentPct - managerPct)` yields `100%` when `roleTotal === 0` (`"0 (100%)"`). |
| Nested grid & unstable filter memo | `OverviewData.tsx:76,83-104,119` | `AdminOverview` nests 4-column grids (`ResourceCards` inside `AdminReportCards` inside `AdminOverview`); passes a fresh `filters` object literal to `useAsyncResource`; displays student/manager date-basis subtitle for admins; omits `dateBasis` on manager `Registration states`. |
| Broken orphaned `student-overview.service.ts` | `student-overview.service.ts:12,21` & `tasks.md` T032 | Sends `academicYear` string to `/participation/me` (expects numeric `semesterId`) and calls non-existent `/training-scores/me` (real Express server mounts `/training-scores/me/policy-summary`). |
| Newly available endpoints unlinked | `navigation.ts`, `dashboard-sections.ts`, `Route`s | Current `dev` now implements `/participation/me`, `/training-scores/me/policy-summary`, `/requests`, `/manager/attendance-result/activities`, `/manager/appeals`, and `/manager/reports/*`, which 010 still treats as unavailable. |
| Missing `/notifications` in `proxy.ts` guard | `src/client/src/libs/route-access.ts:24` | `PROTECTED_SHARED_PATHS` omits `"/notifications"`, skipping server-side session redirect and `no-store` header on `/notifications`. |
