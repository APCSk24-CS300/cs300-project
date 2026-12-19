# Contract: Activity Registration API (UC-10..UC-14)

Base path `/api/v1`. Every route needs `Authorization: Bearer <access token>` (401 otherwise).
Responses use the backend `ServiceResponse` envelope, as the University Services Hub does (API-GAP-HUB-01):

```json
{ "success": true, "statusCode": 200, "payload": { "message": "OK (OK)", "data": { } } }
```

Errors put a stable machine code in `payload.data.details[].code`; the message is for display only:

```json
{ "success": false, "statusCode": 409,
  "payload": { "message": "This activity is full (CONFLICT)",
               "data": { "details": [ { "field": "activity", "code": "ACTIVITY_FULL", "message": "This activity is full" } ] } } }
```

Check order on every route: method (405) → token (401) → permission (403) → content type for JSON bodies (415) → controller.

## Permissions

| Code | Granted to | Routes |
|---|---|---|
| `registration.create` (existing, id 1) | student | `/activities/*`, `/registrations/*` |
| `registration.review` (existing, id 2) | manager | `/manager/*`, plus assignment to the activity (`ActivityManage`) |

## Student routes

| Method | Path | Use case | Success |
|---|---|---|---|
| GET | `/activities/open` | UC-10 step 1 | 200 `ActivitySummary[]` |
| GET | `/activities/{activityId}` | UC-10 step 2 | 200 `ActivityDetail` |
| POST | `/activities/{activityId}/registrations` | UC-10, UC-13 | 201 `RegisterResult` |
| GET | `/registrations/me` | UC-12 | 200 `MyRegistration[]` |
| GET | `/registrations/{registrationId}` | UC-12 step 4 | 200 `MyRegistration` |
| POST | `/registrations/{registrationId}/cancel` | UC-11 | 200 `MyRegistration` (status `cancelled`) |
| DELETE | `/registrations/{registrationId}` | UC-13 A7 (leave waiting list) | 204 |

`POST /activities/{activityId}/registrations` body (all optional, `Content-Type: application/json`):

```json
{ "sessionIds": ["12", "13"], "joinWaitlist": false, "acknowledgeConflicts": false }
```

- `sessionIds`: required (≥ 1) when the activity has more than one session; ignored for single-session activities unless it names a session of another activity (then 400 `INVALID_SESSION`).
- `joinWaitlist`: when the activity is full and offers a waiting list, `true` records a Waitlisted entry; when a seat is free the student is Confirmed instead (UC-13 A5).
- `acknowledgeConflicts`: `true` after the student saw the `SCHEDULE_CONFLICT` warning and chose to continue (UC-10 A6).

## Manager routes

| Method | Path | Use case | Success |
|---|---|---|---|
| GET | `/manager/registrations/activities` | UC-14 step 1 | 200 `ManagedActivity[]` (assigned activities only) |
| GET | `/manager/activities/{activityId}/registrations?status=&facultyId=&enrollmentYear=&q=` | UC-14 steps 2–4 | 200 `ActivityRegistrationList` |
| POST | `/manager/registrations/{registrationId}/cancel` | UC-14 A10 | 200 `ManagerCancelResult` |

Manager cancel body: `{ "reason": "Student asked by email" }` (required, 1–500 characters after trimming).
`status` filter: `confirmed | waitlisted | cancelled`; `enrollmentYear`: 4-digit year; `q`: matches name, email or student id (case-insensitive, ≤ 100 chars).

## Schemas

