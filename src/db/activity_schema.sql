-- Activity Management (specs/007-activity-management/data-model.md): UC-18 manage activities, UC-19 announcements,
-- UC-20 activity reports. Run after schema.sql, seed.sql, hub_schema.sql and admin_schema.sql, connected to myHCMUS:
--   psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/activity_schema.sql
-- Safe to run more than once. It only adds to existing tables; it never rewrites schema.sql or the seed files.
-- Run seed.sql first: the new permission is granted to the manager role, which seed.sql creates.

BEGIN;

-- Stop with a clear message, before changing anything, if the database is not ready or existing rows would break a rule.
DO $$
DECLARE bad TEXT;
BEGIN
    IF to_regclass('"ImportSession"') IS NULL THEN
        RAISE EXCEPTION 'Run admin_schema.sql first: the "ImportSession" table does not exist';
    END IF;

    SELECT string_agg(activity_id || ' (capacity ' || capacity || ')', ', ') INTO bad
    FROM "Activity" WHERE capacity IS NOT NULL AND capacity <= 0;
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'Activities with a non-positive capacity, fix them first: %', bad;
    END IF;

    SELECT string_agg(recipient_user_id || '/' || announcement_id, ', ') INTO bad
    FROM (SELECT recipient_user_id, announcement_id FROM "Notification"
          WHERE announcement_id IS NOT NULL GROUP BY recipient_user_id, announcement_id HAVING count(*) > 1) d;
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'A person has more than one notification for the same announcement, remove the duplicates first: %', bad;
    END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Activity: second and scoring semester, topic, cancellation deadline, waiting list, minimum attended sessions,
-- a version for concurrent edits (ETag / If-Match) and unlimited capacity (NULL).
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS second_semester_id INT NULL REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS scoring_semester_id INT NULL REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'neither';
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS cancellation_deadline TIMESTAMPTZ NULL;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS min_attended_sessions INT NULL;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- NULL means unlimited. A limited capacity stays positive (the existing CHECK (capacity > 0) accepts NULL).
ALTER TABLE "Activity" ALTER COLUMN capacity DROP NOT NULL;

