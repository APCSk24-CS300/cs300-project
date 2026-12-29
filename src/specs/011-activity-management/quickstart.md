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
5b. **UC-18 A11 import**: download the column template, fill 3 valid rows and 2 invalid ones (unknown category, organization outside the manager's scope); upload; the review lists the two reasons; confirm; exactly 3 drafts appear, with 3 audit rows; confirming again is refused.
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

## 7. Release 1 additions (rich text, files, scope, memberships)

- **Database**: the schema is in numbered files, `src/db/migrations/`, applied by `src/db/migrate.sh` (`src/db/README.md`). A fresh Docker volume applies them by itself.
- **Scope**: a manager's reach comes from active memberships with a level: `club` (that organization), `faculty` (it and everything below), `office` (everything). Writes also need the ActivityManage link, except for an office manager (audited as `office-override`). The test fixtures are in `S/tests/helpers/managerWorld.ts` (MC, MF, MO).
- **Admin memberships**: Organization Managers (`/admin/organizations`): choose an organization (its parent is shown read only), assign a manager with the level the organization type takes, end a membership with a reason.
- **Rich text**: headings 2 and 3, bold, italic, lists, https links, images from the activity's own files. Anything else is refused as a whole.
- **Files**: tab "Files" on an activity: PDF, PNG, JPEG, WEBP, 10 MB, 10 files and separately 20 images in the text; only Draft, Published and Ongoing change. Students download through `GET /activities/{id}/attachments/{attachmentId}`.

## 8. Walk-through session (T094, T132, T070), in this order

Times to write down: SC-001 (create, save and publish a valid activity: under 5 minutes) and SC-010 (100 import rows reviewed and confirmed: under 3 minutes).

### 8.0 Prepare (about 10 minutes)

1. In `src`: `docker compose up -d`, then `docker restart myHCMUS-server` (the container does not reload code on Windows).
2. `curl http://localhost:8080/health` answers 200.
3. In `src`: `docker exec -e MIGRATE_DB=myHCMUS myHCMUS-db sh /myhcmus-db/migrate.sh` says `0 applied` (or applies what is missing).
4. In `src/client/.env.local` set `NEXT_PUBLIC_API_MODE=real`, `NEXT_PUBLIC_API_BASE_URL=/api/backend`, `BACKEND_API_URL=http://localhost:8080/api/v1`. Run `npm install`, then restart `npm run dev` (stop the one that is running first).
5. Demo accounts, password `DemoPassword123!`: `admin@example.com`, `manager@example.com` (an office manager, member of every organization), `student1@example.com`. The local database holds test data from earlier runs (`E2E`, `T093`, `T110`, `T128` activities); `docker compose down -v` would give a clean seed, but it deletes the data volume, so decide that yourself.

### 8.1 Administrator (FR-008, part of T132)

1. Sign in as the administrator. User Management: create two accounts with the role manager, "Walk Faculty" and "Walk Club"; note the temporary passwords.
2. Organization Managers: choose "Faculty of Mathematics and Computer Science": the parent shows "Student Affairs Office". Assign Walk Faculty, level faculty.
3. Choose "Computer Science Club" (parent: the faculty). Try to assign Walk Club with level faculty: refused on the level field. Assign with level club.
4. Sign out.

### 8.2 Faculty manager: UC-18 (T094, T132, T070; SC-001, SC-012, SC-013)

1. Sign in as Walk Faculty and set a new password. The list says "Managing: Faculty of Mathematics and Computer Science (includes 2 clubs)" and shows only that scope.
2. **Start the stopwatch (SC-001).** Create activity: organization "Computer Science Club", title, description with a heading, bold text, a list and an https link, category, semester 20261, registration dates, capacity 3, two sessions. Save draft. Publish. **Stop the stopwatch.**
3. Before publishing a second one: submit with a session ending before it starts: the field error shows and every typed value is kept. Try a link `http://example.com` in the editor: refused.
4. Files tab: upload a PDF with a Vietnamese name (listed, downloads, the name is intact). Try a renamed program (rename any `.exe` to `.png`): refused. Try a file over 10 MB: refused.
5. Details tab: add an image with the editor's Image button (counter "1 of 20 images"), save: the image shows. In Files, try to delete that image: refused because the published description uses it.
6. Lifecycle: from a Published activity try Draft to Ongoing (not offered or refused), move to Ongoing, then Completed; cancel a third activity. On the completed one the Files tab offers no upload.
7. Reduce the capacity below the confirmed count (use a seeded published activity with registrations as the office manager): the confirmation dialog appears. Change a session time: the cancellation deadline changes.
8. Create an activity for an organization outside the faculty: it is not offered in the select.

### 8.3 Announcements: UC-19

1. On the published activity, Announcements: publish with a blank message (error, title kept), then a valid one with formatting. It is listed with its formatting; the notice count is shown.

### 8.4 Reports: UC-20 (SC-004, SC-005, SC-011)

1. Activity Reports: department = the faculty, a period containing your activities. The totals include the two clubs. Compare with the SQL of section 4, adding the club ids to the organization filter.
2. Download CSV and PDF of each of the three areas: figures equal the screen, Vietnamese text intact.
3. End date before start date: a message, no request. A period with no data: zeros and the empty state.
4. `docker stop myHCMUS-db`, export again: an error with retry and no file. `docker start myHCMUS-db`.

### 8.5 Import: UC-18 A11 (SC-010)

1. Manage Activities, Import. Download the template once to see it opens.
2. **Start the stopwatch (SC-010).** Upload `src/specs/007-activity-management/samples/import-100-rows.csv` (organization 5 is the Computer Science Club on a seeded database; check with `SELECT name FROM "Organization" WHERE organization_id = 5`). The review shows 100 valid and 3 invalid rows with reasons (unknown category, end before start, unknown organization). Confirm. **Stop the stopwatch.** Exactly 100 drafts appear; confirming again is refused.

### 8.6 Scope (SC-014)

1. Sign in as Walk Club (set the password): the line says "Managing: Computer Science Club (1 club)"; only the club's activities show. Opening the address of a Robotics activity gives "not found". An activity of the club created by Walk Faculty is readable and not editable.
2. As `manager@example.com` (office) edit an activity you did not create: it works. Check the mark: `docker exec myHCMUS-db sh -c 'psql -U $POSTGRES_USER -d myHCMUS -c "SELECT actor_user_id, action FROM \"AuditLog\" WHERE after_values->>\"actorScope\" IS NOT NULL ORDER BY audit_id DESC LIMIT 5"'` (if the quoting is awkward in your shell, run the query inside `psql`: `... WHERE after_values->>'actorScope' = 'office-override'`).
3. As the administrator end Walk Club's membership. As Walk Club, reload: "Managing: no organizations" and the club's activities are gone.

### 8.7 Student download and refusals (SC-012, SC-013; PowerShell)

There is no student page for files in this feature (D-078), so use the API. Replace `<id>` and `<att>` with the published activity of 8.2 and the id of its PDF (visible in the manager's Network tab, or `SELECT attachment_id, activity_id, file_name FROM "ActivityAttachment" ORDER BY attachment_id DESC LIMIT 5`).

```powershell
$base = 'http://localhost:8080/api/v1'
function tok($mail) { (Invoke-RestMethod -Method Post "$base/auth/login" -ContentType 'application/json' -Body (@{ email = $mail; password = 'DemoPassword123!' } | ConvertTo-Json)).data.token }
$s = @{ Authorization = "Bearer $(tok 'student1@example.com')" }
Invoke-WebRequest "$base/activities/<id>/attachments/<att>" -Headers $s -OutFile "$env:TEMP\student-download.pdf"   # opens as the PDF
Invoke-RestMethod "$base/activities/<id>" -Headers $s | ConvertTo-Json -Depth 8                                     # descriptionDoc and files; no inline images in files
# a file of a draft: expect 404
Invoke-WebRequest "$base/activities/<draftId>/attachments/<draftAtt>" -Headers $s
# a javascript link: expect 400
$m = @{ Authorization = "Bearer $(tok 'manager@example.com')" }
Invoke-RestMethod -Method Post "$base/manager/activities" -Headers $m -ContentType 'application/json' -Body '{"title":"x","organizationId":"5","descriptionDoc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x","marks":[{"type":"link","attrs":{"href":"javascript:alert(1)"}}]}]}]}}'
```

### 8.8 Editor and previews (T146; run with 8.2)

1. Create activity: the description is one white box with one toolbar; compare with the reference screenshot (height, dividers, padding, muted placeholder, focus ring).
2. Each menu opens under its button and is not cut off, also at phone width. Colours are readable.
3. Shortcuts in a real browser: Ctrl+B, Ctrl+I, Ctrl+K (must not jump to the address bar), Ctrl+Alt+1/2/3 (check with the Vietnamese keyboard layout, where Ctrl+Alt can act as AltGr).
4. Paste from Word and from a web page with a table: the notice shows and the text stays.
5. Before saving, add an image: a draft is saved, the image counts, "Save draft" keeps everything.
6. "Preview description", "Preview page" (with images and an uploaded file), "Source" and "Copy source"; the network tab shows only image requests.

7. Alignment (D-096): each value from the menu and with Ctrl+Shift+L, E, R, J. In Chrome and Firefox, Ctrl+Shift+R and Ctrl+Shift+J must align, not reload or open developer tools; if the browser keeps one of them, note it. Check the aligned text in both previews.

8. Images (D-097): upload a very wide, a very tall and a small picture. None is stretched and the small one is not enlarged. Click one in the writing area and align it left, center and right; check both previews and the saved page.

### 8.9 Record

Write in `pr-notes.md`: the date, each step passed or failed, the SC-001 and SC-010 times. If everything passes, tick T094, T132, T070 and T129 in `tasks.md`. Only then is the push gate open. Put `src/client/.env.local` back to `mock` if you want the mock again.
