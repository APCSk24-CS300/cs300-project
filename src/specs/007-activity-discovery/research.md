# Activity Discovery research

Sources: `docs/requirements/use-case-specifications.md` UC-04/UC-05, `docs/requirements/vision-document.md` NFR-LOC-03/04 and NFR-PER-02, `docs/analysis-and-design/business-rules.md` BR-ACT-02/05/07–12/15/17/18/23, `src/db/schema.sql`, and `origin/feat/activity-registration`.

## R1 — Authoritative scope

**Decision:** Include Students and Activity Managers in discovery; support the UC-04 filters and detail fields, and UC-05 follow plus follower eligibility for UC-17 updates. **Rationale:** These are explicit main and alternative flows in the source use cases. **Alternatives considered:** The previous title/category/semester-only scope; rejected because it omits required actors, filters, announcements, and notifications.

## R2 — Shared activity detail and UI

**Decision:** Treat Activity Registration's `GET /activities/{activityId}` and `ActivityRegistrationView` as the base. Compose Discovery metadata into its response and extend the left detail content; retain its `RegisterPanel` and registration rules. Keep `/activities/open` registration-owned; add `GET /activities` for the full visible catalog. **Rationale:** Khoi's route is mounted first and would shadow a second detail GET. His panel already handles registration states. **Alternatives considered:** Two detail routers/pages; rejected for route shadowing and duplicate UI logic.

## R3 — Domain gaps and additive storage

**Decision:** Reuse Activity, ActivitySchedule, ActivityEligibility, ActivityScore, Semester, ActivityFollow, ActivityAnnouncement, Notification, and NotificationDelivery. Add only missing discovery fields through an additive migration: specialized topic, faculty/year eligibility range, session format and campus/room/online access, and optional unlimited capacity representation if required by current publication rules. Existing rows receive explicit neutral defaults. **Rationale:** Base schema lacks several BR-ACT-02/05/18 fields; omitting them would make UC-04 detail and filters untestable. **Alternatives considered:** Parse free-text eligibility/location; rejected as unreliable for filtering and validation. Changing original schema destructively; rejected to preserve existing data and registration work.

## R4 — Vietnamese search and dates

**Decision:** Normalize search terms and stored text for accent-insensitive matching, preserving the original UTF-8 text for display. Use Vietnam time with `dd/MM/yyyy` and 24-hour formatting in Discovery. **Rationale:** NFR-LOC-03/04 is explicit. For the small existing activity catalog, query-time normalization is sufficient; revisit indexing only if measured performance misses NFR-PER-02. **Alternatives considered:** Lowercase only; fails searches without diacritics.

## R5 — Permission and follower updates

**Decision:** Give both Student and Activity Manager read access to visible catalog/detail while keeping follow writes and followed state student-owned. Use the existing follow relation as the recipient source for UC-17 notification creation when a later relevant activity event occurs. Display announcements now; leave notification delivery and inbox UI with UC-17. **Rationale:** Matches UC actors and BR-ACT-09/10/12/15 without duplicating UC-17 delivery logic. **Alternatives considered:** Reuse `registration.create` for every read; excludes managers. Create a notification on Follow itself; UC-05 calls for future relevant updates, not an immediate notification.

## R6 — Existing technology and design

**Decision:** Extend the repository's current Next.js/React client, TypeScript/Express server, and PostgreSQL schema using shared page and UI components. No new runtime dependency is needed for the feature; use the database's existing text search support or a small normalization function. **Rationale:** The user's direction explicitly requires existing pages and components. The constitution lists Flutter, while the actual client and Activity Registration branch are Next.js; this plan follows the established codebase and records that mismatch. **Alternatives considered:** Introduce a new Flutter client; conflicts with the requested existing pages and would duplicate the working UI.
