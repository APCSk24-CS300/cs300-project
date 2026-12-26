# Documentation vs. implementation review: suggested changes

**Review date:** 2026-12-22 · **Baseline:** branch `fix/admin-reference-data` (HEAD `abfabcc1`)
**Status:** SUGGESTIONS ONLY. No existing document has been modified. `src/` is treated as the source of truth.

## 0. How to read this

- **Priority.** **P1** = the document states something that is now wrong or would mislead a reader (a wrong behaviour, a missing or false contract, a false "not implemented" claim). **P2** = stale, incomplete or out of date, but not false. **P3** = editorial (typos, broken links, duplicated IDs, inconsistent naming).
- **Evidence** is given as a path under `src/` unless stated otherwise.
- **Method and limits.** I read the requirements, analysis-and-design, API contract and change log, guides, management documents and the three test-review documents. I compared them with the server routes (`src/server/src/app.ts` and `routes/`), services, config, the client routes and features, `package.json`, Docker/Compose, and the DB migrations. This was a targeted comparison, not a line-by-line proof of all ~190 business rules or all 229 OpenAPI operations. Where a point is only "likely", the text says **(verify)**.
- **Not reviewed in depth** (historical or log records that should not track the code): `docs/ai-report/**`, the PA1–PA5 planning, review and weekly reports, `docs/assets/**`, `docs/survey/`, `team-contract.md`, `project-proposal.md`, `reflective-report.md`, `guides/vercel-spec-kit.md` and `spec-kit-convention.md`. §9 lists the few items I noticed there.

---

## 1. Executive summary (what matters most)

| # | Theme | Where | Priority |
|---|---|---|---|
| 1 | **Architecture docs are frozen at 2026‑11‑28 (commit `95b150f`).** They say login does not work end to end, there is no email sender, no AI chat screen, no vector search and no activity screens. The code now has all of these. | `tech-stack.md`, `container-diagram.md`, `component-diagram-be.md`, `component-diagram-fe.md`, `deployment-diagram.md`, `system-context-diagram.md` | P1 |
| 2 | **OpenAPI contract has no `/auth/login` or `/auth/logout`**, although the server serves both and the client calls them. It also still marks 41 operations `x-implementation-status: planned` and says "login/logout pending API-GAP-002". Several "planned" operations are now implemented, and others were superseded. | `docs/api/openapi.yaml`, `openapi-changes.md` | P1 |
| 3 | **Capacity is now per session; activity-level capacity is ignored** (commit "make session capacity authoritative"). The use cases and business rules still describe activity-level capacity. | `use-case-specifications.md` UC‑10/13/18, `business-rules.md` BR‑ACT‑05, BR‑REG‑05/24 | P1 |
| 4 | **UC‑33 is half‑documented.** It exists in the spec (Appeal non‑activity score) but is missing from the model, catalog, traceability and the "all 32 use cases" statement. `Changes.md` defines UC‑33 as something else ("Manage Non‑Activity Training Scores"). | `use-case-model.md`, `use-case-specifications.md`, `Changes.md` | P1 |
| 5 | **AI design describes features that do not exist** (notice/consent, quota endpoints, admin AI dashboard, flag review, knowledge upload, refresh‑token login design). The real tool set also differs. | `ai-chatbot-design.md` | P1 |
| 6 | **Client user-flow and page docs use the retired role "Organizer"**, describe Forgot/Reset Password pages that do not exist, call the score area "DRS Management", and have empty sections. | `analysis-and-design/client/**` | P1 |
| 7 | **Two diverging copies of the business-requirements document.** `business-requirement.md` (singular) is stale; `business-requirements.md` (plural) is current. `tests/db-schema.md` still points to the singular one. | `analysis-and-design/db/` | P1 |
| 8 | **Setup guides do not match the real DB bootstrap** (Compose now initialises everything through `00-myhcmus.sh`; the guide asks the reader to run four SQL files by hand). | `guides/ai-assistant-setup.md`, `README.md` | P2 |

---

## 2. Requirements

### 2.1 `requirements/use-case-model.md`

