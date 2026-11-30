# Quickstart: Activity Registration

How to run and check UC-10..UC-14.

## 1. Database

New databases: `docker-init/00-myhcmus.sh` applies `registration_schema.sql` after the hub schema.

Existing database volume (run after `seed.sql`; running it again changes nothing):

```bash
cd src
docker compose up -d db
docker exec -i myHCMUS-db psql -U "$POSTGRES_USER" -d myHCMUS -v ON_ERROR_STOP=1 < db/registration_schema.sql
```

Seeded activities have no waiting list. To try UC-13 on a single-session activity:

```sql
UPDATE "Activity" SET waitlist_enabled = TRUE, capacity = 1 WHERE activity_id = '<ACTxxx>';
```

Optional per-activity settings: `cancellation_deadline` (default: 72 hours before the first session), `min_sessions_required`, `ActivitySchedule.capacity`.

## 2. Backend

```bash
cd src/server && npm test && npx tsc --noEmit    # fakes only, no DB needed
docker compose up -d server
node scripts/mint-dev-token.ts SEED-STUDENT-1
node scripts/mint-dev-token.ts SEED-MANAGER
```

```bash
T=<student token>; M=<manager token>
curl -s localhost:8080/api/v1/activities/open -H "Authorization: Bearer $T"
curl -s -X POST localhost:8080/api/v1/activities/<ACTxxx>/registrations -H "Authorization: Bearer $T" \
  -H 'Content-Type: application/json' -d '{}'                     # 201, or 409 with details[0].code
curl -s localhost:8080/api/v1/registrations/me -H "Authorization: Bearer $T"
curl -s localhost:8080/api/v1/manager/activities -H "Authorization: Bearer $M"
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/api/v1/manager/activities -H "Authorization: Bearer $T"   # 403
```

Seeded schedules start one day after registration closes, so the default cancellation deadline has often already passed for activities that close soon; set `cancellation_deadline` to try UC-11.

## 3. Frontend, mock mode (no backend)

```bash
cd src/client && npm run dev     # NEXT_PUBLIC_API_MODE unset or "mock"; SESSION_SECRET in .env.local
```

Mock data is in `src/mocks/db/registration-store.ts` (browser storage key `myhcmus:mock-registrations:v1`, dates relative to today). Password for every mock user: `demo2026`.

- `student1@example.invalid`: `/student/activities` lists ACT-M01..M08 (open, full, upcoming, multi-session, conflict, waiting list). Register, try the full one (join the waiting list), the multi-session one (pick sessions), the conflict one (acknowledge). `/student/registrations` shows the entries; cancel or leave the waiting list.
- `manager1@example.invalid`: `/manager/registrations`, pick an activity, filter, cancel a registration with a reason; the first waiting student is confirmed.

## 4. Frontend, real mode

`src/client/.env.local`: `NEXT_PUBLIC_API_MODE=real`, `NEXT_PUBLIC_API_BASE_URL=/api/backend`, `BACKEND_API_URL=http://localhost:8080/api/v1`. Requests go through `/api/backend/*`, which only forwards the registration paths listed in `src/libs/backend-path.ts`.

## 5. Checks

```bash
cd src/server && npm test && npx tsc --noEmit
cd src/client && npx tsc --noEmit && npm run lint && npm test
```

On Node 25+ run the client tests with `NODE_OPTIONS=--no-experimental-webstorage`; otherwise jsdom's `localStorage` is undefined and the suite fails.
