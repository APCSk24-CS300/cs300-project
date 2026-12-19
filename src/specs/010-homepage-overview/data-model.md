# Data Model: Homepage Overview

The feature adds no persisted entity. It derives read-only projections from current service models.

| Source entity | Relevant fields | Relationship and rule |
|---|---|---|
| Account | `role`, identity and manager scope | Exactly one of student, manager or administrator selects the view. Soudorce APIs enforce scope. |
| MyRegistration | `id`, `activityId`, `status`, `activityStatus`, `registeredAt`, `sessions[]` | Belongs to signed-in student. Count states separately. Upcoming requires `status === confirmed`, activity not cancelled, and a future selected session in the selected period. |
| SelectedSession | `id`, `startsAt`, `endsAt` | Attached to a registration. Use `startsAt` for upcoming year membership; count a registration once. |
| ManagedActivity | `id`, `status`, `startsAt`, `confirmedCount`, `waitlistedCount`, `cancelledCount` | Source returns manager-scoped records. Count each activity once; statuses stay distinct. Null `startsAt` is excluded from a selected year. |
| ActivityReport | `totals.activities`, `totals.verifiedParticipations` | Administrator report filtered and permission-checked by API. Verified participation differs from registration. |
| RegistrationReport | `totals.confirmed`, `totals.waitlisted`, `totals.cancelled` | Administrator report. Never sum these as a confirmed figure. |
| TrainingScoreReport | `semesterId`, `totalStudents`, `averageScore`, `distribution[]` | Administrator report. Zero students is an empty state; never derive awarded score from unverified attendance. |

## Derived state

`OverviewPeriod = { kind: "year", year: number } | { kind: "all" }`. Year is a valid integer from the selector. A source state is loading, success, error, forbidden or unavailable. Success can have a real zero; error/unavailable cannot substitute zero. Retry applies to failed fetches. Static unavailable sections wait for an authoritative source.

## Transitions

Loading → success/error/forbidden. Retry or period change → loading → new result. The destination handles a removed linked item with existing unavailable/not-found feedback; the route guard remains active on direct navigation.
