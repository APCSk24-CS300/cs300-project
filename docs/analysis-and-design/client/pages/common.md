---
description: Common pages and features accessible to users regardless of their role.
role: Guest, Student, Manager, Administrator
---

# Common Pages

Routes are those of the Next.js App Router in `src/client/src/app`. Public pages live in the `(public)` group, signed-in pages in the `(protected)` group. Route guards (`libs/route-access.ts`, `proxy.ts`) are cosmetic; the API enforces access by permission.

## Landing Page

Route: `/` (public).

- Introduction, highlights, a preview of open activities, and the university service links. The preview uses `GET /api/v1/activities/landing`, which the contract is being updated to include.
- Entry points to the Login page, the Help pages and a public activity detail page.
- A signed-in user who opens `/login` is redirected to their dashboard (or to Change Password when a change is pending).

## Public Activity Detail

Route: `/activities/[activityId]` (public).

- Public activity information linked from the landing page (same activity view as the student page, with a back link to `/`). Student actions such as registering stay session-gated.

## Login Page

Route: `/login` (public).

- Email and password form (`POST /api/v1/auth/login`). On success the browser keeps the 1-hour bearer token and a session-hint cookie, and the user goes to `redirectTo` (a safe same-origin path) or to the role dashboard.
- Errors: invalid credentials, disabled account (`ACCOUNT_DISABLED`), network failure.
- When the account has `mustChangePassword`, the user is sent to Change Password before anything else.
- There is no Forgot Password or Reset Password page. Password recovery is out of the current scope; an administrator issues a temporary password instead (UC-29).

## Change Password

Route: `/change-password` (signed-in, any role).

- Forced screen shown while `mustChangePassword` is set. Every other protected path redirects here until the password is changed. The same form is also linked from Settings and Profile.
- Fields: current password, new password (at least 8 characters in the client, counted in code points), confirmation.

## Help / Guide

Routes: `/help/getting-started`, `/help/activities`, `/help/training-score`, `/help/faq` (public).

- Four guide pages linked from one help layout, available in English and Vietnamese (UC-09).

## About

Route: `/about` (public). Project and system information.

## Notifications

Route: `/notifications` (student and manager).

- Lists in-app notifications with read state, and links to the related page when there is one (UC-17).
- Notification channels and categories are configured in Settings.

## Profile

Route: `/profile` (every role, UC-03).

- Shows account and academic information, edits the fields the user may change, and holds the Change Password section.

## Settings

Route: `/settings` (every role).

- Sections: Appearance (theme), Language (English/Vietnamese, UC-08), Date and time format, Notifications (preference matrix), Security, Restore defaults, and a Planned list for items not built yet.
- Preferences are stored in the browser and, for notification preferences, through the API.

## University Services

Route: `/services` (every role). See [student.md](./student.md#university-services).

## Forbidden

Route: `/forbidden` (signed-in).

- Shown when a user opens another role's area. The guard redirects here instead of rendering the page.