| # | Location | Doc says | Code / other docs show | Suggested change | P |
|---|---|---|---|---|---|
| M1 | §3.4 diagram, §4 catalog, "Coverage of the 13 feature groups" | 32 use cases; the Requests group is UC‑25…28 | The spec has **UC‑33 Appeal non‑activity training score** (see S1). The client (`/student/requests/new`) and server (`RequestFilingRoute`, `AppealFilingService`) implement the non‑activity appeal path. | Add UC‑33 to the §3.4 diagram (Student ↔ UC‑33), the catalog (Requests System, Student) and the feature coverage table (UC‑25–UC‑28, UC‑33). | P1 |
| M2 | §3.3 diagram and §4 | UC‑21 "Manage participation records"; UC‑22 primary actor "Authorized Student Affairs Office Manager" | The spec renames UC‑21 to "Attendance and Result Management". The client route is `/manager/attendance-result`. UC‑22 is gated by the `score.submit` permission. | Rename UC‑21 in the model to "Attendance and Result Management" (the diagram too). Show UC‑22's primary actor consistently as "Activity Manager (authorized Student Affairs Office Manager)", as in the spec. | P2 |
| M3 | §3.2, §2 actors | UC‑17 only for Student (+ Email service) | The spec UC‑17 lists "Student, Activity Manager". The server sends manager notifications (request assigned, verification reminder/overdue: `NotificationService.ts:204–212`). | Add `Manager -- UC17` in the diagram and a "Student, Activity Manager" note in the catalog. | P2 |
| M4 | §3.1, §4 | UC‑06 actor = Student only | The server has a manager assistant prompt (`AI_MANAGER_SYSTEM_PROMPT`), and the manager reports page has an AI assistant (`guides/manager-ai-training-score-assistant.md`). The AI design (decision #7, 26/11/2026) already says "UC‑06 to add Activity Manager as an actor". | **Resolved 26/12/2026 the other way:** the team confirmed the assistant is for students only. UC‑06 keeps Student as its only actor; the manager assistant page and navigation item were removed, and AI design decision #9 withdraws #4 and #7. Do not add Manager to UC‑06. | P2 |
| M5 | §4 | UC‑27 "Track submitted requests" | The spec's catalog says "Manage submitted requests and appeals" but the spec's own table header says "Track…". Edit, withdraw and reply are implemented (`/requests/{id}/revisions`, `/withdrawal`, `/replies`). | Use one name everywhere: "Manage submitted requests and appeals". | P3 |
| M6 | §3.2 prose | "the the activity" | typo | Fix. | P3 |

### 2.2 `requirements/use-case-specifications.md`

| # | Location | Doc says | Code / other docs show | Suggested change | P |
|---|---|---|---|---|---|
| S1 | §1, §2 catalog, §4 traceability | "specifies **all 32 use cases**"; catalog ends at UC‑32 | UC‑33 is specified in §3.4 (line ~418) but is absent from the catalog and traceability. | Add UC‑33 to the §2 catalog and §4 traceability, and change "32" to "33". Reconcile with `Changes.md` (see §6.1). | P1 |
| S2 | UC‑10 description/step 5, A5, A14; UC‑13 precondition; UC‑18 step 2, A8, A12, A16; postcondition UC‑10 | Registration checks "activity **and** session capacity". UC‑18 form has "limited/unlimited **activity capacity**". A12: unlimited activity capacity "do not require a positive numeric activity capacity". | `RegistrationService.freeSeats`: "Seats still free are owned by the selected sessions; **activity-level capacity is legacy and ignored**." The client fixtures were aligned in commit `5ab52d03`. | Restate capacity as **per‑session** (null session capacity = unlimited). Remove activity‑level capacity from UC‑10, UC‑13, UC‑18 (step 2, A8, A12) and the postconditions. Reword A8 ("new capacity below confirmed participants") as a session‑capacity rule. Keep a one‑line note that the older activity‑level capacity is retained in the schema only for legacy rows. | P1 |
| S3 | UC‑11 step 6 vs BR‑REG‑19 | UC‑11: Manager override "not later than its **end**". BR‑REG‑19: not later than its **start**. | Code (`activityRules.ts:144`): "72 h before the earliest session start, never after the **latest session end**". | Make the two documents agree with the code: the deadline may be set up to the latest session end. Fix BR‑REG‑19 (and UC‑18 A17). | P1 |
| S4 | UC‑03 A7; UC‑01 special req.; Vision NFR‑SEC‑02; BR‑ACC‑09 | New password ≥ 8 characters | The server's own‑password change enforces **6** (`AuthService.ts:191`; `openapi.yaml` `newPassword.minLength: 6`). The admin create and temporary‑password path enforces 8 (`AdminUserService.ts:161`). The client enforces 8. `CLAUDE.md` records this as an open DOC decision. | Add an explicit "known deviation" note in UC‑03 A7 and BR‑ACC‑09 (UI: 8, current API: 6, decision pending), or raise the server minimum. Do not leave the doc claiming 8 is enforced everywhere. | P1 |
| S5 | UC‑01 A4; Vision NFR‑SEC‑05 | Temporary lock "only if optional NFR‑SEC‑05 is implemented" | I found no login lockout or 30‑minute idle timeout in the server code (only AI and route rate limits). | State in UC‑01 A4 and NFR‑SEC‑05 that the optional lockout/idle timeout is **not implemented** (the JWT lives 1 h, `AuthService.ts:137`). | P2 |
| S6 | UC‑14 steps 3–5, A2, A10, A11 | Manager filters by year and faculty, edits registration lists, moves a student into a full session, with warnings | The routes are `GET /manager/activities/{id}/registrations`, `GET /manager/registrations/activities` and `POST /manager/registrations/{id}/cancel`. There is **no move or edit** operation (OpenAPI and `RegistrationRoute.ts`). **(verify the filters)** | Reduce UC‑14 to what exists (view the Confirmed/Waitlisted/Cancelled lists with counts; manager cancel with audit and notification). Move A2/A11 to a "not implemented / future" note. | P1 |
| S7 | UC‑19 A7 "edit announcement only if supported" | undecided | OpenAPI supports only `GET`/`POST` announcements plus notification **retry**. There is no edit. | Resolve A7: "editing is not supported". Add the notification‑retry flow (`/announcements/{id}/notifications/retry`). | P2 |
| S8 | UC‑20 step 6, A7 | "Export Report… PDF" | `ManagerExportService` exports **CSV and PDF** for the activities, registrations and training‑score reports. | Say "CSV or PDF" in UC‑20 (and in BR‑ADM‑07 and NFR‑COM‑02 if only PDF is claimed). | P2 |
| S9 | UC‑31 A7 | "whether this admin view exposes export must be confirmed" | `AdminReportsRoute` exposes four `GET` reports and **no export**. | Resolve A7: no export in the admin reports. Remove the "TBD" in the special requirements. | P2 |
| S10 | UC‑29 step 3 "add, edit, or **delete** user accounts"; A8 | Delete users | The contract says accounts are "deactivated, never physically deleted" (`PATCH /admin/users/{id}/status`). A8 conflict handling is `If‑Match`/`412`. | Replace "delete" with "deactivate/reactivate". | P2 |
| S11 | UC‑17 step 3, "External Email Service" | Email "through External Email Service" | `EmailClient.ts`: a webhook POST to `EXTERNAL_EMAIL_SERVICE_URL`; when the URL is unset, email is reported as not configured. | Add a note that the email channel is a configured webhook, optional per environment. | P2 |
| S12 | UC‑21 A7, BR‑PAR‑12 | 120 elapsed hours, reminder 24 h before | Consistent with `NotificationService` (`participation_verification_reminder`/`_overdue`). | No change. (Vision §5.8 says "five‑day", which is consistent with the 120 hours.) | – |
| S13 | UC‑24 (and UC‑21) | Very compressed prose with "Q08", "R25", "R26", "Function 7", "D3" | These are internal team shorthand and can't be resolved from the document. | Define or remove the shorthand, or link to `scoring-policy-integration-handover.md`. | P3 |
| S14 | §5.1 demo accounts | Only `student1@/manager1@/admin@example.invalid` / `demo2026` | These are the **mock‑mode** accounts. The real DB seed uses `admin@/manager@/student1@example.com` with `DemoPassword123!`. | Add a second table for the real backend seed, and say which applies to the Figma prototype and which to the app. | P2 |
| S15 | Editorial | `falcuty` (UC‑14 step 3); `student?s` (UC‑26 step 4) and `faculty?s` (model text) are encoding glitches; "A7 … unread.A8" (UC‑17) merged items; alternative‑flow numbering gaps (UC‑26/33: A1, A2, A4, A6…) ; §4 table rows missing `|` | – | Fix. | P3 |

### 2.3 `requirements/vision-document.md`

| # | Location | Issue | Suggested change | P |
|---|---|---|---|---|
| V1 | NFR‑USA‑09 and NFR‑USA‑13 | Each ID appears twice with different content. | Renumber (for example USA‑09/USA‑14 and USA‑13/USA‑15). Check the references in the use cases (UC‑32 uses USA‑09). | P3 |
| V2 | NFR‑SEC‑02 | Password ≥ 8 (see S4) | Add the deviation note or align the server. | P1 |
| V3 | NFR‑SEC‑05 | Optional; not implemented (S5) | Mark "not implemented" in the status/notes. | P2 |
| V4 | NFR‑COM‑05 "standard email protocols" | The channel is an HTTP webhook, not SMTP or similar. | Reword to "an external email service". | P2 |
| V5 | §5 Feature 11 "library" | The hub seeds Moodle, Student Portal, Course Registration, Special Programs, Tuition, Handbook (`hub_schema.sql`); `docs/assets/links/link.md` lists other links. There is no "library" link. | Change the example list to the seeded services. | P3 |
| V6 | NFR‑AVA, NFR‑MAI‑05 (90 % coverage), NFR‑PER | Targets, not facts. There is no CI workflow (`.github` holds only Spec Kit agents). | Optionally add a "verification status" column. Not required if the Vision is treated as a target document. | P3 |
| V7 | Version header | "1.1.0, 2026/11/24" while many later rules (UC‑21/22, F7/F10) have changed the use cases. | Bump the version and amendment date when the above edits land. | P3 |

---

## 3. Analysis and design

### 3.1 `analysis-and-design/business-rules.md`

| # | Rule | Issue | Suggested change | P |
|---|---|---|---|---|
| B1 | BR‑ACT‑02, 05, 14; BR‑REG‑02, 05, 24 | Activity‑level capacity (see S2). | Rewrite so that capacity belongs to sessions. BR‑REG‑05: "no session may exceed its capacity". BR‑REG‑24 becomes the general rule. | P1 |
| B2 | BR‑REG‑19 | "must not be later than the activity's **start**" | Code allows up to the latest session end (S3). | P1 |
| B3 | BR‑ACC‑09 | 8 characters (S4) | Add the deviation note. | P1 |
| B4 | BR‑REG‑09 vs UC‑10 | "Students register for an activity as a whole rather than individual sessions" but UC‑10 selects sessions. | Reword: "one registration per activity, linked to the chosen sessions". | P2 |
| B5 | BR‑ACT‑13 | Excess confirmed participants move to the front of the waiting list "(if enabled)" | `ManagerActivityService` sends distinct `capacityWaitlisted` and `capacityCancelled` notices, so the no‑waiting‑list outcome (cancelled) exists. Document that branch. **(verify)** | P2 |
| B6 | Numbering | IDs skipped (BR‑REG‑04/06/23, BR‑ACT‑20–22, BR‑SCO‑21 written as "BR‑SCO‑", BR‑REQ‑xx fine). Two sections are numbered "2.8" (Calendar and Administration). Section 2.9 table uses "Action" as a header instead of Origin/Source. Calendar table lacks a header row. The title has no version/author block. | Number the unnamed rule (BR‑SCO‑21). Renumber the sections. Add the missing header rows. Add the standard Worker/Reviewer/Version block. Leave a note that skipped IDs are intentionally retired, if that is the case. | P3 |
| B7 | Appendix "Activity Categories" CAT‑01…08 | Eight categories with names such as "Academic & Research" | The DB seed (`seed_lookups_and_junctions.sql:60`) defines **10 different** categories ("Academic Workshop", "Arts and Creativity", … "Technology and Innovation"), and migrations may adjust them **(verify the final list in the latest migration)**. | Replace the appendix with the seeded categories, or label it "illustrative examples, not the seeded catalogue". | P2 |
| B8 | Appendix "System‑wide Policies / Specialized Topics" marked "Proposed" | Topic A/B is implemented (`043_required_topic_ab_sessions.sql`, discovery filter). | Remove "Proposed" and cite the implementation. | P3 |
| B9 | Missing rules | Implemented behaviour with no BR: Term/academic‑calendar reference data and programs (specs 011, `047–051` migrations); session rooms and `roomId`; organization hierarchy (`004/005` migrations); per‑faculty appeal windows (`/manager/appeal-windows`); notification preferences (`/notifications/preferences`); idempotency keys and `If‑Match` concurrency for Requests/Function 7. | Add a short BR group "Reference data and calendars" and "Notification preferences", and cross‑reference the appeal windows (BR‑REQ‑06). | P2 |

### 3.2 `analysis-and-design/architecture/*`

All six files claim to reflect `dev` at `95b150f` (2026‑11‑28).

**`tech-stack.md`**

| # | Doc says | Now | Suggested change | P |
|---|---|---|---|---|
| T1 | Next.js 16.4.3 | `16.4.6` (`client/package.json`) | Update. Also list MSW, next-intl, TipTap, react‑markdown, remark‑gfm, openapi‑typescript, read‑excel‑file. | P2 |
| T2 | Frontend dirs `landing, activities, auth, services` | ~28 features (`features/`) | Replace the list or say "see `src/client/src/features`". | P2 |
| T3 | jose signs the `session` cookie; mock Route Handler `/api/auth/login`; `SESSION_SECRET` | Only `app/api/backend/[...path]` remains. Auth is a **browser‑held bearer token** (`libs/token-store.ts`) plus a session‑hint cookie (`libs/session-hint.ts`); `jose` is used only for the hint. | Rewrite §6.1 (two parallel tokens, "not linked yet" no longer true). Remove `SESSION_SECRET`/`NEXT_PUBLIC_DATA_SOURCE`; use `NEXT_PUBLIC_API_MODE=mock\|real`, `ALLOW_DEV_BACKEND_TOKEN`, `DEV_BACKEND_TOKEN`. | P1 |
| T4 | Env table for the frontend | Mock mode uses MSW (`src/mocks`) switched only by `NEXT_PUBLIC_API_MODE`. | Document the mock/real switch. | P1 |
| T5 | Backend: "no Google SDK"; GeminiClient uses REST; classifier/embedding "no code uses them" | `@google/genai` is a dependency. `EmbeddingClient.ts` uses it. `Retriever.ts` and `KnowledgeIndexer.ts` do RAG over pgvector. `TopicClassifier.ts` exists (`GEMINI_DECISION_MODEL`, default `gemini-decision-1`). | Rewrite the Gemini paragraph and delete the "planned: pgvector search / classifier" row in §7. | P1 |
| T6 | Env vars: `GEMINI_CLASSIFIER_MODEL`, `_BACKUP_API_KEY_0,_1…`, host fixed to `db` | Config now reads `GEMINI_DECISION_MODEL`, `GEMINI_EMBEDDING_MODEL`, `DB_HOST/DB_USER/DB_SSL/…`, `AI_DB_*`, `AVATAR_STORAGE_DIRECTORY`, `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY`, `ADMIN_IMPORT_*`, `PHASE_C_*`, `STUDENT_AFFAIRS_OFFICE_ID`, `D3_SCORING_SCOPE_KEY`, `EXTERNAL_EMAIL_SERVICE_URL`, `LOCAL_DB_*`. | Regenerate §6.3 from `config.ts` and `.env.example`. | P1 |
| T7 | `nodemon`, `ts-node` | `tsx` (`npm start` = `tsx src/index.ts`; tests `node --import tsx --test`). | Update. | P2 |
| T8 | New libraries missing | `pdfkit`, `sharp`, `busboy`, `csv-parse`, `read-excel-file`, `pgvector` | Add, with their purpose (PDF export, avatar processing, uploads, CSV/XLSX import). | P2 |
| T9 | Database: "45 core tables", applied manually, "no migration tool", only the hub/AI scripts | `src/db/migrate.sh` plus **72** numbered migrations (`schema_migrations`), `docker-init/00-myhcmus.sh`, rollback scripts, `registration_schema.sql`, `activity_discovery_schema.sql`, ~96 tables (handover §7). Seeds include `seed_*.sql` and `datasets/`. `supabase/` holds a mirrored migration set. | Rewrite §5 (bootstrap order, migrations, test SQL files, `app_runtime` and `ai_gateway` roles). | P1 |
| T10 | `schema_constraints_test.sql` is outdated | Still true (owned by a teammate, issue #10). Several other `*_test.sql` now exist. | Keep the warning; add the other test scripts. | P3 |
| T11 | §7 "Email service: no code sends email" | `EmailClient.ts` + `notificationDeliveryWorker.ts` exist. | Move to the implemented table. State that it is optional/webhook. | P1 |
| T12 | §6.1 roles "frontend uses `admin`; mapping unused" | The client uses `administrator` everywhere (`libs/roles.ts`). | Delete the paragraph. | P1 |
| T13 | §6.2 "no cloud hosting, no CI/CD" | `docker-compose.hosted.yml` (hosted DB, a Render‑style `PORT` comment), `supabase/`. No CI workflow in `.github`. | Describe the hosted Compose profile. | P2 |
| T14 | Missing | jobs (notification worker/reminders, request‑evidence cleanup), file storage volumes (avatars, activity attachments), OpenAPI contract tests. | Add a short "Background jobs and storage" section. | P2 |

**`container-diagram.md`**

| # | Issue | Suggested change | P |
|---|---|---|---|
| C1 | §4.2 endpoint table lists 6 endpoints (legacy `/api/auth/*`, hub, admin services, AI, health). The server exposes ~230 operations under `/api/v1` (OpenAPI), grouped as auth, profile, hub, admin (users, roles, org, reference data, config, imports, audit, reports, training authority), manager (activities, attachments, announcements, imports, reports, registrations, attendance‑result, appeals, non‑activity scores, training sections), student (activities, registrations, calendar, notifications, participation, training scores, requests), `lookups`, AI. | Replace the table by grouped endpoint families and link to `openapi.yaml`. | P1 |
| C2 | §5 "Current state": login `500`s, registration `409`s, forwarder allows only `hub/*`, no activity or AI screens, AI unreachable from the frontend. | All false now (login at `/api/v1/auth/login` is used by the client; the forwarder allow‑list in `libs/backend-path.ts` covers every feature; `/student/assistant` exists). Rewrite or drop this section; keep the "Update rule" if a status table is wanted. | P1 |
| C3 | Email arrow is dashed "not implemented" | A webhook sender exists (`ExternalEmailClient`). Make it solid and "optional, configured by `EXTERNAL_EMAIL_SERVICE_URL`". | P1 |
| C4 | Frontend "Services it provides" = landing, login, dashboards, services pages | Add the full route list (about 55 pages in `app/(public)` and `app/(protected)`). | P2 |
| C5 | "Frontend … Runs on `npm run dev`" | Still true, but also `npm run build` and `next start`. Mention the hosted option if used. | P3 |
| C6 | Database is "accessed through two pools" | Still true. Also add the runtime role (`app_runtime`) and the "private scoring" RLS split, and the file storage volumes (attachments/avatars, outside PostgreSQL). | P2 |
| C7 | Missing container "File storage (volumes)" | Add as a data store or as a note on the backend container. | P2 |
| C8 | Header link `../fe/component-diagram-fe.md` and `../be/component-diagram-be.md` | These files live in `architecture/`, not `fe/` or `be/`. Same wrong path in `CLAUDE.md`-style references (`docs/analysis-and-design/{be,fe,db,client,architecture}`). | Fix the links. | P3 |

**`component-diagram-be.md`**

| # | Issue | Suggested change | P |
|---|---|---|---|
| BE1 | Documents only Auth, AI and Hub. The code has about 33 controllers, ~60 services, ~55 repositories, 40 route modules, 13 middleware, `jobs/`, `ai/` sub‑modules. | Extend the L3 diagram by module group: Session/Auth, Profile and Avatar, Hub, Admin (users/roles/permissions, org and members, reference data, config, imports, reports, audit, training authority), Manager Activities (attachments, announcements, imports, reports/exports), Discovery and Registration, Calendar, Notifications (and worker jobs), Participation/Attendance/Result (Function 7), Training policy scoring, Requests (Function 10), AI (gateway, retrieval, tools, guards, history, logging). | P1 |
| BE2 | §5/§6 "`AuthRepository` is named `InMemoryAuthRepository`… implementation uses PostgreSQL" | `AuthRepository.ts` still declares `class InMemoryAuthRepository` and uses `DbConnection.pool` for some queries, while `CLAUDE.md` calls it "still in‑memory" and legacy. | Clarify "legacy `/api/auth/*` surface (deprecated); the versioned session flow is `SessionV1Route → SessionController → SessionService → IdentityRepository`". | P1 |
| BE3 | Middleware list | Missing `LoadIdentity`, `RequirePermission`, `RequireAdminAccess`, `RequireStudent`, `RequireRequestAccess`, `AttachmentUpload`, `ImportUpload`, `RateLimitMiddleware`. | Add and describe the order (method → token → permission → content type → controller). | P2 |
| BE4 | Response format `ServiceResponse` (`success, statusCode, payload`) | The contract envelope is `{ success, data }` / `ErrorResponse { success, code, message, errors[] }`; the hub and profile adapters differ. | State both formats and which routes use which. | P2 |

**`component-diagram-fe.md`**

| # | Issue | Suggested change | P |
|---|---|---|---|
| FE1 | The header block at the top is a copy‑paste of "Business requirements analysis / Nguyễn Văn Tĩnh v1.1" above the real title. | Remove the duplicate header; use the real worker/reviewer block. | P3 |
| FE2 | §Auth: "Auth Provider uses `mockAuthService` directly; real `AuthService` is not selected" | `AuthProvider` now uses the service factory with the real/mock switch and `token-store`. | Rewrite. | P1 |
| FE3 | Only Activities, Auth, Services features are drawn. | Add the features: dashboard, assistant, calendar, notifications, registrations, requests, student participation and training scores, manager activities/participation/reports, non‑activity scores, admin (users, config, lookups, organizations, reports, audit), profile, settings, i18n, help. Include the data‑flow `component → hook → *.service.factory → real/mock service → api-client`, MSW and the `/api/backend` forwarder. | P1 |
| FE4 | Mentions only `proxy.ts` hint cookie | Also `libs/route-access.ts`, `RequireSession`, token store, the change‑password gate (`mustChangePassword`). | P2 |
| FE5 | "Last Updated: November 19, 2026" | Update after edits. | P3 |

**`deployment-diagram.md`**

| # | Issue | Suggested change | P |
|---|---|---|---|
| D1 | Target: both the frontend **and the Express backend** on Vercel (Vercel Functions), database on Supabase/Vercel Marketplace, notification provider "planned". | The repo has no Vercel configuration. The backend ships as a Docker image (`Dockerfile`; `docker-compose.hosted.yml` mentions a Render‑style `PORT`), with persistent volumes for avatars and attachments (which Vercel Functions cannot provide). Email is a webhook. | Reword as the *actual or intended* deployment, confirm the real hosts with the team, and show the file volumes and the webhook email service. If it remains a "target", label it as such and add the Compose/hosted alternatives. | P1 |
| D2 | Supabase | `src/supabase/` holds the mirrored migrations (`2026113…`). | Mention it as the hosted migration path. | P3 |

**`system-context-diagram.md`**

| # | Issue | Suggested change | P |
|---|---|---|---|
| X1 | Email arrow dashed "planned" | Implemented as a webhook, optional (see C3). | P2 |
| X2 | Otherwise consistent with the Vision (three roles, Gemini, university links). | None. | – |

### 3.3 `analysis-and-design/ai-chatbot/ai-chatbot-design.md` (v0.4.0, 26/11/2026)

| # | Doc says | Code shows | Suggested change | P |
|---|---|---|---|---|
| A1 | §9 endpoints: `/api/ai/me/quota`, `/api/ai/notice`, `/notice/accept`, `/api/admin/ai/usage|requests|flags|settings|knowledge`, per‑user quota | `AIRoute.ts` has only `POST /chat` and `/prompt`. Permissions `ai.usage.read`, `ai.flags.review`, `ai.settings.manage`, `ai.knowledge.manage` are seeded, but I found no handlers and no client screen. The `428` "notice not accepted" step exists in the design but not in the routes or controller. | Add an implementation‑status column (Implemented / Schema only / Not implemented) per section and endpoint. Mark §7.1–7.5 (notice, dashboard, flag review, usage bars UI, knowledge upload) as "tables exist; no endpoint/UI". | P1 |
| A2 | §6.2 tools: `search_activities`, `get_activity`, `get_my_registrations`, `get_my_training_score`, `recommend_activities`, `get_scoring_rules`, `get_hosting_rules`, `get_allowed_venues`, `suggest_score_criterion`, `get_my_managed_activities` | `ToolRegistry.ts` registers: `search_activities`, `get_my_registrations`, `get_my_training_score`, `search_policy`, `search_handbook`, plus display/proposal tools `show_activities` and `propose_registrations`. | Replace the table with the real tool set. The recommendation reason is generated in code (`RecommendationReason`). Registration proposals are a new capability: describe `propose_registrations` (student confirms in the browser) and the `action_result` round trip (`withActionResult`). **Important**, because it conflicts with BR‑NOT‑07 and UC‑06 postcondition "no registration is modified": the assistant can propose, but the student's own client performs the registration. | P1 |
| A3 | §3.3 classifier `gemini-2.5-flash-lite` | Default `GEMINI_DECISION_MODEL=gemini-decision-1` (Decisions API). | Update, and refer to the setup guide. | P2 |
| A4 | §11 delivery plan: phases 3–6 "Next/Planned" | Phases 3 and 5 (guards, signed history, retrieval, tools) are implemented. 4 and 6 mostly not. | Update the status table. | P1 |
| A5 | §12.1 login token design: access 15 min + refresh 7 days, asymmetric signing, BFF cookies, `RefreshToken` rotation | Actual: one HS256 JWT, **1 h**, `sub` = `user_id`, browser‑held bearer, no refresh flow (`AuthService.ts:137`; `libs/token-store.ts`). | Mark as "superseded by the implemented design" and describe it; or move to an "Alternatives considered / future" section. | P1 |
| A6 | §4.4 output checks, 1,500 char cap, per‑IP 30/min | **(verify against `AIGateway`/`RateLimitMiddleware`: only the 10 requests/min per user limit and `AI_MAX_BODY_BYTES = 16 KB` were confirmed)** | Mark unverified controls. | P2 |
| A7 | §1 scope "AI **Student** Assistant" | Also a manager variant. | **Resolved 26/12/2026:** keep the name "AI **Student** Assistant"; there is no manager variant of the chat (see M4). | P2 |
| A8 | Header: "implementation plan in `src/specs/003-ai-assistant-safety`" | Specs `002-ai-prompt-endpoint`, `003-ai-assistant-safety`, `010-rag-section-suggestions` exist. | Add `010` and the knowledge indexer (`ai:index`, `AiKnowledgeRepository`, migrations 012/041/042). | P3 |

### 3.4 `analysis-and-design/client/**`

| # | Issue | Suggested change | P |
|---|---|---|---|
| U1 | `user-flow.md`, `pages/organizer.md`, `pages/common.md` use role **Organizer** (`organizerDashboard`, "Organizer Flow"). Domain rule: only student / manager / administrator. | Rename Organizer → Manager everywhere, and rename `pages/organizer.md` → `pages/manager.md` (fix the anchors). | P1 |
| U2 | Login flow and Common pages include **Forgot Password** and **Reset Password** (sections 2.3/2.4 empty). | No such page or API exists (no route in `app/`, none in OpenAPI). Remove from the flows and `common.md`, or mark as "out of scope". | P1 |
| U3 | Student flows use "**DRS Management**", "Appeals". | The client has `/student/training-scores`, `/student/participation-history`, `/student/requests` (+ `/new`, `/[id]`), `/student/calendar`, `/student/registrations`, `/student/assistant`. DRS is a legacy term. | Replace "DRS" with Training Scores / Participation History; make "Requests" the appeal entry. Add Notifications, Settings, Profile, Change Password, Forbidden, Help (4 pages), About, Public activity detail. | P1 |
| U4 | Manager flow: "Registration Management: Review / Approve / Reject" | Registration is automatic; managers can only view and cancel. Approval was removed (`Changes.md` D). | Replace by "View / Cancel". | P1 |
| U5 | `pages/*.md`, `3.2.x`, `3.3.x` are headings with no content (admin/manager/common). | Fill from the routes: manager (dashboard, activities (+new/import/[id]), activity‑discovery, registrations, attendance‑result (+session), appeals (+windows, [id]), non‑activity scores, reports); admin (dashboard, users (+new/import/[id]), organizations, locations, calendars, configuration, services, reports, audit logs). | P1 |
| U6 | `pages/student.md` only documents "University Services". | Document the pages above. | P2 |
| U7 | Missing flows | Forced password change, session expiry/redirect (`mustChangePassword`), language switch, notification preferences, attachments/inline images. | Add. | P2 |

### 3.5 `analysis-and-design/db/*`

| # | Issue | Suggested change | P |
|---|---|---|---|
| DB1 | Two files: `business-requirement.md` (v?) and `business-requirements.md` (v1.2.0). They differ: `Semester(academic_year, term)` vs the real `quarter_academic_year` (`schema.sql:82`); appeal routing text; UC‑21 eligibility text. The singular one is older. | Delete or archive the singular file; update `docs/tests/db-schema.md` and specs that point to it. | P1 |
| DB2 | `business-requirements.md` models ~45 entities | The DB has ~96 tables. Additional groups: reference data (programs, academic years, term calendars, terms, campuses/buildings/rooms), organization hierarchy and members, session/room, attendance lists and versions, participation versions, activity award claims, training policy (versions, sections, evidence, assessments), requests (workflow, revisions, assignments, evidence, appeal windows, faculty authority), notification preferences/deliveries, AI tables. | Add an "Implemented schema (as of d3.2‑v15)" section or a separate current ERD/data dictionary. Keep the original as the baseline analysis. | P1 |
| DB3 | Relationship/constraint lists | `RefreshToken` still exists in `schema.sql`, but no code issues refresh tokens (login is a single 1 h JWT), so the table is unused. Check any `reviewer`‑style leftovers. | Note the table as reserved/unused, or drop it from the model. | P2 |
| DB4 | `br-gap-analysis.md` | A completed gap analysis (DB‑01…DB‑18) written against the 27‑table baseline, still reads as open ("Gap", "Recommended changes", "Open questions"). | Add a banner "Historical: resolved by specs 001–003; see `business-requirements.md`", plus a resolution status per item. | P2 |
| DB5 | Both files lack the project's "Version/Amendment" consistency | Bump after edits. | P3 |

### 3.6 Implementation notes already under `docs/`

| File | Issue | Suggested change | P |
|---|---|---|---|
| `analysis-and-design/training-policy-implementation.md`, `handbook-policy-implementation.md`, `scoring-policy-integration-handover.md` | Mostly current (they were written against the F7/F10 work, and the handover cites a 13 Dec 2026 inventory). The handover contains time‑bound "outstanding work" (§8.1) and a "merge dependency" cutover (§6). | Re‑check §6/§8.1 against the merged state (migrations 031–046 are in the tree). Convert completed items to history. **(verify)** | P2 |
| `analysis-and-design/activity_register/activity_register_feat_spec.md` | An AI prompt ("Mandatory instructions for Copilot Agent"), not a feature specification. The registration feature has since been built (spec 006). | Move to `docs/guides/` or archive, or replace it with a link to `src/specs/006-activity-registration`. | P2 |

---

## 4. API contract (`docs/api/`)

### 4.1 `openapi.yaml` (v1.14.0)

| # | Issue | Evidence | Suggested change | P |
|---|---|---|---|---|
| O1 | **`POST /auth/login` and `POST /auth/logout` are not in the contract.** Only `GET /auth/me` is. The tag text says "login/logout pending API‑GAP‑002". | `SessionV1Route.ts` serves `/api/v1/auth/login`, `/me`, `/logout`; the comment there cites "openapi.yaml /auth/login". `client/src/features/auth/services/*` and `libs/backend-path.ts` call them. | Add both operations (request `{email,password}`, response as `/auth/me` plus the token, `ACCOUNT_DISABLED`, `mustChangePassword`), and close API‑GAP‑002. Mention the legacy `/api/auth/*` as deprecated. | P1 |
| O2 | 41 operations carry `x-implementation-status: planned`, and the intro says "All 18 operations require server implementation before client wiring" (Requests) and "Planned operations require applicable owner integrations". | The Requests routes are mounted (`RequestFilingRoute`, `RequestEvidenceRoute`, `StudentRequestRoute`, `RequestStaffRoute` → `/api/v1/requests`, `/manager/appeals`, `/manager/appeal-windows`), and the client uses them. `/manager/training-score-evidence/*`, `/manager/attendance-result/*` (versions, proposal, export) and `/training-scores/me/*policy*` are mounted. | Remove the `planned` flag on the operations that exist (Requests: all 18, training‑score‑evidence: options/records/previews, attendance‑result versions/proposal/export). Rewrite the intro paragraphs in present tense. Keep a flag only for operations that are truly absent. | P1 |
| O3 | **Planned operations that are *not* served** and look superseded: `GET /training-scores/me`, `GET /training-scores/me/criteria/{id}/contributions`, `/manager/non-activity-scores/{criteria,previews,…}`, `/manager/non-activity-score-previews/*`, the `participation-review/verify|verifications` and `participation-export` operations (already `deprecated`). | `StudentParticipationRoute` serves only `/participation/me[/{id}]` and `/training-scores/me/semesters`; `StudentTrainingPolicyScoreRoute` serves `current-policy-summary`, `policy-summary` and `policy-contributions`; `TrainingEvidenceRoute` serves `/non-activity-scores/faculties|semesters` and `/training-score-evidence/*`. **However, the client still calls `GET /training-scores/me?…` (`features/dashboard/services/student-overview.service.ts:21`, `features/student-training-scores/training-scores-api.ts:28`) and `/…/criteria/{id}/contributions`.** | For the contract: mark them `deprecated` with a pointer to the replacements, or remove them. Separately raise with the team that the student dashboard and training‑score view still request an unserved path in real mode. **(verify in a real run)** | P1 |
| O4 | Deprecated Function‑7 routes are served only as "retire…" writers (`retireSessionWriter`, `retirePreviewWriter`) | – | Document the response a caller receives (status/code) in each `deprecated` operation. **(verify)** | P2 |
| O5 | `GET /activities/landing` and `/activities/open` | The landing view is used by the client (`api.get("/activities/landing")`) and routed in `ActivityDiscoveryRoute`. `/activities/open` is in the contract; **`/activities/landing` is not** (confirmed: no path entry in `openapi.yaml`). | Add `GET /activities/landing` (landing preview used by the client). | P1 |
| O6 | `/admin/training-assessments` | Mounted by `createTrainingPolicyRoute` (`app.ts:464`); not in the contract paths. | Add or document why it is internal. **(verify)** | P2 |
| O7 | Header says the contract covers "three functional groups… plus manager Activity Management"; the file is now the full contract (229 operations). | – | Rewrite the `info.description` summary and the `tags` descriptions ("Planned Function 7 wire contracts", "Current session context (login/logout pending…)"). | P2 |
| O8 | `newPassword.minLength: 6` vs docs 8 | See S4. | Keep, but cross‑reference the decision. | P2 |
| O9 | Health and root endpoints (`GET /health`, `GET /`), `/api/v1/ai` alias and the legacy `/api/auth/*` | Not in the contract. | Mention in the description as out‑of‑contract operational endpoints. | P3 |
| O10 | Size and structure | 20,107 lines, one file, plus `index.html` (Swagger UI). | Consider splitting by tag or adding a generated table of contents to `openapi-changes.md`. | P3 |

### 4.2 `openapi-changes.md`

| # | Issue | Suggested change | P |
|---|---|---|---|
| OC1 | Header says statuses are `PROPOSED / accepted / rejected / deferred`, but almost every API‑GAP entry (e.g. API‑GAP‑002 auth lifecycle) still reads "`PROPOSED / awaiting backend agreement`" although implemented. | Update each status to `accepted (implemented in <spec/version>)`. Keep the history. | P1 |
| OC2 | Version 1.14.0 says "Planned: the operations are published before the server implements them (PR b)". | `ReferenceDataRoute.ts` and `/api/v1/admin/{programs,…}` are mounted, and the client forwards them. Change to "implemented". | P1 |
| OC3 | Version headings repeat (several "1.7.0", "1.8.0" in different sections; the bottom block restarts at 1.6.0). The header says the contract version is 1.14.0 but there are two numbering lines. | Add a single chronological index (version, date, spec, status). | P2 |
| OC4 | API‑GAP‑008 / 009 etc. | Confirm resolved and mark. | P3 |

---

## 5. Guides, README and tests

| # | File | Issue | Suggested change | P |
|---|---|---|---|---|
| G1 | `guides/ai-assistant-setup.md` §4 | Tells the reader to `docker cp` and run `schema.sql → ai_schema.sql → seed.sql → hub_schema.sql` by hand. `docker compose up` now bootstraps the database automatically on an empty volume (`db/docker-init/00-myhcmus.sh`: schema → AI → seed → hub → registration → migrations → discovery → rest). Running the manual steps on top fails with "database already exists" or duplicates. The manual sequence also omits `registration_schema.sql`, `migrate.sh` and the 72 migrations. | Replace §4 with "first start applies everything; to reset, ask before `docker compose down -v`". Keep a manual fallback that matches `00-myhcmus.sh`. | P2 |
| G2 | same, §5 | Uses `SEED-STUDENT-1` and the dev token script; fine, but also state the real logins (`student1@example.com`, `DemoPassword123!`) and that a real login (`POST /api/v1/auth/login`) is the normal path. | Add. | P2 |
| G3 | same | Lists `GEMINI_BACKUP_API_KEY_0..2` and "Supabase hosted" notes; `.env.example` shows `GEMINI_BACKUP_API_KEY`. | Make the variable names match `server/.env.example`. | P3 |
| G4 | `guides/manager-ai-training-score-assistant.md` | Current and consistent. Its existence supports M4/A7. | Link it from the AI design and UC‑06. | P3 |
| G5 | `README.md` (repo root; outside `docs/`) | "Build: TBA". Installation points only to the restricted F7/F10 flow. It calls the staff role "**organizers**". | Add the standard run steps (`docker compose up --build`, client `npm run dev`, mock vs real, demo logins). Replace "organizers" with "activity managers". | P2 |
| G6 | `management/devtools-and-process.md` | Link to `weekly-reports.md` does not resolve (the files are `management/reports/PAx/weekly-reports.md`). Tool list omits Docker/Compose, PostgreSQL, Vitest/MSW, OpenAPI/Swagger, Supabase, Gemini. States "Spec Kit setup will begin in PA2". | Fix the link; add the missing tools or link to `tech-stack.md`. | P3 |
| G7 | `tests/db-schema.md`, `tests/fg05-*.md`, `tests/fg13-*.md` | Baseline `origin/dev (6cf8657)`. `db-schema.md` states 45 → 52 tables and "41 migrations"; it points to the singular `business-requirement.md`. The `fg13` test lists the commands for the pre‑i18n dashboards. | Refresh the baseline commit and counts (72 migrations, ~96 tables), point to `business-requirements.md`, and re‑run the listed test commands. | P2 |
| G8 | `guides/spec-kit-convention.md`, `vercel-spec-kit.md` | I only skimmed these. The project actually uses `.specify` + `.claude`/`.github` skills (`speckit-*`, including `speckit-converge`). | Verify that the commands/skills named match. **(verify)** | P3 |

---

## 6. Management documents

### 6.1 `management/Changes.md`

| # | Issue | Suggested change | P |
|---|---|---|---|
| CH1 | §D (2nd submission) says "Added **UC‑33 – Manage Non‑Activity Training Scores**". The current specification names that capability **UC‑22**, and uses **UC‑33** for "Appeal non‑activity training score". | Correct §D, and add a 3rd/4th‑submission section that records: UC‑21 renamed, UC‑22 re‑scoped, UC‑33 added, session‑only capacity, request windows, reference data. | P1 |
| CH2 | §B says NFR‑COM‑06 sets **5 MB**. The Vision, UC‑03/25/26 and the code use **10 MB** (`MAX_AVATAR_BYTES`, `MAX_ATTACHMENT_BYTES`). | Add a later entry "raised to 10 MB". | P2 |
| CH3 | The file stops at the 3rd submission. | Add later sections for the changes that happened since (see CH1) or state that the log ends. | P2 |

### 6.2 `management/project-plan.md`, `project-proposal.md`

Mostly planning artifacts. Check the scope list against the delivered features (13 feature groups are delivered, plus the reference‑data work). No factual mismatches found beyond the milestone dates, which Jira owns. (P3)

### 6.3 `docs/handbook-policy-implementation.md`, `docs/reflective-report.md`

Not compared in detail. `reflective-report.md` is retrospective; leave it.

---

## 7. Cross‑cutting terminology and consistency

| # | Issue | Suggested change |
|---|---|---|
| X‑1 | "Organizer" appears in `user-flow.md`, `pages/*.md`, `README.md`, and in older diagrams. | Replace with "Activity Manager / Manager" (domain rule). |
| X‑2 | "DRS", "Appeals" as a student area. | Use "Training scores", "Participation history", "Requests (recognition and appeals)". |
| X‑3 | Role code `administrator` (API/DB/client) vs "admin" (URL `/admin`, mock account `admin@`). | State once that `/admin` is the URL area for role `administrator`. |
| X‑4 | "Semester" (database/API) vs "Term" (new reference data: academic year → term calendar → terms). The change log says the Term↔Semester link is an open team decision. | Add a glossary entry and a business rule about how scoring semester relates to term. |
| X‑5 | "Function 7", "Function 10", "Phase C/D", "D3", "Q08", "R25/R26", "DB‑01…" | These are internal work‑package names. Add a glossary in `docs/` (or in the Vision) mapping them to use cases (F7 = UC‑21/22/24; F10 = UC‑25/26/27/28/33). |
| X‑6 | File naming and links | `docs/analysis-and-design/{be,fe}/` is referenced in several docs, but the files are in `architecture/`. Fix links. |
| X‑7 | Version/amendment blocks | Many documents still carry 2026‑11 amendment dates. Bump them when edited. |

---

## 8. What I checked and found consistent (no change needed)

- Three roles and one role per account (`libs/roles.ts`, `admin/users/{id}/role`).
- FIFO waiting list restricted to single‑session activities (`RegistrationService.offersWaitlist`), 72 h default cancellation (`DEFAULT_CANCELLATION_HOURS`), three‑day reminders (`notificationReminders.ts`, 72‑hour window), 120 h verification deadline with 24 h reminder and overdue notices.
- Avatar JPG/PNG ≤ 10 MB (`validateAvatar.ts`); attachments ≤ 10 MB (`fileSignature.ts`); UC‑26 evidence PDF/JPG/PNG ≤ 10 MB.
- Follow/unfollow (`/activities/{id}/follow`), `.ics` calendar export (`/calendar/export`), in‑app notifications with read state and preferences, CSV/XLSX imports for users, config and activities, audit logs, admin reports (four areas), Hub CRUD with `ETag`/`If‑Match`.
- Vietnamese/English with Vietnamese default (`next-intl`, `messages/vi.json|en.json`, `i18n/config.ts`).
- Help area (FAQ, getting started, activities, training score) exists under `app/(public)/help` (UC‑09).
- Docker/Compose ports (8080, 5432), Node 22, PostgreSQL 18 + pgvector image, Express 5, React 19.3, Gemini model env vars.

---

## 9. Items noticed in documents I did not review in depth (for the owners to decide)

- `docs/ai-report/**` and the PA reports are logs; no change recommended. The `*.original.md` duplicates in `ai-report/` could be archived.
- `docs/fixtures/*` (`.mjs`, `.csv`, `.pdf`) are demo and prepare scripts. Add a README stating their purpose and the commands that use them (`src/local-f7-f10.ps1`, `docker-compose.f7-f10-local.yml`).
- `docs/assets/hcmus-training-score-policy.json`, `training-score-rules.json`, `handbook-catalogue.json` feed the knowledge index and the policy seed. Document the link to `src/db/datasets` and the `ai:index` script in one place.
- The root `f7-f10-post-merge-database-resolution-plan.md` sits outside `docs/` and appears to be a working note; decide whether to move it under `docs/management/` or delete it when done.

---

## 10. Recommended order of work

1. **Contract first (matches the project's contract-first rule):** O1, O2, O3, OC1, OC2.
2. **Requirements:** S1–S4, S6, M1, CH1 (UC‑33 and capacity are the biggest semantic corrections), then BR B1–B4.
3. **Architecture set:** rewrite `tech-stack.md`, then `container-diagram.md` §4–5, then the two component diagrams, deployment, system context.
4. **AI design:** add the status column and the real tool list (A1, A2, A4, A5).
5. **Client flows/pages:** U1–U6.
6. **DB docs:** retire the singular file (DB1), add a current schema summary (DB2).
7. **Guides/README/tests/Changes:** G1–G7, CH2–CH3.
8. Editorial P3 items last, in one pass.

### Decisions needed from the team before editing

1. **Password minimum:** keep the 6‑character server minimum and document it, or raise the server to 8?
2. **Student training‑score endpoints:** is `GET /training-scores/me` meant to be served (and the contract kept), or should the client move fully to the `policy-summary` endpoints and the old paths be deprecated?
3. **Manager registration edits (UC‑14 A2/A11):** descope from the use case, or keep as a future item?
4. **Deployment target:** which host actually runs the backend (Vercel Functions as in the diagram, or a container host)?
5. **Optional NFR‑SEC‑05 (lockout/idle timeout):** declared out of scope, or still planned?
6. **Activity categories:** which list is authoritative (the BR appendix CAT‑01…08 or the 10 seeded ones)?
