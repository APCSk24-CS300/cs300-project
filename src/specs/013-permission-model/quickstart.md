# Quickstart: check the permission model

## Automated

- `cd src/server && npm test`
- `cd src/client && npx eslint . && npx tsc --noEmit && npm run build && npm run test`

## Database (a throwaway container, never an existing volume)

1. Start a temporary `pgvector` container with `src/db` mounted at `/myhcmus-db` and `docker-init` as its init folder; wait until it is ready.
2. Run `psql -f /myhcmus-db/permission_model_test.sql` (it ends with `ROLLBACK`).
3. Run `sh /myhcmus-db/migrate.sh` again: 008 is skipped; running the 008 file again changes nothing.
4. Remove the container.

## Real mode (by hand)

With a database that has 008: sign in as `admin@example.com`.

1. Create a manager, untick `activity.reports.view`, confirm; the account page shows the same set.
2. Remove `activity.manage` from a signed-in manager; their next manager request is refused (403).
3. Create a second administrator without `administrators.manage`; signed in as them, other administrators are read-only.
4. Try to disable the only holder of `administrators.manage` as another administrator: refused.
5. Change the student default, preview "apply to existing accounts", confirm; read the audit log.
