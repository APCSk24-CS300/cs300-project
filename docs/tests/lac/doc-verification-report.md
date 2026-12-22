# Documentation Verification Report (`chore/lac-verify-docs`)

- **Branch**: `chore/lac-verify-docs` (branched from `dev`)
- **Date**: `2026-12-22`
- **Scope**:
  1. Chronological renumbering of all 20 Spec-Kit feature folders in `src/specs/`.
  2. Refactoring of `docs/tests/` into `docs/tests/lac/` plus consolidated UC-grouped audit log ([`spec-kit-test-case-review-log.md`](spec-kit-test-case-review-log.md)).
  3. Verification and atomic updates of 6 architecture, requirements, guide, and handover documents against current `dev` state.

---

## 1. Spec-Kit Folder Renumbering (`e0ff13aa`)

All 20 folders under `src/specs/` were renumbered strictly by their earliest Git creation commit (`git log --diff-filter=A --follow`):

| New Name | Previous Name |
| --- | --- |
| `001-align-business-schema` | `002-align-business-schema` |
| `002-resolve-business-gaps` | `001-resolve-business-gaps` |
| `003-align-updated-schema` | `003-align-updated-schema` |
| `004-ai-prompt-endpoint` | `002-ai-prompt-endpoint` |
| `005-ai-assistant-safety` | `003-ai-assistant-safety` |
| `006-profile-management` | `004-profile-management` |
| `007-university-service-hub` | `004-university-service-hub` |
| `008-core-constraint-test` | `005-core-constraint-test` |
| `009-activity-registration` | `006-activity-registration` |
| `010-system-admin` | `006-system-admin` |
| `011-activity-management` | `007-activity-management` |
| `012-activity-discovery` | `007-activity-discovery` |
| `013-permission-model` | `008-permission-model` |
| `014-calendar-management` | `008-calendar-management` |
| `015-notification-management` | `009-notification-management` |
| `016-participation-training-scores` | `001-participation-training-scores` |
| `017-homepage-overview` | `010-homepage-overview` |
| `018-requests-system` | `010-requests-system` |
| `019-rag-section-suggestions` | `010-rag-section-suggestions` |
| `020-admin-reference-data` | `011-admin-reference-data` |

No production test code loads files from `src/specs/` by path (existing references are comments only). Pinned migration files (e.g., `012_ai_policy_knowledge.sql`) were intentionally left unmodified to preserve SHA-256 plan integrity.

---

## 2. Test Review Documentation Refactor (`f7654769`)

- Moved `docs/tests/db-schema.md`, `docs/tests/fg05-activity-discovery.md`, and `docs/tests/fg13-homepage-overview.md` into `docs/tests/lac/` and updated internal spec folder references to the renumbered names.
- Authored [`docs/tests/lac/spec-kit-test-case-review-log.md`](spec-kit-test-case-review-log.md) following `spec-kit-test-case-review-log-by-uc.md` (with the hypothetical example row removed and every row backed by concrete file paths and commit hashes across `UC-01`, `UC-03`, `UC-04`, `UC-05`, `UC-06`, `UC-10`, `UC-11`, `UC-13`, `UC-17`, `UC-32`, and DB Schema `001`–`003`).

---

## 3. Document-by-Document Verification & Atomic Commits

