# UC-17 Quickstart Validation

## Prerequisites

- Repository dependencies installed in `src/client` and `src/server`
- PostgreSQL available through the project Docker Compose setup
- Migration 008 applied in order
- A seeded Student account and an assigned Activity Manager account

## Start

```powershell
cd src
docker compose up --build
```

## Contract-backed scenarios

1. Sign in as a Student with at least one notification.
2. Open the Notifications panel.
3. Verify notifications are newest first and unread/read state is distinguishable.
4. Open one notification with a valid activity or status link.
5. Verify the item becomes read and the linked authorized context opens.
6. Open a stale or unauthorized link and verify a safe unavailable state.
7. Sign in as a Manager and verify only assigned/scope-authorized Manager notifications appear.
8. Trigger or seed an email-failure state and retry delivery.
9. Verify retry updates one delivery row and creates no duplicate notification.

## Empty and error states

- Sign in as a recipient with zero notifications and verify an empty state.
- Stop or fail the notifications request and verify a retryable error.
- Verify loading state is visible while the inbox or unread count is pending.

## Automated validation

```powershell
# Client
cd src/client
npm run test
npx eslint .
npm run build

# Server
cd ../server
npm test
```

DB and contract checks should include the migration constraint suite and a server contract test that compares UC-17 responses to `docs/api/openapi.yaml`.

```powershell
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f src/db/notification_schema_test.sql
npm test --prefix src/server -- --test-name-pattern='notification|1,000-recipient'
npm run test --prefix src/client -- src/mocks/handlers/notifications.test.ts src/features/notifications/notification-panel.test.tsx src/libs/navigation.test.ts
```
