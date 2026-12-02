# Quickstart: Activity Management (007)

Validation guide. Details of operations and tables are in `contracts/manager-api.md` and `data-model.md`.

## Prerequisites

- `src/server/.env` and `src/db/.env` exist (copy from the `.env.example` files).
- Client `.env.local` for real mode: `NEXT_PUBLIC_API_MODE=real`, `NEXT_PUBLIC_API_BASE_URL=/api/backend`, `BACKEND_API_URL=http://localhost:8080/api/v1`.
- Demo logins (real DB): `manager@example.com` / `DemoPassword123!`; a student `student1@example.com`. Mock mode: `manager1@example.invalid` / `demo2026`.

**First run after pulling this feature**: the server gained the `pdfkit` package. The Compose `node_modules` volume hides new packages, so remove that one volume once (not `down -v`) and run `docker compose up --build`.

## 1. Gates (run before every commit)

```text
cd src/server && npm test
cd src/client && npm run test && npx eslint . && npx tsc --noEmit && npm run build
```

## 2. Database

Fresh volume: `docker compose up --build` (in `src`); the init script applies the numbered migrations last. Existing volume: apply it once by hand, then again to prove it is idempotent:

```text
sh db/migrate.sh   # skips what is recorded; run it twice to prove it is idempotent
```

Expected: both runs succeed. Check that `activity.reports.view` exists, is granted to `manager` only, and `Activity.capacity` accepts NULL. Never run `docker compose down -v` without asking.

## 3. Real-mode flows (manual, UC-18, UC-19, UC-20)

1. `GET /health` returns 200.
2. **UC-18**: sign in as the manager, open Manage Activities (only their organizations' activities appear). Create a draft with two sessions; submit with an end before a start and see the error with every field kept. Fix, save, publish. Try Draft to Ongoing (refused with allowed states). Move Published to Ongoing to Completed on another activity; cancel a third. Reduce capacity below the confirmed count and confirm the dialog. Change a session time and see the cancellation deadline recalculated.
3. **Students**: as a student, `GET /activities/{id}` for the draft returns 404; after publish it returns 200 for an eligible student.
4. **UC-19**: open the published activity, Announcements, create one with a blank message (error, text kept), then a valid one; it shows in the list and on the student detail; one notification exists per Confirmed or Waitlisted registrant and follower. Force a notice failure (see tests) and check the announcement stays and Retry works.
5. **UC-20**: open Activity Reports, pick the department and a period; compare each number in each of the three areas with the SQL below; try an end date before the start (client message, no request); pick a period with no data (zeros and empty state). For each area download the CSV (opens in a spreadsheet with Vietnamese text intact, header names in English, BOM present) and the PDF (title, filters, generated time, tables, totals; Vietnamese diacritics correct); both match the screen. Stop the database and export again: an error with retry, no file.
5b. **UC-18 A11 import**: download the column template, fill 3 valid rows and 2 invalid ones (unknown category, organization the manager is not a member of); upload; the review lists the two reasons; confirm; exactly 3 drafts appear, with 3 audit rows; confirming again is refused.
6. **Scope**: with a second manager in the department but not in `ActivityManage`, and a third with neither, every write on the activity is refused (403 and 404); reading the department report as the third is refused.

## 4. SQL cross-check (department, period `:from` to `:to`)

```sql
SELECT r.status, count(*) FROM "Registration" r
JOIN "Activity" a ON a.activity_id = r.activity_id
WHERE a.organization_id = :org
  AND EXISTS (SELECT 1 FROM "ActivitySchedule" s WHERE s.activity_id = a.activity_id AND s.starts_at BETWEEN :from AND :to)
GROUP BY r.status;
```

Expected: the confirmed, waitlisted and cancelled counts equal the report. Time the report request: under 3 seconds.

## 5. Contract and mock

Server integration tests validate every JSON response against `docs/api/openapi.yaml` and check status, headers and bytes of the CSV and PDF responses (BOM, `%PDF-` header, no-store, attachment); the MSW handlers are validated against the same file. After the contract changes run `npm run gen:api` in `src/client` and commit the regenerated types.

## 6. Switching modes

Change only `NEXT_PUBLIC_API_MODE` (`mock` or `real`) and `BACKEND_API_URL`; no page or component changes. Every new client path must be in `libs/backend-path.ts`; the scan test fails if one is missing.
