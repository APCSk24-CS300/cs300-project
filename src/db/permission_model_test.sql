-- Manual checks of migration 008 (specs/008-permission-model). Run on a seeded database that has every migration, for
-- example a fresh Compose database or a throwaway container, never a shared one:
--   psql -v ON_ERROR_STOP=1 -d myHCMUS -f db/permission_model_test.sql
-- Everything happens in one transaction that is rolled back.
\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.expect(ok BOOLEAN, what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', what; END IF;
    RAISE NOTICE 'ok: %', what;
END $$;

CREATE FUNCTION pg_temp.refused(statement TEXT, what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN check_violation OR raise_exception THEN
        RAISE NOTICE 'ok: %', what;
        RETURN;
    END;
    RAISE EXCEPTION 'FAILED, was accepted: %', what;
END $$;

CREATE FUNCTION pg_temp.codes(account TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT COALESCE(string_agg(p.code, ',' ORDER BY p.code), '') FROM "UserPermission" up
    JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = account;
$$;

CREATE FUNCTION pg_temp.role_codes(role_code TEXT, source TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE result TEXT;
BEGIN
    IF source = 'ceiling' THEN
        SELECT string_agg(a.permission_code, ',' ORDER BY a.permission_code) INTO result
        FROM "RoleAllowedPermission" a JOIN "Role" r ON r.role_id = a.role_id WHERE r.code = role_code;
    ELSE
        SELECT string_agg(p.code, ',' ORDER BY p.code) INTO result FROM "RolePermission" rp
        JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id WHERE r.code = role_code;
    END IF;
    RETURN COALESCE(result, '');
END $$;

-- Seeded catalogue (data-model.md).
SELECT pg_temp.expect(pg_temp.role_codes('student', 'ceiling') = 'activity.discovery.read,ai.chat,appeal.submit,hub.services.read,registration.create', 'student ceiling');
SELECT pg_temp.expect(pg_temp.role_codes('manager', 'ceiling') = 'activity.discovery.read,activity.manage,activity.reports.view,ai.chat,ai.chat.manager_tools,appeal.review,attendance.record,hub.services.read,registration.review,score.adjust,score.submit', 'manager ceiling');
SELECT pg_temp.expect(pg_temp.role_codes('administrator', 'ceiling') = 'administrators.manage,ai.flags.review,ai.knowledge.manage,ai.settings.manage,ai.usage.read,audit.read,criteria.manage,hub.services.manage,hub.services.read,reference.manage,reports.view,roles.manage,users.manage', 'administrator ceiling');
SELECT pg_temp.expect(pg_temp.role_codes('student', 'default') = pg_temp.role_codes('student', 'ceiling'), 'student default');
SELECT pg_temp.expect(pg_temp.role_codes('manager', 'default') = pg_temp.role_codes('manager', 'ceiling'), 'manager default');
SELECT pg_temp.expect(pg_temp.role_codes('administrator', 'default') = replace(pg_temp.role_codes('administrator', 'ceiling'), 'administrators.manage,', ''), 'administrator default is the ceiling without administrators.manage');
SELECT pg_temp.expect((SELECT count(DISTINCT permission_id) FROM "Permission" WHERE code IN ('users.manage', 'activity.discovery.read')) = 2,
    'users.manage and activity.discovery.read have their own permissions');

-- The upgrade: forget every account set, apply again, compare with what each role gives (SC-007).
DELETE FROM "UserPermission";
UPDATE "User" SET permissions_initialized = FALSE;
SELECT apply_permission_catalogue();
SELECT pg_temp.expect(NOT EXISTS (
    SELECT 1 FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id JOIN "Role" r ON r.role_id = ur.role_id
    WHERE pg_temp.codes(u.user_id) <> CASE WHEN u.user_id = 'SEED-ADMIN'
        THEN array_to_string(ARRAY(SELECT unnest(string_to_array(pg_temp.role_codes(r.code, 'default'), ',') || 'administrators.manage'::text) ORDER BY 1), ',')
        ELSE pg_temp.role_codes(r.code, 'default') END), 'every account keeps its role grants, SEED-ADMIN also administrators.manage');
SELECT pg_temp.expect((SELECT count(*) FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE p.code = 'administrators.manage') = 1, 'one holder of administrators.manage');

-- Re-running does not undo later changes: an emptied account stays empty.
DELETE FROM "UserPermission" WHERE user_id = 'SEED-MANAGER';
SELECT apply_permission_catalogue();
SELECT pg_temp.expect(pg_temp.codes('SEED-MANAGER') = '', 'an emptied account stays empty after a re-run');

-- The ceiling holds against direct writes.
SELECT pg_temp.refused($q$ INSERT INTO "UserPermission" (user_id, permission_id) SELECT user_id, 902 FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE r.code = 'student' LIMIT 1 $q$, 'a student cannot hold ai.usage.read');
SELECT pg_temp.refused($q$ INSERT INTO "RolePermission" (role_id, permission_id) SELECT role_id, 902 FROM "Role" WHERE code = 'student' $q$, 'the student default cannot contain ai.usage.read');
SELECT pg_temp.refused($q$ INSERT INTO "RolePermission" (role_id, permission_id) SELECT role_id, 929 FROM "Role" WHERE code = 'administrator' $q$, 'administrators.manage is never a default');
SELECT pg_temp.refused($q$ UPDATE "Permission" SET code = 'users.manage.x' WHERE code = 'users.manage' $q$, 'a permission code cannot be renamed');

-- A new account, by any path, receives the default of its role.
INSERT INTO "User" (user_id, is_active, email, password_hash, full_name) VALUES ('T-008', TRUE, 't008@example.invalid', 'x', 'Test 008');
INSERT INTO "UserRole" (user_id, role_id, granted_by_user_id) SELECT 'T-008', role_id, 'SEED-ADMIN' FROM "Role" WHERE code = 'manager';
SELECT pg_temp.expect(pg_temp.codes('T-008') = pg_temp.role_codes('manager', 'default'), 'a new account receives the role default');
UPDATE "UserRole" SET role_id = (SELECT role_id FROM "Role" WHERE code = 'student') WHERE user_id = 'T-008';
SELECT pg_temp.expect(pg_temp.codes('T-008') = pg_temp.role_codes('student', 'default'), 'a role change gives the default of the new role');

-- Invariants stop the catalogue: the only holder of administrators.manage is disabled.
SAVEPOINT broken;
UPDATE "User" SET is_active = FALSE WHERE user_id = 'SEED-ADMIN';
SELECT pg_temp.refused('SELECT apply_permission_catalogue()', 'no active holder of administrators.manage is reported');
ROLLBACK TO SAVEPOINT broken;

-- A role grant outside the ceiling is listed, not removed.
SAVEPOINT outside;
ALTER TABLE "RolePermission" DISABLE TRIGGER role_default_ceiling;
INSERT INTO "RolePermission" (role_id, permission_id) SELECT role_id, 902 FROM "Role" WHERE code = 'student';
SELECT pg_temp.refused('SELECT apply_permission_catalogue()', 'a grant outside the ceiling stops the catalogue');
ROLLBACK TO SAVEPOINT outside;

-- The permission id clash of the discovery schema is repaired (D-015).
SAVEPOINT clash;
-- Rebuild the state of a database numbered before migration 002 allocated its ids: 920 was users.manage, and the discovery
-- schema then renamed it, so the one row 920 is called activity.discovery.read and is held by students, managers and admins.
DELETE FROM "UserPermission" WHERE permission_id IN (SELECT permission_id FROM "Permission" WHERE code IN ('users.manage', 'activity.discovery.read'));
DELETE FROM "RolePermission" WHERE permission_id IN (SELECT permission_id FROM "Permission" WHERE code IN ('users.manage', 'activity.discovery.read'));
DELETE FROM "Permission" WHERE code IN ('users.manage', 'activity.discovery.read');
INSERT INTO "Permission" (permission_id, code, description) VALUES (920, 'activity.discovery.read', 'Discover published activities');
ALTER TABLE "RolePermission" DISABLE TRIGGER role_default_ceiling;
INSERT INTO "RolePermission" (role_id, permission_id) SELECT role_id, 920 FROM "Role" WHERE code IN ('student', 'manager', 'administrator');
ALTER TABLE "RolePermission" ENABLE TRIGGER role_default_ceiling;
ALTER TABLE "UserPermission" DISABLE TRIGGER account_permission_ceiling;
INSERT INTO "UserPermission" (user_id, permission_id) VALUES ('SEED-ADMIN', 920);
ALTER TABLE "UserPermission" ENABLE TRIGGER account_permission_ceiling;
SELECT apply_permission_catalogue();
SELECT pg_temp.expect((SELECT code FROM "Permission" WHERE permission_id = 920) = 'users.manage', 'repair: 920 is users.manage again');
SELECT pg_temp.expect(pg_temp.role_codes('student', 'default') LIKE 'activity.discovery.read,%', 'repair: students keep activity discovery');
SELECT pg_temp.expect(pg_temp.role_codes('student', 'default') NOT LIKE '%users.manage%', 'repair: students do not receive users.manage');
SELECT pg_temp.expect(pg_temp.role_codes('administrator', 'default') LIKE '%users.manage%', 'repair: administrators keep users.manage');
ROLLBACK TO SAVEPOINT clash;

ROLLBACK;
\echo 'permission model checks passed (rolled back)'
