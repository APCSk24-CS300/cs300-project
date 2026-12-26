---
description: Pages and features available to managers for managing activities, registrations, attendance, participation results, and appeals.
role: Manager
---

# Manager Pages

The role code is `manager` (the use cases call the actor "Activity Manager"). Routes live under `/manager/*`; shared pages are in [common.md](./common.md). The sidebar is defined in `libs/navigation.ts`.

## Dashboard

Route: `/manager/dashboard` (UC-32).

- Overview cards for the manager's activities: activity count, upcoming activities and registration states (confirmed, waitlisted, cancelled), with shortcuts to the pages below.

## Activity Management

Routes: `/manager/activities`, `/manager/activities/new`, `/manager/activities/import`, `/manager/activities/[activityId]` (UC-18, UC-19).

- List, create, edit, publish and cancel activities, and import activities in bulk. Each activity has one or more sessions, and capacity is set per session.
- Announcements are managed in an Announcements tab on the activity detail page (UC-19).

## Activity Discovery

Routes: `/manager/activity-discovery`, `/manager/activity-discovery/[activityId]` (UC-04).

- Search and filter activities in the discovery view (the same discovery feature students use).

## Registration Management

Route: `/manager/registrations` (UC-14).

- View the registrations of the manager's activities, filter them, export the list as CSV or PDF, and cancel a registration. There is no approve or reject step: students are registered automatically, and a waitlisted student is promoted when a seat is freed.
- Editing or moving a registration is not available.

## Attendance and Results

Routes: `/manager/attendance-result`, `/manager/attendance-result/[activityId]`, `/manager/attendance-result/[activityId]/sessions/[sessionId]` (UC-21).

- Record attendance per session, review the proposed results, and publish versions of the results. Verification is due 120 hours after completion, with a reminder and overdue notices.

## Non-Activity Training Scores

Route: `/manager/non-activity-training-scores` (UC-22).

- Shown in the sidebar only for managers with the `score.submit` permission. Manage the training-score evidence that does not come from activities.

## Appeals

Routes: `/manager/appeals`, `/manager/appeals/[id]`, `/manager/appeals/windows` (UC-28).

- Review and resolve the requests and appeals students file, and set the appeal windows.

## Reports

Route: `/manager/reports` (UC-20).

- Activity statistics and reports for the manager's activities.
