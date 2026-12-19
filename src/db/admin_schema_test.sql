-- Constraint checks for migration 002_system_admin.sql. Run on a SCRATCH database after schema.sql, seed.sql, hub_schema.sql and
-- migrations 001 and 002 only (not 003) with ON_ERROR_STOP=1. Never run it on shared data and never from Docker init (it is not mounted
-- by the init script). The transaction leaves no test rows behind.
BEGIN;

CREATE FUNCTION pg_temp.expect_sqlstate(statement TEXT, expected TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE actual TEXT;
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS actual = RETURNED_SQLSTATE;
        IF actual <> expected THEN
            RAISE EXCEPTION 'Expected SQLSTATE %, got % for %', expected, actual, statement;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'Expected SQLSTATE % but statement succeeded: %', expected, statement;
END $$;

-- Versions start at 1 and must stay positive.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "User" WHERE version <> 1) THEN
        RAISE EXCEPTION 'Existing users must start at version 1';
    END IF;
    IF EXISTS (SELECT 1 FROM "Role" WHERE version <> 1) THEN
        RAISE EXCEPTION 'Existing roles must start at version 1';
    END IF;
END $$;
SELECT pg_temp.expect_sqlstate('UPDATE "Role" SET version = 0 WHERE code = ''student''', '23514');

-- One role per account.
SELECT pg_temp.expect_sqlstate(
    'INSERT INTO "UserRole" (user_id, role_id, granted_by_user_id)
     SELECT ur.user_id, r.role_id, ur.granted_by_user_id
     FROM "UserRole" ur JOIN "Role" r ON r.role_id <> ur.role_id LIMIT 1', '23505');

-- Category names are unique ignoring case and outer spaces.
INSERT INTO "ActivityCategory" (category_id, name) VALUES (990001, 'Admin Test Category');
SELECT pg_temp.expect_sqlstate('INSERT INTO "ActivityCategory" (category_id, name) VALUES (990002, '' admin test CATEGORY '')', '23505');
DO $$
BEGIN
    IF NOT (SELECT is_active FROM "ActivityCategory" WHERE category_id = 990001) THEN
        RAISE EXCEPTION 'New categories must be active';
    END IF;
END $$;

-- One policy version per criterion, semester and activation time; existing versions are already activated.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "ScoringPolicyVersion" WHERE activated_at IS NULL) THEN
        RAISE EXCEPTION 'Policy versions that existed before the migration must be activated';
    END IF;
END $$;
SELECT pg_temp.expect_sqlstate(
    'INSERT INTO "ScoringPolicyVersion" (criterion_id, semester_id, activation_at, weight, min_points, max_points, semester_cap)
     SELECT criterion_id, semester_id, activation_at, weight, min_points, max_points, semester_cap
     FROM "ScoringPolicyVersion" LIMIT 1', '23505');

-- The audit trail is append-only.
INSERT INTO "AuditLog" (actor_user_id, entity_type, entity_id, action, reason)
SELECT user_id, 'User', user_id, 'test.audit', 'admin_schema_test' FROM "User" LIMIT 1;
SELECT pg_temp.expect_sqlstate('UPDATE "AuditLog" SET reason = ''changed'' WHERE action = ''test.audit''', '42501');
SELECT pg_temp.expect_sqlstate('DELETE FROM "AuditLog" WHERE action = ''test.audit''', '42501');

-- Import sessions: counts must add up, resource and status are fixed lists.
SELECT pg_temp.expect_sqlstate(
    'INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, created_by_user_id, expires_at)
     SELECT ''users'', ''f.csv'', 3, 1, 1, user_id, now() + interval ''1 hour'' FROM "User" LIMIT 1', '23514');
SELECT pg_temp.expect_sqlstate(
    'INSERT INTO "ImportSession" (resource, file_name, total_rows, valid_rows, invalid_rows, created_by_user_id, expires_at)
     SELECT ''activities'', ''f.csv'', 0, 0, 0, user_id, now() + interval ''1 hour'' FROM "User" LIMIT 1', '23514');

-- Permissions: five administration codes for the administrator role only.
DO $$
DECLARE codes TEXT[] := ARRAY['users.manage', 'roles.manage', 'audit.read', 'criteria.manage', 'reports.view'];
BEGIN
    IF (SELECT count(*) FROM "Permission" WHERE code = ANY(codes)) <> 5 THEN
        RAISE EXCEPTION 'Administration permissions missing';
    END IF;
    IF (SELECT count(*) FROM "RolePermission" rp
        JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
        WHERE r.code = 'administrator' AND p.code = ANY(codes)) <> 5 THEN
        RAISE EXCEPTION 'The administrator role must hold all five administration permissions';
    END IF;
    IF EXISTS (SELECT 1 FROM "RolePermission" rp
        JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
        WHERE r.code IN ('student', 'manager') AND p.code = ANY(codes)) THEN
        RAISE EXCEPTION 'Student and manager must hold no administration permission';
    END IF;
END $$;

ROLLBACK;

-- Idempotency (manual): run migration 002 a second time and compare. It must not fail, add rows or change versions.
