# Contract changes: permission model (contract 1.7.0 to 1.8.0)

The source of truth is `docs/api/openapi.yaml`; this file says what changes in it.

## Changed operations

| Operation | Change |
|---|---|
| `GET /admin/roles` | allowed with `users.manage` or `roles.manage` (the create form shows defaults) |
| `GET /admin/roles/{roleId}/permissions` | `data.permissions` is the **default**; new `data.allowed` (ceiling); allowed with `users.manage` or `roles.manage` |
| `PUT /admin/roles/{roleId}/permissions` | edits the default only; `403 ADMINISTRATORS_MANAGE_REQUIRED` for the administrator role; `422 PERMISSION_NOT_ALLOWED_FOR_ROLE` |
| `GET /admin/users/{userId}`, and every response with `AdminUser` | `permissions` is the account set |
| `POST /admin/users` | optional `permissionIds` (absent: the role default); `403 ADMINISTRATORS_MANAGE_REQUIRED`, `403 FORBIDDEN` (departing from the default without `roles.manage`), `422` |
| `PUT /admin/users/{userId}/role` | optional `permissionIds` (absent: the new role default; `400` when the role is unchanged and the set differs); `403`, `409 SELF_PROTECTION`, `LAST_ADMINISTRATOR`, `LAST_PERMISSION_HOLDER`, `422` |
| `PATCH /admin/users/{userId}/status` | `403 ADMINISTRATORS_MANAGE_REQUIRED` for another administrator; `409 LAST_PERMISSION_HOLDER` |
| `POST /admin/users/{userId}/temporary-password` | `403 ADMINISTRATORS_MANAGE_REQUIRED` for another administrator |
| user and user-role import (`/admin/imports`) | a row that needs `administrators.manage` and lacks it is an invalid row with that code |

## New operations

| Operation | Permission | Request | Responses |
|---|---|---|---|
| `GET /admin/users/{userId}/permissions` | `users.manage` or `roles.manage` | | `200` `AccountPermissions` with `ETag` (account version); `401`, `403`, `404` |
| `PUT /admin/users/{userId}/permissions` | `roles.manage` | `{ permissionIds, reason }`, `If-Match` | `200` `AccountPermissions`; `400`, `401`, `403` (`FORBIDDEN`, `ADMINISTRATORS_MANAGE_REQUIRED`), `404`, `409` (`SELF_PROTECTION`, `LAST_PERMISSION_HOLDER`), `412`, `422` |
| `GET /admin/roles/{roleId}/default-application` | `roles.manage` | | `200` `DefaultApplicationPreview` with `ETag` (role version); `401`, `403`, `404` |
| `POST /admin/roles/{roleId}/default-application` | `roles.manage` | `{ userIds, reason }`, `If-Match` | `200` `{ updated }`; `400`, `401`, `403`, `404`, `409 LAST_PERMISSION_HOLDER`, `412` |

## Schemas

- `AccountPermissions`: `userId`, `role`, `permissions` (`Permission[]`, the account set), `allowed` (`Permission[]`), `roleDefault` (`Permission[]`), `version`, `readOnlyReason` (`self` | `administrators_manage_required` | `roles_manage_required` | null: why the signed-in caller may not change it).
- `DefaultApplicationPreview`: `role`, `version`, `accounts` (`{ userId, fullName, email, status, added: string[], removed: string[] }[]`).
- Error codes added: `PERMISSION_NOT_ALLOWED_FOR_ROLE`, `ADMINISTRATORS_MANAGE_REQUIRED`, `LAST_PERMISSION_HOLDER`. `errors[]` names the codes concerned (`field: permissionIds`).

All envelopes are `{ success, data }` and `ErrorResponse`.
