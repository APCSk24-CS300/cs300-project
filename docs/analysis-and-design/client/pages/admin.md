---
description: Pages and features available to administrators for managing users, system configuration, reference data, reports, and audit records.
role: Administrator
---

# Administrator Pages

The role code is `administrator`. Routes live under `/admin/*`; shared pages are in [common.md](./common.md).

## Dashboard

Route: `/admin/dashboard` (UC-32).

- System overview with an insights section (system activities, verified participation, registration states, average score).

## User Management

Routes: `/admin/users`, `/admin/users/new`, `/admin/users/import`, `/admin/users/[userId]` (UC-29).

- Create, import, view, edit, enable or disable accounts, change the single role of an account, and issue a temporary password (at least 8 characters, forcing a password change at the next login).

## Organizations

Route: `/admin/organizations` (UC-29).

- Manage the organizations and their managers.

## Programs and Calendars

Route: `/admin/calendars` (UC-30).

- Manage programs and the academic calendar (semesters).

## Locations

Route: `/admin/locations` (UC-30).

- Manage the locations used by activities.

## Activity Categories

Route: `/admin/categories` (UC-30), shown as "coming soon" in the sidebar.

- Reference-data management for categories is not available yet; the categories are seeded in the database.

## System Configuration

Route: `/admin/configuration` (UC-30).

- Configure the system settings and criteria.

## University Services

Route: `/admin/services`, with links shown at `/services` (UC-07, BR-ADM-01).

- Add, order and activate the university service links.

## Reports and Analytics

Route: `/admin/reports` (UC-31).

- System-wide reports. There is no export on this page.

## Audit Logs

Route: `/admin/audit-logs` (UC-29).

- Browse the audit records of administrative actions.
