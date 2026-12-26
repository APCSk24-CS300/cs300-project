# Data Model: Calendar Management

## CalendarEntry

Derived read-only view assembled from registrations, followed activities, and schedules.

| Field | Type | Source/Rule |
|---|---|---|
| `id` | string | Stable event identity derived from registration/session or follow/activity schedule |
| `activityId` | string | Source activity |
| `activityTitle` | string | Current activity title |
| `status` | enum | `Confirmed`, `Waitlisted`, `Followed` |
| `entryType` | enum | `SelectedSession`, `ParticipationWindow` |
| `startsAt` | date-time | ISO 8601 instant |
| `endsAt` | date-time | ISO 8601 instant |
| `location` | string or null | Campus/room for offline or hybrid entries |
| `accessMode` | enum or null | `online`, `offline`, `hybrid` |
| `accessLink` | string or null | Online or hybrid access |
| `conflict` | boolean | True only when overlapping another Confirmed entry |

## Eligibility Rules

- Confirmed registration: calendar eligible and export eligible.
- Waitlisted registration: calendar eligible only if permitted by UC-15; excluded from export and conflict detection.
- Any activity currently followed by the student with an available schedule is calendar eligible with Followed status, whether or not the student has a registration; cancelled or unavailable schedules are excluded. Followed entries are excluded from export and conflict detection.
- Cancelled registration: excluded.
- Unavailable, deleted, or stale schedule: excluded.
- For Confirmed entries with selected sessions, expose only selected schedules.
- For older registrations without selected-session rows, the registration repository currently treats the activity's sessions as booked; the calendar read must use the same compatibility rule or state the contract gap.
- Confirmed flexible participation windows are stored in `RegistrationParticipationWindow`, keyed to their registration, with their own start/end and optional location/access details. Multiple windows may belong to one registration.
- If a Confirmed registration has participation-window rows, expose those as `ParticipationWindow` entries instead of falling back to its activity schedules; this prevents duplicate representations of the same registration.
- Waitlisted registrations do not contribute participation-window entries.

## ConflictPair

A pair of Confirmed `CalendarEntry` values overlaps when:

`entryA.startsAt < entryB.endsAt && entryB.startsAt < entryA.endsAt`

Multi-day entries use the complete range. Adjacent intervals do not conflict.

## ExportFile

Derived iCalendar document; not persisted.

| Field | Rule |
|---|---|
| `BEGIN:VCALENDAR` | Required iCalendar wrapper |
| Events | One `VEVENT` per eligible Confirmed session/window |
| UID | Stable unique event identity |
| DTSTART/DTEND | Start/end instant serialized as UTC timestamps with the `Z` suffix, preserving the Vietnam-time schedule instants |
| SUMMARY | Activity title |
| LOCATION | Location or online access; online-only uses access link |
| Description | Optional access/location detail; must not leak private data |
| Calendar with zero events | Valid empty iCalendar document |

## State Transitions

- Load: `Idle -> Loading -> Success | Empty | Error`
- Export: `Idle -> Generating -> Downloaded | EmptyDownloaded | RetryableError`
- Calendar viewing/export never writes activity, registration, session, follow, or external-calendar state.