| Commit | Document | Key Findings & Updates Applied |
| --- | --- | --- |
| `9d246472` | [`docs/analysis-and-design/architecture/deployment-diagram.md`](../../analysis-and-design/architecture/deployment-diagram.md) | Stack versions (`Next.js 16.4.6`, `React 19.3.0`, `Express ^5.2.1`, `Node 22`) verified accurate. Updated notification node from *"Planned: provider TBD"* to the implemented `ExternalEmailClient` HTTP webhook (`EXTERNAL_EMAIL_SERVICE_URL`, `idempotency-key`, 30s timeout) with background workers (`notificationDeliveryWorker.ts`, `notificationReminders.ts`) and `/app/data/avatars` volume. |
| `1880a87b` | [`docs/guides/vercel-spec-kit.md`](../../guides/vercel-spec-kit.md) | Fixed amendment date typo (`2026/15/10` → `2026/10/15`, bumped to `2.1.0`), updated `.specify` → `src/.specify/` (`50d7b8e2`), `specs/` → `src/specs/` (`001`–`020`, `e0ff13aa`), clarified monorepo layout (`src/client/` Next.js & `src/server/` Express vs static `index.html`), and fixed `task.md` → `tasks.md`. |
| `ad810d2b` | [`docs/analysis-and-design/business-rules.md`](../../analysis-and-design/business-rules.md) | Updated `BR-SCO-18` from legacy caps (`20, 25, 20, 25, 10, 20`) to handbook policy `hcmus-1028-2020-handbook-v1` (`30, 20, 25, 25, 30` + uncapped signed Category 6 deductions incl. rule `6.4`: `-20` / `-10`, clamped `[0, 100]`); fixed missing ID `BR-SCO-` → `BR-SCO-21`; fixed duplicate section heading `2.8` → `2.9` / `2.10`; documented `AuthService.ts` 6-char Unicode minimum under `BR-ACC-09`; documented mandatory sessions (`BR-ACT-14`) and 72h closing-soon reminders for unregistered eligible students (`BR-NOT-01`); removed duplicate `V Feature 8;` citation. |
| `9fb90caf` | [`docs/analysis-and-design/db/business-requirements.md`](../../analysis-and-design/db/business-requirements.md) | Fixed stray punctuation in `Semester` row and `faculty?s` → `faculty’s`; updated `User.status` → nullable `is_active`; updated `Activity` and `ActivitySchedule` columns (nullable `capacity`, `second_semester_id`, `scoring_semester_id`, `cancellation_deadline`, `waitlist_enabled`, `min_attended_sessions`, `topic`, policy classification fields, `access_mode`, `access_link`, `is_mandatory`); added runtime alignment note covering `002_system_admin.sql` single-role `UNIQUE (user_id)` and migrations `010`, `019`–`044` (`migration-plan-v9.tsv`). |
| `36c70646` | [`docs/requirements/vision-document.md`](../../requirements/vision-document.md) | Fixed duplicate NFR IDs (`NFR-USA-09` → `NFR-USA-14`, `NFR-USA-13` → `NFR-USA-15`), fixed typos (`provides a clear messages`, `actitivies`), and noted `AuthService.ts` 6-character minimum under `NFR-SEC-02`. Verified `NFR-LOC-01` (`vi` default locale) matches `src/client/src/i18n/config.ts`. |
| `b72519b5` | [`docs/scoring-policy-integration-handover.md`](../../scoring-policy-integration-handover.md) | Updated baseline from `fix/f7-f10-database-integration` / `migration-plan-v4.tsv` (`037`) to `dev` through `044` (`migration-plan-v9.tsv`, including `038` localization, `039`–`042` AI views & published points, and `043`–`044` Topic A/B mandatory sessions), and documented `TrainingPolicyEvaluator.ts` `civicOrientationDeduction()` (`6.4` rule `-20` / `-10` without double-counting). |

---

## 4. Remaining Open Follow-Ups (Not Changed on This Branch)

- **Password minimum length mismatch**: `BR-ACC-09` and `NFR-SEC-02` specify **8** characters, while `src/server/src/services/AuthService.ts:191` enforces **6** Unicode characters (`AuthService.test.ts:212` tests this). Align code and tests if the team enforces 8 characters.
- **Duplicate DB requirements file**: Both `docs/analysis-and-design/db/business-requirement.md` (older) and `docs/analysis-and-design/db/business-requirements.md` (current, updated here) exist in the repository; consider retiring the older singular file in a separate cleanup PR.
- **Code/test defects documented in group reviews**: See §5 of [`db-schema.md`](db-schema.md), [`fg05-activity-discovery.md`](fg05-activity-discovery.md), and [`fg13-homepage-overview.md`](fg13-homepage-overview.md).
- Untracked template `spec-kit-test-case-review-log-by-uc.md` at the repository root was left untouched.
