---
description: Pages and features available to students for discovering activities, managing participation, and tracking training scores.
role: Student
---

# Student Pages

Routes live under `/student/*` (plus the shared pages in [common.md](./common.md)). Labels follow the sidebar in `libs/navigation.ts`.

## Dashboard

Route: `/student/dashboard` (UC-32).

- Overview cards for the selected period: upcoming sessions, registration states (confirmed, waitlisted, pending, cancelled, rejected) and the semester training-score summary, each linking to its page.
- Shortcuts to Activities, Calendar and the AI assistant, and the account details card.

## Activities

Routes: `/student/activities`, `/student/activities/[activityId]` (UC-04, UC-05, UC-10, UC-13).

- Browse, search and filter open activities, and follow an activity from its detail page.
- The detail page shows sessions, per-session seats, the registration window and the cancellation deadline, and lets an eligible student register for sessions. Capacity belongs to each session. A waiting list is offered only for single-session activities.

## My Registrations

Route: `/student/registrations` (UC-11, UC-12).

- Registered activities with their status. A student can cancel until the deadline (72 hours before the start by default, and never after the latest session ends).

## Participation History

Route: `/student/participation-history` (UC-23).

- Completed participation records by semester, with verification status, and a link to file a request about a record.

## Training Scores

Route: `/student/training-scores` (UC-24).

- Visible to accounts with the `score.read_own` permission. The sidebar shows it as "My Training Scores" and keeps a coming-soon placeholder otherwise.
- Shows the semester summary, the criteria, and the contributions behind each score.
- "DRS" is a legacy name for this area. Use "Training Scores" in the documents and the UI.

## Requests

Routes: `/student/requests`, `/student/requests/new`, `/student/requests/[id]` (UC-25, UC-26, UC-27).

- Recognition requests and appeals about a participation record or score, with evidence attachments.
- The list shows each request and its status. The detail page shows the review history and lets the student act on it, such as withdrawing it, while the status allows.

## Calendar

Route: `/student/calendar` (UC-15, UC-16).

- The student's registered activities by day or period, with filters and an iCalendar (`.ics`) export button.

## AI Student Assistant

Route: `/student/assistant` (UC-06).

- Chat with the assistant. It can search activities, read the student's registrations and training score, search policy and the handbook, show activities, and propose registrations for the student to confirm.
- Rate limits apply; after a limit or error message the student can ask again.

## University Services

Route: `/services` (every signed-in role; also linked from the role navigation and the landing page).

- Shows the active university service links (Moodle, Student Portal, Tuition Payment, ...) in the order administrators set, each with its name and description.
- Selecting a card opens the service in a new tab (`noopener noreferrer`); myHCMUS does not share data with it (BR-NOT-06).
- States: loading skeleton, empty state when no link is configured (UC-07 A1), retryable error when loading fails (UC-07 A4).
- Data: `GET /api/v1/hub/services` through the frontend's `/api/backend` forwarder. Administrators manage the links at `/admin/services`.
- Spec: `src/specs/004-university-service-hub/`.

