# Quickstart: validating System Administration

Run these after implementation. Commands are PowerShell from the repository root unless noted. See [contracts/admin-api.md](./contracts/admin-api.md) and [data-model.md](./data-model.md) for details.

## 0. Prerequisites

- `src/server/.env` and `src/db/.env` from the `.env.example` files; `src/client/.env.local` from `.env.example`.
- New optional server variables (defaults apply if unset): `ADMIN_IMPORT_MAX_BYTES`, `ADMIN_IMPORT_MAX_ROWS`, `ADMIN_IMPORT_TTL_MINUTES`.
- Sample files in `src/specs/006-system-admin/samples/` (created during implementation): `users-valid.csv`, `users-mixed.csv` (duplicate, unknown faculty, invalid role), `user-role.xlsx`, `categories.csv`, `criteria-conflict.csv`, `not-a-table.pdf`.

## 1. Automated gates

```powershell
cd src/server; npm test
cd ../client; npm run test; npx eslint .; npm run build
```

Expected: all pass. The server suite includes OpenAPI response checks for every admin operation; the client suite includes the MSW contract check.

## 2. Mock mode (no server)

`NEXT_PUBLIC_API_MODE=mock`, `npm run dev` in `src/client`, sign in as `admin@example.invalid` / `demo2026`. Walk sections 4 to 7 below; every scenario must behave the same as in real mode. Reset data with `__myhcmusMock.reset()` in the browser console.

## 3. Real mode against Docker

```powershell
cd src
docker compose up --build        # first start only: schema, AI schema, seed, hub schema, admin schema
curl http://localhost:8080/health
```

Set `NEXT_PUBLIC_API_MODE=real` and `BACKEND_API_URL=http://localhost:8080` in `src/client/.env.local`, `npm run dev`, sign in as `admin@example.com` / `DemoPassword123!`. For an existing database volume, apply only the new file once:
`psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/admin_schema.sql`. Do not run `docker compose down -v` without asking (it deletes the data).

Switching mock to real must change configuration only; `git status` shows no change under `src/client/src/app`, `components` or `features` from the switch.

## 4. UC-29: users and permissions

1. User list: search, filter, paginate; empty search shows the empty state.
2. Open an account: edit name or phone; change a student to manager; confirm. Audit page shows `user.role.update` with before and after.
3. Enforced on the next request, without signing in again: (a) with the student's token, `GET /api/v1/auth/me` returns role `student`; change the role to manager and call it again: role `manager` and the manager's permissions; revert and check once more. (b) With a manager's token, call `GET /api/v1/admin/reports/overview`: refused; grant the manager role `reports.view` (role-permission edit) and call again: allowed; remove it: refused again. (c) Remove `ai.chat` from the student role and call `POST /api/ai/prompt` with a student token to see the permission check react, then restore it.
4. Disable the student: the student's next sign-in and next `/api/v1/admin/*` call return `ACCOUNT_DISABLED` and the client shows the disabled message. Enable restores access. (Profile, hub and AI routes with a still-valid token are known gap KG-01 and are not expected to refuse.)
5. Try to disable or demote yourself, and the only administrator: refused with an explanation.
6. Open the same account in two browser sessions, save in one, save in the other: the second shows the latest state (412 handled).
7. Role permissions: add then remove a permission on manager; try to remove `users.manage` from administrator: refused. Confirm the AI assistant, the hub and sign-in still work for all three roles afterward.
8. Import `users-mixed.csv`: review lists the planted invalid rows with reasons; exclude them; confirm; created accounts and one-time temporary passwords appear; confirm again returns counts only; cancel path changes nothing; `not-a-table.pdf` is rejected. Simulate a lost confirm response (discard the credentials, call confirm again: counts only), then re-issue a temporary password for one created account and sign in with it; the account must change its password at first sign-in and the change persists in the database (check `must_change_password` is false afterwards).

## 5. UC-30: configuration

1. System Configuration lists criteria with ranges and effective semester, and categories.
2. Create a category, rename it, then try to remove a seeded category used by activities: blocked with an explanation.
3. Edit a criterion range for a future semester: review shows impact and the effective semester; confirm; current semester rules and existing scores are unchanged (check `TrainingScore` and the active version before and after).
4. Import `criteria-conflict.csv`: conflicting rows flagged; confirm applies only valid rows; cancel changes nothing.
5. Audit page shows every change with who, what, when, before and after.

## 6. UC-31: reports

1. Open each of the three areas with a semester filter; compare totals with SQL counts on the seeded data (registrations by status per week, score bands per student).
2. Set `to` before `from`: validation message, no request. Choose a range with no data: zero-data state.
3. Stop the database container: error with retry and no stale values; start it and retry.
4. The breakdown tables (by status, category, organization) sit under the figures. There is no export control.

### Timing check (SC-003, SC-007)

Run the repeatable seed-based check from tasks T087: a 500-row valid users file validates and confirms in under 5 minutes of total administrator time (the server steps take seconds), and each of the four report operations answers in under 3 seconds on the seeded data. Record the numbers.

## 7. Baseline checks (003 T105)

Run `src/client/specs/003-auth-dashboard-admin-users/quickstart.md` and `t105-checklist.md` in real mode: sign-in, session restore, forced password change for a created account, create-account wizard (accounts accept the chosen temporary password), faculties list. Record results in the 003 checklist.

## 8. Database checks

`psql -f src/db/admin_schema_test.sql` on a scratch database (never on shared data): single-role index, versions default 1, audit `UPDATE`/`DELETE` rejected, administrator role holds the five protected permission codes. Run `admin_schema.sql` twice; the second run changes nothing.

## 9. PR and demo notes to prepare

Database migration and Docker init change (affects every teammate's Docker DB, volume must be re-seeded or the migration applied by hand), new env vars, new server dependencies, contract version bump, overlap table in [plan.md](./plan.md) with the post-merge checks.
