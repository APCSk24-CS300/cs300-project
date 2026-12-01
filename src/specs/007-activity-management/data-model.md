# Data Model: Activity Management (007)

All changes are in `src/db/activity_schema.sql`: additive and idempotent (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`), run after `admin_schema.sql`, safe to run twice. No existing schema or seed file is rewritten. A pre-flight block stops with a clear message if existing rows would break a new rule.

## Changed tables

### `Activity` (existing)

| Column | Change | Notes |
|---|---|---|
| `capacity` | drop `NOT NULL` | NULL = unlimited; a limited value stays positive (existing check) |
| `category_id`, `semester_id`, `registration_opens_at`, `registration_closes_at` | drop `NOT NULL` | a draft may be saved before it is complete; the new check `activity_complete_unless_draft_check` keeps all four required for every status except `draft` and `cancelled` (D-033) |
| `second_semester_id` | add `INT NULL REFERENCES "Semester"` | the next consecutive semester, or NULL |
| `scoring_semester_id` | add `INT NULL REFERENCES "Semester"` | must equal `semester_id` or `second_semester_id`; backfilled from `semester_id` |
| `topic` | add `TEXT NOT NULL DEFAULT 'neither'` | `a`, `b`, `neither` |
| `cancellation_deadline` | add `TIMESTAMPTZ NULL` | calculated by the server only (D-001); backfilled |
| `waitlist_enabled` | add `BOOLEAN NOT NULL DEFAULT FALSE` | single-session activities only (service rule) |
| `min_attended_sessions` | add `INT NULL` | 1 to session count (service rule) |
| `version` | add `INT NOT NULL DEFAULT 1` | ETag |
| `updated_at` | add `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

`semester_id` stays the first semester, so existing queries keep working. Cross-row rules (consecutive semesters, scoring semester in range, waitlist only for one session, minimum attended sessions, schedule containment) cannot be column checks; the service enforces them, as `schema.sql` already says for publication readiness.

### `ActivitySchedule` (existing, called a session in the UI)

| Column | Change | Notes |
|---|---|---|
| `location` | drop `NOT NULL` (keep the non-blank check when present) | online sessions have no place |
| `access_mode` | add `TEXT NOT NULL DEFAULT 'offline'` | `online`, `offline`, `hybrid` |
| `access_link` | add `TEXT NULL` | required for online and hybrid (service rule) |
| `capacity` | add `INT NULL` | optional session capacity, positive when set |

Rule: online has a link and no location requirement; offline has a location; hybrid has both (BR-ACT-18). Index on `(activity_id, starts_at)` added if missing.

### `ActivityAnnouncement` (existing)

No column change (no editing, D-004). Indexed on `(activity_id, published_at DESC)` if missing.

### `Notification` (existing)

Add a partial unique index `(recipient_user_id, announcement_id) WHERE announcement_id IS NOT NULL` so a retry cannot double-notify. The migration first checks that no duplicates exist.

### `ImportSession` (existing, admin migration)

The manager import stores its sessions here through its own repository; the admin application code does not know the new value and refuses such sessions (D-015). The `resource` check currently lists `users`, `user-role`, `score-criteria`, `activity-categories`. The migration drops that constraint by name and re-adds it with `activities` included (inside a `DO` block that skips the work if `activities` is already allowed). No column, index or row change. Review rows for activities are stored in the existing `rows` JSON (one entry per file row with `status`, `errors[]` and the parsed values).

## Notifications created by this feature (D-018)

Student-facing text is Vietnamese. (The current seed notifications are English; D-018 is a product decision to use Vietnamese, and the English seed rows are not touched.) Tests assert the type code, the recipient set and that the message contains the activity title; they do not assert the full sentence.

| Event | `Notification.type` | Message template (Vietnamese) | Recipients |
|---|---|---|---|
| Schedule or location change of a published or ongoing activity | `activity_schedule_changed` | `Hoạt động “{title}” đã thay đổi lịch hoặc địa điểm. Vui lòng xem thông tin mới.` | Confirmed, waitlisted, followers |
| Cancellation of the activity | `activity_cancelled` | `Hoạt động “{title}” đã bị hủy.` | Confirmed, waitlisted, followers |
| Capacity reduction, moved to the waiting list | `activity_capacity_waitlisted` | `Do hoạt động “{title}” giảm số lượng chỗ, đăng ký của bạn được chuyển sang danh sách chờ.` | The affected registrants only |
| Capacity reduction, cancelled (waiting list off) | `activity_capacity_cancelled` | `Do hoạt động “{title}” giảm số lượng chỗ, đăng ký của bạn đã bị hủy.` | The affected registrants only |
| Announcement published | `activity_announcement` (the code the seed already uses) | `Thông báo mới từ hoạt động “{title}”: {announcementTitle}` | Confirmed, waitlisted, followers |

Each notification also gets a pending email `NotificationDelivery` row. `activity_id` is set on all of them and `announcement_id` on the announcement type. A person who is both registered and a follower gets one notification per event.

## New table

### `ActivityEligibleYear`

| Column | Type |
|---|---|
| `activity_id` | `TEXT NOT NULL REFERENCES "Activity"` |
| `enrollment_year` | `INT NOT NULL CHECK (enrollment_year > 0)` |
| | `PRIMARY KEY (activity_id, enrollment_year)` |

The column holds the enrollment year (for example 2024), not the year of study (D-017). No rows means every year is eligible. `ActivityEligibility` (faculties) is unchanged: no rows means every faculty.

## Permission

`INSERT` into `"Permission"` the code `activity.reports.view` ("View activity reports for the manager's department"), `permission_id` = next free id, then grant it to the `manager` role in `"RolePermission"`. Not granted to students or administrators. No other permission changes.

## Relationships used by scope checks

- Activity write: `ActivityManage(activity_id, user_id)` for the manager, and an active `OrganizationMember` (`ends_at IS NULL OR ends_at > now()`) for the activity's `organization_id`.
- Department report: active `OrganizationMember` for the requested `organization_id`.
- Recipients: `Registration` with `status IN ('confirmed','waitlisted')` plus `ActivityFollow`, distinct by user.

## Audit

Rows go to the existing `AuditLog` through the existing audit repository: `entity_type` `activity` or `activity_announcement`, `entity_id` the id, `action` one of `create`, `update`, `publish`, `transition`, `capacity_reduction_confirmed`, `announcement_publish`, `access_denied`, `reason` a short text (required by the table), `before_values` and `after_values` JSON of the changed fields only (never tokens or personal data beyond ids).

## State transitions (BR-ACT-06)

```text
draft -> published -> ongoing -> completed
draft | published | ongoing -> cancelled
completed, cancelled: terminal (no edits, no transitions)
```

Visible to students: `published`, `ongoing`, `completed`, subject to eligibility. A cancelled activity that was never published is not visible; a cancelled activity that was published stays readable with a cancelled badge.

## Validation summary (server)

| Rule | When | Error |
|---|---|---|
| title, category, organization required | save | 400 `VALIDATION_FAILED` |
| each session start < end | save | 400 |
| registration opens < closes | save | 400 |
| limited capacity positive; unlimited has none | save | 400 |
| semesters: at most two, consecutive; scoring semester is one of them | save and publish | 400 on save of a bad id, 422 on publish |
| waitlist only with exactly one session | save | 400 |
| min attended sessions 1..session count (revalidated when sessions change) | save | 400 |
| online link, offline location, hybrid both | save | 400 |
| BR-ACT-02 completeness | publish | 422 `NOT_PUBLISHABLE` |
| transition allowed | transition | 409 `INVALID_TRANSITION` |
| capacity below confirmed | patch | 409 `CAPACITY_CONFIRMATION_REQUIRED` unless confirmed |
| stale version | patch, publish, transition | 412 |

## Release-1 additions (2026-12-02, D-046 to D-055)

These replace the "Relationships used by scope checks" above for scope (D-055 supersedes D-005).

### Changed tables

| Table | Column | Type | Rule |
|---|---|---|---|
| `Activity` | `description_doc` | JSONB NULL | rich document (D-046); `description` TEXT keeps the server-written plain-text copy |
| `ActivityAnnouncement` | `body_doc` | JSONB NULL | rich document (D-046); `body` TEXT keeps the plain-text copy (still NOT NULL, non-blank) |
| `Organization` | `parent_organization_id` | BIGINT NULL REFERENCES `Organization` | CHECK `parent_organization_id <> organization_id`; no cycles (checked by the code that sets it); seeded parents set by the migration |
| `OrganizationMember` | `scope_level` | TEXT NULL | CHECK IN (`club`, `faculty`, `office`); must match the organization type (club to `club`; faculty or department to `faculty`; student_affairs_office to `office`); NULL grants no scope; back-filled for active manager memberships |

### New table `ActivityAttachment` (D-051)

| Column | Type | Rule |
|---|---|---|
| `attachment_id` | BIGINT identity PK | |
| `activity_id` | TEXT NOT NULL REFERENCES `Activity` | |
| `file_name` | TEXT NOT NULL | original name for display, non-blank, at most 255 characters |
| `mime_type` | TEXT NOT NULL | CHECK IN (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`), decided from the file signature |
| `size_bytes` | INT NOT NULL | CHECK 1 to 10485760 |
| `storage_key` | TEXT NOT NULL UNIQUE | UUID file name in the storage directory |
| `is_inline` | BOOLEAN NOT NULL DEFAULT FALSE | TRUE for images used inside rich text |
| `uploaded_by` | TEXT NOT NULL REFERENCES `User` | |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |
| `deleted_at` | TIMESTAMPTZ NULL | soft delete; never served when set |

Index on (`activity_id`) WHERE `deleted_at IS NULL`. Caps per activity, non-deleted rows only (D-063): 10 with `is_inline = false` and 20 with `is_inline = true`, checked by the service under a lock on the activity row.

### Scope resolution (D-055, D-057)

1. Active memberships of the caller with a non-null `scope_level` (`ends_at IS NULL OR ends_at > now()`).
2. The organizations in scope: each membership organization, plus all descendants through `parent_organization_id` when the level is `faculty` or `office` (recursive CTE).
3. Read an activity or a report: the owning or requested organization is in the set.
4. Write an activity: in the set **and** an `ActivityManage(activity_id, user_id)` row, or the caller has an `office` membership (audit `details.actorScope = "office-override"`, D-062).

### Audit additions

`activity.attachment_upload`, `activity.attachment_delete` (entity `Activity`, details: attachment id, name, type, size, inline). Admin: `organization.member_assign`, `organization.member_end` (details: user id, scope level).

## Seed organization parents (D-082, PROVISIONAL)

Ids assume a fresh seed: `seed_lookups_and_junctions.sql` inserts the 16 organizations in name order, so the identity gives 1 to 16. T078 matches by name, not by id. Source: `activity-parent-mapping.xlsx`, confirmation pending; to be confirmed by task T136 (post-merge).

| organization_id | name | type | parent (or none) |
|---|---|---|---|
| 1 | Academic Skills Club | club | 13 Student Affairs Office (provisional) |
| 2 | Arts and Culture Club | club | 13 Student Affairs Office (provisional) |
| 3 | Business and Economics Club | club | 13 Student Affairs Office (provisional) |
| 4 | Career Services Center | department | 13 Student Affairs Office (provisional) |
| 5 | Computer Science Club | club | 8 Faculty of Mathematics and Computer Science (provisional) |
| 6 | English Speaking Club | club | 13 Student Affairs Office (provisional) |
| 7 | Environmental Research Group | club | 13 Student Affairs Office (provisional) |
| 8 | Faculty of Mathematics and Computer Science | faculty | 13 Student Affairs Office (D-053) |
| 9 | Green Campus Club | club | 13 Student Affairs Office (provisional) |
| 10 | International Student Club | club | 13 Student Affairs Office (provisional) |
| 11 | Photography Club | club | 13 Student Affairs Office (provisional) |
| 12 | Robotics and AI Club | club | 8 Faculty of Mathematics and Computer Science (provisional) |
| 13 | Student Affairs Office | student_affairs_office | none |
| 14 | Student Union | club | 13 Student Affairs Office (provisional) |
| 15 | Student Volunteer Network | club | 13 Student Affairs Office (provisional) |
| 16 | University Sports Club | club | 13 Student Affairs Office (provisional) |

Parents are set by the migration only in release 1 (D-065).

## Attachment rules added by the analyze fixes (D-073, D-077, D-079)

- Upload and delete only while the activity is `draft`, `published` or `ongoing`; otherwise 409 `INVALID_STATE`. No notification rows for file changes.
- Deleting an inline image is refused with 409 `ATTACHMENT_IN_USE` when its id appears in the `description_doc` of a `published`, `ongoing` or `completed` activity or in any `body_doc` of the activity's announcements.
- The student download serves files and inline images under the same visibility rule; the student read lists only `is_inline = false` rows in `files`.
