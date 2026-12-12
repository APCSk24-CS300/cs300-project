-- Manual checks for migrations 003 to 005 (formerly activity_schema.sql) (specs/007-activity-management). NOT run by Docker init.
--   psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/tests/activity_schema_test.sql
-- Every check raises an exception when it fails. The script changes nothing: it ends with ROLLBACK.

BEGIN;

-- 1. Columns, tables and indexes exist.
DO $$
DECLARE missing TEXT;
BEGIN
    SELECT string_agg(c, ', ') INTO missing FROM (VALUES
        ('Activity', 'second_semester_id'), ('Activity', 'scoring_semester_id'), ('Activity', 'topic'),
        ('Activity', 'cancellation_deadline'), ('Activity', 'waitlist_enabled'), ('Activity', 'min_attended_sessions'),
        ('Activity', 'version'), ('Activity', 'updated_at'),
        ('ActivitySchedule', 'access_mode'), ('ActivitySchedule', 'access_link'), ('ActivitySchedule', 'capacity'),
        ('ActivityEligibleYear', 'enrollment_year')
    ) v(t, col)
    CROSS JOIN LATERAL (SELECT v.t || '.' || v.col AS c) x
    WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = v.t AND column_name = v.col);
    IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing columns: %', missing; END IF;

    SELECT string_agg(i, ', ') INTO missing FROM unnest(ARRAY[
        'registration_activity_status', 'attendance_activity_status', 'activity_schedule_activity_start',
        'activity_announcement_activity_published', 'notification_one_per_announcement']) i
    WHERE NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = i);
    IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing indexes: %', missing; END IF;
END $$;

-- 2. activity.reports.view exists and belongs to the manager role only.
DO $$
DECLARE roles TEXT;
BEGIN
    SELECT string_agg(r.code, ',' ORDER BY r.code) INTO roles
    FROM "RolePermission" rp JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
    WHERE p.code = 'activity.reports.view';
    IF roles IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'activity.reports.view must be granted to manager only, found: %', roles; END IF;
    IF EXISTS (SELECT 1 FROM "RolePermission" rp JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
               WHERE p.code = 'reports.view' AND r.code = 'manager') THEN
        RAISE EXCEPTION 'reports.view must stay administrator-only';
    END IF;
END $$;

-- 3. Unlimited capacity is accepted, a non-positive one is refused, a session without a location is accepted when online.
DO $$
DECLARE refused BOOLEAN := FALSE;
BEGIN
    INSERT INTO "Activity" (activity_id, organization_id, title, category_id, semester_id, capacity, registration_opens_at,
                            registration_closes_at, created_by_user_id, scoring_semester_id)
    SELECT 'TEST-ACT-UNLIMITED', organization_id, 'Unlimited capacity check', category_id, semester_id, NULL,
           now(), now() + INTERVAL '1 day', created_by_user_id, semester_id
    FROM "Activity" ORDER BY activity_id LIMIT 1;

    BEGIN
        UPDATE "Activity" SET capacity = 0 WHERE activity_id = 'TEST-ACT-UNLIMITED';
    EXCEPTION WHEN check_violation THEN refused := TRUE;
    END;
    IF NOT refused THEN RAISE EXCEPTION 'A capacity of 0 must be refused'; END IF;

    -- a draft with only a title is accepted; a published activity without a category is refused (D-033)
    INSERT INTO "Activity" (activity_id, organization_id, title, status, created_by_user_id)
    SELECT 'TEST-ACT-BARE', organization_id, 'Bare draft', 'draft', created_by_user_id FROM "Activity" ORDER BY activity_id LIMIT 1;
    refused := FALSE;
    BEGIN
        UPDATE "Activity" SET status = 'published' WHERE activity_id = 'TEST-ACT-BARE';
    EXCEPTION WHEN check_violation THEN refused := TRUE;
    END;
    IF NOT refused THEN RAISE EXCEPTION 'An incomplete activity must not be publishable at the database level'; END IF;

    INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location, access_mode, access_link)
    VALUES ('TEST-ACT-UNLIMITED', now() + INTERVAL '5 days', now() + INTERVAL '5 days 2 hours', NULL, 'online', 'https://meet.example.invalid/x');

    refused := FALSE;
    BEGIN
        UPDATE "ActivitySchedule" SET access_mode = 'virtual' WHERE activity_id = 'TEST-ACT-UNLIMITED';
    EXCEPTION WHEN check_violation THEN refused := TRUE;
    END;
    IF NOT refused THEN RAISE EXCEPTION 'An unknown access mode must be refused'; END IF;
END $$;

