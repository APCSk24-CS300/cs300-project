# Activity Discovery data model

Source tables are in `src/db/schema.sql`; the Activity Registration branch adds its session capacity, waitlist, cancellation deadline, and minimum sessions fields. Discovery extends them additively.

| Entity | Existing fields and relationships | Discovery use / addition |
|---|---|---|
| Activity | `activity_id`, title, description, category, organization, semester, capacity, registration window, status | Catalog visibility; add topic A/B/Neither and year eligibility bounds if absent. Keep registration status derived from time/capacity. |
| ActivitySchedule | activity, start/end, location | Detail schedule; add format (online/offline/hybrid), campus, room, access link when absent. Existing `location` remains readable. |
| ActivityEligibility | activity + faculty unique pair | Faculty restrictions; empty set means all faculties. Year bounds belong to Activity until a richer eligibility model is needed. |
| ActivityScore / ScoringPolicyVersion / ScoreCriterion | activity + score policy + base points | Display score and filter by criterion. No score row means no score is advertised. |
| Semester | term name, start/end | Associated semester and date filter context. |
| ActivityAnnouncement | activity, author, title, body, published time | Published detail updates, ordered by publication time. |
| ActivityFollow | student + activity unique pair, followed time | Idempotent Follow/Unfollow; does not alter Registration or capacity. Existing follow can be removed after activity closes. |
| Notification / NotificationDelivery | recipient, activity/announcement, type, message; delivery state | UC-17 consumes active followers for later relevant changes and deadlines; delivery remains outside Discovery. |
| Registration | activity + student + status | Read-only counts/current student status for the shared detail; only Registration feature mutates it. |

## Validation and state rules

- Catalog/detail include currently visible activity statuses. Hidden/cancelled records return unavailable rather than registration controls.
- New Follow requires a student, a visible published activity, and an unclosed registration window. Duplicate Follow is unchanged; Unfollow is idempotent.
- Filters combine with AND; invalid date, faculty, topic, score, or status values yield field-specific feedback while valid filters remain selected.
- Search ignores Vietnamese diacritics for matching and preserves original text for display.
- Optional score/announcement/location details are represented explicitly. An absent score is never shown as zero.
- Additive migration defaults preserve existing activities and do not redefine Registration's columns or behavior. New session format/access fields validate applicable combinations for online, offline, and hybrid sessions.
