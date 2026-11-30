# Contract: Administrator UI

Role visibility is cosmetic. The server decides (constitution IV). All screens live under `app/(protected)/admin/`, are reachable only with role `administrator` (others are redirected to `/forbidden` by the route guard), and reuse the shared loading, empty and error state components, tokens and `api-client`.

| Route | Screen | UC | Status | Operations used |
|---|---|---|---|---|
| `/admin/users` | User Management list | UC-29 | extend baseline | `GET /admin/users`, `GET /admin/faculties` |
| `/admin/users/new` | Create account wizard | UC-29 | baseline (real-mode check) | `POST /admin/users` |
| `/admin/users/[userId]` | Account details: edit, change role, enable/disable | UC-29 | new | `GET/PATCH /admin/users/{id}`, `PUT .../role`, `PATCH .../status` |
| `/admin/users` (panel) | Role permissions (editable) | UC-29 | extend baseline | `GET /admin/roles`, `GET/PUT .../permissions`, `GET /admin/permissions` |
| `/admin/users/import` | Import users / roles | UC-29 | new | `POST /admin/imports`, `GET/DELETE/POST confirm` |
| `/admin/configuration` | System Configuration: criteria, ranges, categories, imports | UC-30 | new | categories, criteria, policy versions, imports |
| `/admin/reports` | System Reports (three areas, filters, breakdown) | UC-31 | new | `GET /admin/reports/*` |
| `/admin/audit-logs` | Audit trail | UC-29, UC-30 | new | `GET /admin/audit-logs` |
| `/admin/dashboard` | Administrator dashboard | UC-32 | baseline | `GET /admin/reports/overview` |

## States per screen (spec FR-033)

| Screen | Loading | Empty | Error |
|---|---|---|---|
| User list | table skeleton | "No matching accounts" + clear filters | message from `ErrorResponse` + retry; 403 forbidden state |
| Account details | skeleton | n/a (404 shows "account not found") | message + retry; 412 shows latest values and asks to review |
| Role permissions | skeleton | role with no permissions shown as empty list | message + retry; `ROLE_POLICY_VIOLATION` explains the protected set |
| Import (upload → review → result) | upload and validate pending; confirm pending | file with no rows | unsupported file; per-row errors with reasons; `IMPORT_EXPIRED` asks to validate again |
| System Configuration | skeleton per list | "No criteria" / "No categories" | message + retry per list |
| System Reports | skeleton for metrics, chart and table | zero-data state per area | error with retry; previous values cleared, never shown as current; invalid date range message before any request |
| Audit trail | skeleton | "No entries match" | message + retry |

## Mutation behavior (spec FR-033)

Every submit: disabled with a pending label while running, blocked double submit, success message, and a mapped error message (400 field errors on the field, 403 forbidden notice, 409 conflict explanation, 412 "changed by someone else, review the latest values", 503 retry). Confirm dialogs for disable, role change, role-permission replace, import confirm, category and criterion deactivate; the review step shows the proposed change and, for configuration, the impact (affected semesters and record counts) and the effective semester.

## Screen notes

- **Role change**: single select of the three roles, never multiple; the server error for more than one role is shown with the "use separate accounts" guidance.
- **Protected cases**: disabling or demoting yourself or the last administrator shows the server explanation; the control may also be disabled for yourself (cosmetic).
- **Import**: upload → review table (valid and invalid rows, reasons, exclude invalid) → confirm → result (`created`, `updated`, `skipped`; temporary passwords shown once with a "copy" action and a note that they are not shown again) → cancel at any step before confirm changes nothing.
- **System Configuration**: tabs or sections for criteria (with active policy range and effective semester) and categories; create, edit and deactivate manually or via import; future-semester changes display the effective semester and say the current rules stay active until then; a used category cannot be removed (explained).
- **System Reports**: area selector; filters semester, date range, organization; metrics, chart, table; row opens a breakdown; **no export control** (UC-31 A7). Charts follow the shared chart component or a plain accessible table plus simple bars if none exists; every chart has a text table alternative.
- **Accessibility**: labelled controls, focus management in dialogs, charts with text alternatives, `axe` check per screen test.

## Services and mocks

Each feature has a service interface, `*.service.ts` (real, via `api-client`), `mock.*.service.ts` or MSW handlers, and a `*.service.factory.ts` that picks by `NEXT_PUBLIC_API_MODE` only. MSW handlers enforce the same rules as the server (section 3 of [admin-api.md](./admin-api.md)) and are checked against `openapi.yaml` by a contract test.