-- 4. The import session check accepts the manager resource and still refuses unknown ones.
DO $$
DECLARE refused BOOLEAN := FALSE;
BEGIN
    INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, created_by_user_id, expires_at)
    VALUES ('activities', 'check.csv', 0, 0, 0, (SELECT user_id FROM "User" ORDER BY user_id LIMIT 1), now() + INTERVAL '1 hour');
    BEGIN
        INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, created_by_user_id, expires_at)
        VALUES ('nonsense', 'check.csv', 0, 0, 0, (SELECT user_id FROM "User" ORDER BY user_id LIMIT 1), now() + INTERVAL '1 hour');
    EXCEPTION WHEN check_violation THEN refused := TRUE;
    END;
    IF NOT refused THEN RAISE EXCEPTION 'An unknown import resource must be refused'; END IF;
END $$;

-- 5. A person cannot get two notifications for one announcement.
DO $$
DECLARE refused BOOLEAN := FALSE; ann BIGINT; usr TEXT;
BEGIN
    SELECT announcement_id, recipient_user_id INTO ann, usr FROM "Notification" WHERE announcement_id IS NOT NULL LIMIT 1;
    IF ann IS NULL THEN RAISE NOTICE 'No announcement notification in the data: check 5 skipped'; RETURN; END IF;
    BEGIN
        INSERT INTO "Notification" (recipient_user_id, announcement_id, activity_id, type, message)
        SELECT usr, ann, activity_id, 'activity_announcement', 'duplicate' FROM "ActivityAnnouncement" WHERE announcement_id = ann;
    EXCEPTION WHEN unique_violation THEN refused := TRUE;
    END;
    IF NOT refused THEN RAISE EXCEPTION 'A second notification for the same announcement must be refused'; END IF;
END $$;

-- 6. Backfill: every activity that has a semester has a scoring semester.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Activity" WHERE scoring_semester_id IS NULL AND semester_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Some activities have no scoring semester after the migration';
    END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Manual scenario (D-019, locking). Needs two psql sessions; it is documented here and not automated.
--   Session A:  BEGIN;  SELECT capacity FROM "Activity" WHERE activity_id = 'ACT001' FOR UPDATE;   -- keep it open
--   Session B:  BEGIN;  UPDATE "Activity" SET capacity = capacity WHERE activity_id = 'ACT001';     -- waits
--   Session B2: BEGIN;  SELECT 1 FROM "Activity" WHERE activity_id = 'ACT001' FOR UPDATE;           -- waits
--   Session A:  COMMIT;   -- B and B2 continue one after the other.
-- Expected: the capacity change and a registration for the same activity never run at the same time, so the confirmed
-- count read inside the change is the count that is applied. Check pg_stat_activity (wait_event_type = 'Lock') while waiting.
--
-- Manual scenario (fixtures for the real-mode scope run, T070). Create two more manager accounts through the admin
-- create-account flow (role manager), then, for the first only, give it an active membership in the demo organization:
--   INSERT INTO "OrganizationMember" (organization_id, user_id, responsibility, starts_at)
--   SELECT organization_id, '<M2 user id>', 'Activity coordinator', now() FROM "Activity" WHERE activity_id = 'ACT001';
-- M2 then belongs to the department but is not in "ActivityManage" for ACT001; M3 has neither link. Both must be refused
-- the activity's writes. Do not insert an ActivityManage row for either.
-- ---------------------------------------------------------------------------------------------------------------


-- 7. Organization hierarchy and scope level (D-053, D-054, D-082).
DO $$
DECLARE o BIGINT; bad TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Organization' AND column_name = 'parent_organization_id') THEN
        RAISE EXCEPTION 'Organization.parent_organization_id is missing';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'OrganizationMember' AND column_name = 'scope_level') THEN
        RAISE EXCEPTION 'OrganizationMember.scope_level is missing';
    END IF;

    -- an organization cannot be its own parent
    SELECT organization_id INTO o FROM "Organization" ORDER BY organization_id LIMIT 1;
    BEGIN
        UPDATE "Organization" SET parent_organization_id = organization_id WHERE organization_id = o;
        RAISE EXCEPTION 'An organization became its own parent';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- a scope level outside club, faculty, office is refused
    BEGIN
        UPDATE "OrganizationMember" SET scope_level = 'department' WHERE membership_id = (SELECT min(membership_id) FROM "OrganizationMember");
        IF FOUND THEN RAISE EXCEPTION 'A bad scope level was accepted'; END IF;
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- seed parents: the office has none; the seeded faculty, clubs and department have one
    IF EXISTS (SELECT 1 FROM "Organization" WHERE type = 'student_affairs_office' AND parent_organization_id IS NOT NULL) THEN
        RAISE EXCEPTION 'The Student Affairs Office must have no parent';
    END IF;
    SELECT string_agg(name, ', ') INTO bad FROM "Organization"
    WHERE parent_organization_id IS NULL
      AND name IN ('Computer Science Club', 'Robotics and AI Club', 'Career Services Center', 'Student Union', 'Photography Club',
                   'Faculty of Mathematics and Computer Science');
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'Seed organizations without a parent: %', bad; END IF;
    IF (SELECT p.name FROM "Organization" c JOIN "Organization" p ON p.organization_id = c.parent_organization_id WHERE c.name = 'Computer Science Club')
       IS DISTINCT FROM 'Faculty of Mathematics and Computer Science' THEN
        RAISE EXCEPTION 'Computer Science Club must be under the Faculty of Mathematics and Computer Science';
    END IF;

    -- back-fill: no active manager membership is left without a scope level
    IF EXISTS (SELECT 1 FROM "OrganizationMember" m
               WHERE m.scope_level IS NULL AND m.ends_at IS NULL
                 AND EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE ur.user_id = m.user_id AND r.code = 'manager')) THEN
        RAISE EXCEPTION 'An active manager membership has no scope level';
    END IF;
