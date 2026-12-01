-- Manual checks for activity_schema.sql (specs/007-activity-management). NOT run by Docker init.
--   psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/activity_schema_test.sql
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

ROLLBACK;