-- A draft may be saved before it is complete (UC-18 steps 3-4, A3, A6): category, semester and the registration period may be
-- empty while the activity is a draft or was cancelled before it was published. Every other status keeps them required, by the
-- check below, so the rows other groups read are as complete as before (spec 007 D-033).
ALTER TABLE "Activity" ALTER COLUMN category_id DROP NOT NULL;
ALTER TABLE "Activity" ALTER COLUMN semester_id DROP NOT NULL;
ALTER TABLE "Activity" ALTER COLUMN registration_opens_at DROP NOT NULL;
ALTER TABLE "Activity" ALTER COLUMN registration_closes_at DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_topic_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_topic_check CHECK (topic IN ('a', 'b', 'neither'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_second_semester_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_second_semester_check
            CHECK (second_semester_id IS NULL OR second_semester_id <> semester_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_complete_unless_draft_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_complete_unless_draft_check
            CHECK (status IN ('draft', 'cancelled') OR (category_id IS NOT NULL AND semester_id IS NOT NULL
                   AND registration_opens_at IS NOT NULL AND registration_closes_at IS NOT NULL));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_min_attended_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_min_attended_check
            CHECK (min_attended_sessions IS NULL OR min_attended_sessions >= 1);
    END IF;
END $$;

-- Rows that existed before this migration: the scoring semester is the (only) semester, and the cancellation deadline
-- is 72 hours before the first session (BR-REG-19), never after the last session end.
UPDATE "Activity" SET scoring_semester_id = semester_id WHERE scoring_semester_id IS NULL;
UPDATE "Activity" a
SET cancellation_deadline = LEAST(s.first_start - INTERVAL '72 hours', s.last_end)
FROM (SELECT activity_id, min(starts_at) AS first_start, max(ends_at) AS last_end
      FROM "ActivitySchedule" GROUP BY activity_id) s
WHERE a.activity_id = s.activity_id AND a.cancellation_deadline IS NULL;

-- ---------------------------------------------------------------------------------------------------------------
-- ActivitySchedule (a session in the UI): access mode, link, optional capacity; online sessions have no location.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'offline';
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_link TEXT NULL;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS capacity INT NULL;
ALTER TABLE "ActivitySchedule" ALTER COLUMN location DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_schedule_access_mode_check') THEN
        ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_access_mode_check
            CHECK (access_mode IN ('online', 'offline', 'hybrid'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_schedule_capacity_check') THEN
        ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_capacity_check
            CHECK (capacity IS NULL OR capacity > 0);
    END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Eligible enrollment years (for example 2024). No rows means every year; ActivityEligibility (faculties) is unchanged.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ActivityEligibleYear" (
    activity_id TEXT NOT NULL REFERENCES "Activity"(activity_id),
    enrollment_year INT NOT NULL CHECK (enrollment_year > 0),
    PRIMARY KEY (activity_id, enrollment_year)
);

-- ---------------------------------------------------------------------------------------------------------------
-- Notifications: one per person per announcement, so retrying the notice step can never notify twice.
-- ---------------------------------------------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS notification_one_per_announcement
    ON "Notification" (recipient_user_id, announcement_id) WHERE announcement_id IS NOT NULL;

-- ---------------------------------------------------------------------------------------------------------------
-- Manager imports share the "ImportSession" table (own repository and routes, spec D-015). Only the database check is
-- widened; the administration application code does not use the new value and refuses such sessions.
-- ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = '"ImportSession"'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%resource%' AND pg_get_constraintdef(oid) NOT ILIKE '%''activities''%'
    LOOP
        EXECUTE format('ALTER TABLE "ImportSession" DROP CONSTRAINT %I', c.conname);
    END LOOP;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = '"ImportSession"'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%resource%' AND pg_get_constraintdef(oid) ILIKE '%''activities''%'
    ) THEN
        ALTER TABLE "ImportSession" ADD CONSTRAINT import_session_resource_check
            CHECK (resource IN ('users', 'user-role', 'score-criteria', 'activity-categories', 'activities'));
    END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Indexes for the reports (answers under 3 seconds on the seed data) and the announcement list.
-- ---------------------------------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS registration_activity_status ON "Registration" (activity_id, status);
CREATE INDEX IF NOT EXISTS attendance_activity_status ON "Attendance" (activity_id, status);
CREATE INDEX IF NOT EXISTS activity_schedule_activity_start ON "ActivitySchedule" (activity_id, starts_at);
CREATE INDEX IF NOT EXISTS activity_announcement_activity_published ON "ActivityAnnouncement" (activity_id, published_at DESC);
CREATE INDEX IF NOT EXISTS activity_manage_user ON "ActivityManage" (user_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Organization hierarchy and the scope of a manager (spec D-053, D-054, D-082).
-- Organization.type already holds club, faculty, department and student_affairs_office; only the parent link is new.
-- OrganizationMember gets the scope level (club, faculty, office); a membership without one grants no management scope.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS parent_organization_id BIGINT NULL REFERENCES "Organization"(organization_id);
ALTER TABLE "OrganizationMember" ADD COLUMN IF NOT EXISTS scope_level TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organization_not_own_parent') THEN
        ALTER TABLE "Organization" ADD CONSTRAINT organization_not_own_parent
            CHECK (parent_organization_id IS NULL OR parent_organization_id <> organization_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organization_member_scope_level') THEN
        ALTER TABLE "OrganizationMember" ADD CONSTRAINT organization_member_scope_level
            CHECK (scope_level IS NULL OR scope_level IN ('club', 'faculty', 'office'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS organization_parent ON "Organization" (parent_organization_id);

-- Back-fill: an active membership of a manager account gets the level of its organization type. Only rows without a level.
UPDATE "OrganizationMember" m
SET scope_level = CASE o.type WHEN 'club' THEN 'club' WHEN 'student_affairs_office' THEN 'office' ELSE 'faculty' END
FROM "Organization" o
WHERE o.organization_id = m.organization_id AND m.scope_level IS NULL AND m.ends_at IS NULL
  AND EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE ur.user_id = m.user_id AND r.code = 'manager');

-- Parents of the seeded organizations. PROVISIONAL mapping (D-082, task T136 confirms it). Matched by name, only where
-- no parent is set yet, so a later change made through the database is never overwritten by a second run.
UPDATE "Organization" c
SET parent_organization_id = p.organization_id
FROM (VALUES
    ('Faculty of Mathematics and Computer Science', 'Student Affairs Office'),
    ('Computer Science Club', 'Faculty of Mathematics and Computer Science'),
    ('Robotics and AI Club', 'Faculty of Mathematics and Computer Science'),
    ('Career Services Center', 'Student Affairs Office'),
    ('Student Union', 'Student Affairs Office'),
    ('Student Volunteer Network', 'Student Affairs Office'),
    ('University Sports Club', 'Student Affairs Office'),
    ('International Student Club', 'Student Affairs Office'),
    ('Academic Skills Club', 'Student Affairs Office'),
    ('Arts and Culture Club', 'Student Affairs Office'),
    ('Business and Economics Club', 'Student Affairs Office'),
    ('English Speaking Club', 'Student Affairs Office'),
    ('Environmental Research Group', 'Student Affairs Office'),
    ('Green Campus Club', 'Student Affairs Office'),
    ('Photography Club', 'Student Affairs Office')
) m(child, parent)
JOIN "Organization" p ON p.name = m.parent
WHERE c.name = m.child AND c.parent_organization_id IS NULL AND c.organization_id <> p.organization_id;

-- ---------------------------------------------------------------------------------------------------------------
-- Permission: activity.reports.view, granted to the manager role only. reports.view stays administrator-only because it
-- opens the system-wide reports. The id is the next free one, never a fixed number.
-- ---------------------------------------------------------------------------------------------------------------
INSERT INTO "Permission" (permission_id, code, description)
SELECT (SELECT COALESCE(max(permission_id), 0) + 1 FROM "Permission"), 'activity.reports.view',
       'View activity reports for the manager''s own activities and department'
WHERE NOT EXISTS (SELECT 1 FROM "Permission" WHERE code = 'activity.reports.view');

INSERT INTO "RolePermission" (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM "Role" r
JOIN "Permission" p ON p.code = 'activity.reports.view'
WHERE r.code = 'manager'
ON CONFLICT DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "Role" WHERE code = 'manager') THEN
        RAISE NOTICE 'No manager role yet: activity.reports.view was not granted. Run activity_schema.sql again after seed.sql.';
    END IF;
END $$;

COMMIT;
