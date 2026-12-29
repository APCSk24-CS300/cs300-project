# Activity Discovery data model

The Activity Management schema in Functional Group 11 is the canonical shared schema. Its relevant fields are reconciled by `db/activity_discovery_schema.sql` and ordered Supabase migrations; Discovery does not keep duplicate representations.

## Entities and relationships

| Entity | Canonical fields / relationship | Discovery behavior |
|---|---|---|
| Activity | `activity_id`, title, description, organization, nullable category/semester/registration fields for drafts, `second_semester_id`, `scoring_semester_id`, lowercase `topic` (`a`, `b`, `neither`), nullable `capacity`, `min_attended_sessions`, lifecycle status | Visible catalog excludes draft/cancelled. Published, ongoing, completed and previously published cancelled records may be read in detail. `capacity = NULL` means unlimited. |
| Semester | `semester_id`, name/academic term, date bounds | An activity has one or two consecutive semesters and a scoring semester; detail returns all three roles without conflating them. |
| ActivitySchedule | activity, start/end, nullable `location`, `access_mode` (`online`, `offline`, `hybrid`), nullable `access_link`, optional nullable session capacity | Detail displays physical location and/or online link. A missing location is valid for online access. Session capacity is separate from activity capacity. |
| ActivityEligibility | unique activity/faculty relation | Empty relation means all faculties. |
| ActivityEligibleYear | activity + `enrollment_year`, unique pair, positive year | Empty relation means all enrollment years; eligibility is a discrete set, not a year-of-study range. |
| ActivityScore / ScoringPolicyVersion / ScoreCriterion | activity + policy + criterion and base points | No score row means no score is shown. Filter by criterion uses the active activity score relation. |
| ActivityAnnouncement | activity, author, title, body, publication time | Only published announcements are returned, newest publication first. |
| ActivityFollow | unique student/activity pair, followed time | No registration/seat effect. Existing followers can remove a follow after closure or cancellation. |
| Registration | activity + student + status | Read-only counts and the authenticated caller's own current entry. Never returned as another user's data. |
| AuditLog | entity type/id, action, before/after and time | `activity` + `publish` records establish that a later cancelled activity was previously public. |
| Notification / NotificationDelivery | recipient, activity/announcement, type, message and delivery state | UC-17 owns delivery; Discovery supplies current follower IDs to its existing producer seam. |

## API view rules

- API topic values are lowercase to match the canonical database enum.
- Capacity and available seats are nullable; a null capacity never yields `full`.
- Activity detail includes `activityStatus`, `semesters[]`, `scoringSemester`, `eligibleEnrollmentYears[]`, `minAttendedSessions`, and sessions with nullable `location`, `accessMode`, `accessLink`, and capacity.
- Anonymous detail has `myRegistration: null` and `isFollowed: null`; Student detail may include only the Student's own values. Manager detail does not expose student-specific state.
- A canceled activity appears in detail only when an `AuditLog` publish event exists; it is never registrable or newly followable. A previous follower can Unfollow.
- Unknown, unpublished, and cancelled-before-publication activities return the detail unavailable response. The web route renders the unavailable message without a framework 404 page.

## Deploy and runtime access

The deploy baseline (`20261130074049` through `20261201000000`) is applied first. Activity Registration and Discovery migrations follow; `20261202103300_activity_eligible_year_runtime_access.sql` grants the `app_runtime` role access to `ActivityEligibleYear` and enables its RLS policy because the baseline runtime grant predates this table.

## Migration rules

- Convert legacy Discovery topic values `A`/`B` to `a`/`b` and replace the conflicting uppercase check constraint.
- Convert complete legacy year ranges to `ActivityEligibleYear` rows; fail clearly for a one-sided/unbounded range because it cannot be represented as a finite enrollment-year set.
- Copy `ActivitySchedule.format` to `access_mode`, `online_access_url` to `access_link`, and campus/room/location into the canonical nullable `location`. Fail rather than overwrite if legacy and canonical fields both contain conflicting values.
- Copy `min_sessions_required` to `min_attended_sessions`; fail on conflicting non-null values, then remove the duplicate column.
- Backfill `scoring_semester_id` to the original `semester_id` for existing activities and preserve valid cancellation deadlines and follow/announcement/registration rows.
- Drop legacy Discovery-only columns and checks only after their data is migrated. The script is idempotent and transaction-wrapped.

## State and validation

- Catalog statuses are published, ongoing and completed. Cancelled activities are never returned as registrable; previously published cancelled activities remain available through direct detail only.
- New Follow requires a Student, published accessible activity and open registration. Unfollow is idempotent and allowed for an existing follow after closure or cancellation.
- Filters combine with AND; invalid dates, faculty IDs, topic, score criterion or registration status return a field-specific error.
- Search ignores Vietnamese diacritics but displays the source title/organization unchanged.
- Activity Management validates semester consecutiveness, scoring semester membership, location/access combinations, minimum attended sessions and activity/session capacity. Discovery reads those authoritative results rather than revalidating writes.