```ts
type RegistrationStatus = "confirmed" | "waitlisted" | "cancelled" | "pending_approval" | "rejected";
type RegistrationState = "upcoming" | "open" | "closed" | "full";   // for the student, computed now

type ActivitySession = { id: string; startsAt: string; endsAt: string; location: string;
                         capacity: number | null; confirmedCount: number };

type ActivitySummary = {
  id: string; title: string; category: string; organization: string;
  startsAt: string | null; endsAt: string | null; location: string | null; sessionCount: number;
  capacity: number; confirmedCount: number; availableSeats: number;
  waitlistEnabled: boolean; waitlistCount: number;
  registrationOpensAt: string; registrationClosesAt: string; registrationState: RegistrationState;
  myRegistration: { id: string; status: RegistrationStatus; queuePosition: number | null } | null;
};

type ActivityDetail = ActivitySummary & {
  description: string | null; eligibilityNotes: string | null;
  eligibleFaculties: { id: string; name: string }[];      // empty = every faculty
  eligible: boolean;                                       // the caller's faculty may register
  sessions: ActivitySession[]; minSessionsRequired: number | null;
  cancellationDeadline: string | null; waitlistAvailable: boolean; // Join Waiting List may be offered now
};

type MyRegistration = {
  id: string; activityId: string; activityTitle: string; activityStatus: string;
  status: RegistrationStatus; attemptNumber: number;
  registeredAt: string; confirmedAt: string | null; waitlistedAt: string | null; queuePosition: number | null;
  sessions: { id: string; startsAt: string; endsAt: string; location: string }[];
  cancellationDeadline: string | null; canCancel: boolean; canLeaveWaitlist: boolean;
};

type RegisterResult = { registration: MyRegistration;
                        warnings: { code: "BELOW_MIN_SESSIONS" | "SCHEDULE_CONFLICT"; message: string }[] };

type ManagedActivity = { id: string; title: string; status: string; startsAt: string | null;
  capacity: number; confirmedCount: number; waitlistedCount: number; cancelledCount: number;
  waitlistEnabled: boolean; registrationOpensAt: string; registrationClosesAt: string };

type ManagerRegistration = { id: string; status: RegistrationStatus; attemptNumber: number;
  registeredAt: string; confirmedAt: string | null; queuePosition: number | null;
  student: { id: string; fullName: string; email: string; facultyId: string; facultyName: string; enrollmentYear: number };
  sessions: { id: string; startsAt: string; endsAt: string; location: string }[] };

type ActivityRegistrationList = { activity: ManagedActivity; items: ManagerRegistration[] };

type ManagerCancelResult = { registrationId: string; outcome: "cancelled" | "removed"; promotedCount: number };
```

Times are ISO-8601 strings with offset. Ids are strings.

## Error codes

| Status | `details[].code` | When |
|---|---|---|
| 400 | `INVALID_TYPE` | a body field or query parameter has the wrong type |
| 400 | `SESSION_REQUIRED` | multi-session activity and no `sessionIds` (UC-10 A11) |
| 400 | `INVALID_SESSION` | a selected session is not one of the activity's sessions (A13) |
| 400 | `REQUIRED` | manager cancel without `reason` |
| 400 | `TOO_LONG` | manager cancel `reason` longer than 500 characters |
| 403 | — | missing permission; another student's registration (UC-11 A4, UC-12 A5); activity not assigned to the manager (UC-14 A6) |
| 404 | — | unknown or hidden activity / registration, malformed id |
| 409 | `REGISTRATION_CLOSED` | outside the window or activity not published (A2) |
| 409 | `NOT_ELIGIBLE` | faculty not eligible, or caller has no student record (A3) |
| 409 | `ALREADY_REGISTERED` | active Confirmed / Waitlisted / Pending entry exists (A4) |
| 409 | `WAITLIST_AVAILABLE` | activity full, waiting list may be joined with `joinWaitlist: true` (A5) |
| 409 | `ACTIVITY_FULL` | activity full, no waiting list (A5, A8) |
| 409 | `SESSION_FULL` | a selected session is at its own capacity (A14); one entry per full session |
| 409 | `SCHEDULE_CONFLICT` | overlap with another Confirmed registration, not yet acknowledged (A6); one entry per overlap |
| 409 | `CANCELLATION_CLOSED` | cancellation deadline passed (UC-11 A2) |
| 409 | `INVALID_STATE` | registration is not in a state that allows the action (UC-11 A3) |
| 405 / 415 | — | wrong method / body not `application/json` |
| 503 | — | database unavailable; nothing is stored |