END $$;

-- 8. Rich content (migration 006, D-046): the document columns exist, are JSONB and are optional; the plain-text columns keep their rules.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Activity' AND column_name = 'description_doc' AND data_type = 'jsonb' AND is_nullable = 'YES') THEN
        RAISE EXCEPTION 'Activity.description_doc must be a nullable JSONB column';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ActivityAnnouncement' AND column_name = 'body_doc' AND data_type = 'jsonb' AND is_nullable = 'YES') THEN
        RAISE EXCEPTION 'ActivityAnnouncement.body_doc must be a nullable JSONB column';
    END IF;
    IF (SELECT is_nullable FROM information_schema.columns WHERE table_name = 'ActivityAnnouncement' AND column_name = 'body') <> 'NO' THEN
        RAISE EXCEPTION 'ActivityAnnouncement.body must stay NOT NULL';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '006_activity_rich_content') THEN
        RAISE EXCEPTION 'Migration 006 is not recorded in schema_migrations';
    END IF;
END $$;

-- 9. Attachments (migration 007, D-050, D-051): the rules of the table, tried with a real activity and user inside this transaction.
DO $$
DECLARE act TEXT; usr TEXT; n INT;
BEGIN
    SELECT activity_id INTO act FROM "Activity" LIMIT 1;
    SELECT user_id INTO usr FROM "User" LIMIT 1;
    INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by)
    VALUES (act, 'a.pdf', 'application/pdf', 100, 'key-1', usr);
    -- a type outside the four is refused
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, 'a.exe', 'application/x-msdownload', 100, 'key-2', usr);
        RAISE EXCEPTION 'A bad mime type was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- sizes 0 and over 10 MB are refused
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, 'a.pdf', 'application/pdf', 0, 'key-3', usr);
        RAISE EXCEPTION 'A zero size was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, 'a.pdf', 'application/pdf', 10485761, 'key-4', usr);
        RAISE EXCEPTION 'A size over 10 MB was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- a blank name is refused; a name over 255 characters is refused
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, '   ', 'application/pdf', 5, 'key-5', usr);
        RAISE EXCEPTION 'A blank name was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, repeat('x', 256), 'application/pdf', 5, 'key-6', usr);
        RAISE EXCEPTION 'A name over 255 characters was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- an inline attachment must be an image
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by, is_inline) VALUES (act, 'a.pdf', 'application/pdf', 5, 'key-7', usr, TRUE);
        RAISE EXCEPTION 'An inline PDF was accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    -- the storage key is unique
    BEGIN
        INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by) VALUES (act, 'b.pdf', 'application/pdf', 5, 'key-1', usr);
        RAISE EXCEPTION 'A repeated storage key was accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- an inline image is accepted, and a soft delete keeps the row
    INSERT INTO "ActivityAttachment" (activity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by, is_inline) VALUES (act, 'p.png', 'image/png', 5, 'key-8', usr, TRUE);
    UPDATE "ActivityAttachment" SET deleted_at = now() WHERE storage_key = 'key-8';
    SELECT count(*) INTO n FROM "ActivityAttachment" WHERE activity_id = act AND deleted_at IS NULL;
    IF n <> 1 THEN RAISE EXCEPTION 'Expected 1 live attachment, found %', n; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'activity_attachment_activity') THEN RAISE EXCEPTION 'The partial index is missing'; END IF;
    IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '007_activity_attachments') THEN RAISE EXCEPTION 'Migration 007 is not recorded'; END IF;
END $$;

ROLLBACK;
