-- Migration 008: account permission model (specs/008-permission-model, UC-29).
--   "RolePermission"        stays and becomes the DEFAULT set of each role (editable in User Management).
--   "RoleAllowedPermission" is the CEILING of each role. Only migrations write it.
--   "UserPermission"        is the set of one account, always inside the ceiling of its role. Authorization reads only this.
-- Every existing account receives exactly the permissions its role gives it today; SEED-ADMIN additionally receives
-- administrators.manage. Safe to run more than once. It only adds; schema.sql and the older *_schema.sql files are untouched.
--
-- Existing database: apply registration_schema.sql and activity_discovery_schema.sql BEFORE this file (normally already done).
-- Database without an active administrator SEED-ADMIN: name the first holder of administrators.manage, for example
--   PGOPTIONS="-c myhcmus.bootstrap_admin=<user_id>" sh db/migrate.sh
-- Database migrated while it had no roles yet: after seeding, run  SELECT apply_permission_catalogue();
--
-- A later migration that adds a permission must add it to "RoleAllowedPermission", to the role default
-- ("RolePermission"), to the accounts that need it ("UserPermission") and to the list in apply_permission_catalogue().

BEGIN;
-- Supabase demo accounts use DEMO-ADMIN; the numbered seed uses SEED-ADMIN.
-- Only the two repository-defined bootstrap identities are eligible here.
SELECT set_config('myhcmus.bootstrap_admin', CASE
  WHEN EXISTS (SELECT 1 FROM "User" WHERE user_id = 'SEED-ADMIN' AND is_active) THEN 'SEED-ADMIN'
  ELSE 'DEMO-ADMIN' END, true);

CREATE TABLE IF NOT EXISTS "RoleAllowedPermission" (
    role_id INT NOT NULL REFERENCES "Role"(role_id) ON DELETE CASCADE,
    permission_code TEXT NOT NULL CHECK (btrim(permission_code) <> ''),
    PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE IF NOT EXISTS "UserPermission" (
    user_id TEXT NOT NULL REFERENCES "User"(user_id) ON DELETE CASCADE,
    permission_id INT NOT NULL REFERENCES "Permission"(permission_id),
    granted_by_user_id TEXT NULL REFERENCES "User"(user_id) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, permission_id)
);
CREATE INDEX IF NOT EXISTS user_permission_permission ON "UserPermission" (permission_id);

-- TRUE once the account has received its own set, so that a re-run never refills an account that was emptied.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS permissions_initialized BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------------------------------------------------------------------------------------------------------------
-- Guards. A role without any ceiling row is "not configured yet" (a database seeded after this migration), so the
-- guards leave it alone; authorization still needs a ceiling row, so nothing is allowed by that.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION permission_role_allows(target_role INT, target_permission INT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT NOT EXISTS (SELECT 1 FROM "RoleAllowedPermission" WHERE role_id = target_role)
        OR EXISTS (SELECT 1 FROM "RoleAllowedPermission" a JOIN "Permission" p ON p.code = a.permission_code
                   WHERE a.role_id = target_role AND p.permission_id = target_permission);
$$;

CREATE OR REPLACE FUNCTION role_default_within_ceiling() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NOT permission_role_allows(NEW.role_id, NEW.permission_id) THEN
        RAISE EXCEPTION 'Permission % is outside the allowed set of role %', NEW.permission_id, NEW.role_id USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "RoleAllowedPermission" WHERE role_id = NEW.role_id)
       AND EXISTS (SELECT 1 FROM "Permission" WHERE permission_id = NEW.permission_id AND code = 'administrators.manage') THEN
        RAISE EXCEPTION 'administrators.manage is never part of a role default' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION account_permission_within_ceiling() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE account_role INT;
BEGIN
    SELECT role_id INTO account_role FROM "UserRole" WHERE user_id = NEW.user_id;
    IF account_role IS NULL THEN
        RAISE EXCEPTION 'Account % has no role, it cannot hold a permission', NEW.user_id USING ERRCODE = '23514';
    END IF;
    IF NOT permission_role_allows(account_role, NEW.permission_id) THEN
        RAISE EXCEPTION 'Permission % is outside the allowed set of the role of account %', NEW.permission_id, NEW.user_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

-- Every path that gives an account a role (User Management, import, legacy registration, seed files) gives it the role
-- default. User Management then writes the reviewed set in the same transaction.
CREATE OR REPLACE FUNCTION account_receives_role_default() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.role_id = OLD.role_id AND NEW.user_id = OLD.user_id THEN
            RETURN NULL;
        END IF;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "RoleAllowedPermission" WHERE role_id = NEW.role_id) THEN
        RETURN NULL;
    END IF;
    DELETE FROM "UserPermission" WHERE user_id = NEW.user_id;
    INSERT INTO "UserPermission" (user_id, permission_id, granted_by_user_id)
    SELECT NEW.user_id, rp.permission_id, NEW.granted_by_user_id FROM "RolePermission" rp WHERE rp.role_id = NEW.role_id;
    UPDATE "User" SET permissions_initialized = TRUE WHERE user_id = NEW.user_id;
    RETURN NULL;
END $$;

-- The ceiling is written by code, so a code must never change its meaning once the catalogue is filled.
CREATE OR REPLACE FUNCTION permission_code_is_fixed() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.code IS DISTINCT FROM OLD.code AND EXISTS (SELECT 1 FROM "RoleAllowedPermission") THEN
        RAISE EXCEPTION 'The code of permission % (%) cannot be changed to %', OLD.permission_id, OLD.code, NEW.code USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS role_default_ceiling ON "RolePermission";
CREATE TRIGGER role_default_ceiling BEFORE INSERT OR UPDATE ON "RolePermission"
    FOR EACH ROW EXECUTE FUNCTION role_default_within_ceiling();
DROP TRIGGER IF EXISTS account_permission_ceiling ON "UserPermission";
CREATE TRIGGER account_permission_ceiling BEFORE INSERT OR UPDATE ON "UserPermission"
    FOR EACH ROW EXECUTE FUNCTION account_permission_within_ceiling();
DROP TRIGGER IF EXISTS account_role_default ON "UserRole";
CREATE TRIGGER account_role_default AFTER INSERT OR UPDATE ON "UserRole"
    FOR EACH ROW EXECUTE FUNCTION account_receives_role_default();
DROP TRIGGER IF EXISTS permission_code_fixed ON "Permission";
CREATE TRIGGER permission_code_fixed BEFORE UPDATE ON "Permission"
    FOR EACH ROW EXECUTE FUNCTION permission_code_is_fixed();

-- ---------------------------------------------------------------------------------------------------------------
-- The catalogue: ceilings (data), the copy of today's grants to every account, the first holder of
-- administrators.manage and the invariants. Idempotent; does nothing on a database without roles.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION apply_permission_catalogue() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    bad TEXT;
    new_id INT;
    bootstrap TEXT := COALESCE(NULLIF(current_setting('myhcmus.bootstrap_admin', TRUE), ''), 'SEED-ADMIN');
    before_codes JSONB;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "Role") THEN
        RAISE NOTICE 'No roles yet: seed the database, then run SELECT apply_permission_catalogue();';
        RETURN;
    END IF;

    -- activity_discovery_schema.sql writes activity.discovery.read with id 920, which belongs to users.manage, and so
    -- renames it (spec 008 D-015). Give 920 back and move the discovery permission to an id of its own.
    IF NOT EXISTS (SELECT 1 FROM "Permission" WHERE code = 'users.manage')
       AND EXISTS (SELECT 1 FROM "Permission" WHERE permission_id = 920 AND code = 'activity.discovery.read') THEN
        IF EXISTS (SELECT 1 FROM "RoleAllowedPermission") THEN
            ALTER TABLE "Permission" DISABLE TRIGGER permission_code_fixed;
        END IF;
        UPDATE "Permission" SET code = 'users.manage', description = 'Manage user accounts, roles of accounts and user imports'
        WHERE permission_id = 920;
        SELECT max(permission_id) + 1 INTO new_id FROM "Permission" WHERE permission_id <> 929;
        INSERT INTO "Permission" (permission_id, code, description) VALUES (new_id, 'activity.discovery.read', 'Discover published activities');
        INSERT INTO "RolePermission" (role_id, permission_id)
        SELECT rp.role_id, new_id FROM "RolePermission" rp JOIN "Role" r ON r.role_id = rp.role_id
        WHERE rp.permission_id = 920 AND r.code <> 'administrator' ON CONFLICT DO NOTHING;
        DELETE FROM "RolePermission" rp USING "Role" r WHERE r.role_id = rp.role_id AND rp.permission_id = 920 AND r.code <> 'administrator';
        INSERT INTO "RolePermission" (role_id, permission_id)
        SELECT role_id, 920 FROM "Role" WHERE code = 'administrator' ON CONFLICT DO NOTHING;
        ALTER TABLE "Permission" ENABLE TRIGGER permission_code_fixed;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM "Permission" WHERE code = 'activity.discovery.read') THEN
        RAISE EXCEPTION 'activity.discovery.read is missing: apply activity_discovery_schema.sql before migration 008';
    END IF;

    INSERT INTO "RoleAllowedPermission" (role_id, permission_code)
    SELECT r.role_id, v.code
    FROM (VALUES
        ('student', 'registration.create'), ('student', 'appeal.submit'), ('student', 'ai.chat'),
        ('student', 'hub.services.read'), ('student', 'activity.discovery.read'),
        ('manager', 'registration.review'), ('manager', 'activity.manage'), ('manager', 'activity.reports.view'),
        ('manager', 'attendance.record'), ('manager', 'score.submit'), ('manager', 'score.adjust'),
        ('manager', 'appeal.review'), ('manager', 'ai.chat'), ('manager', 'ai.chat.manager_tools'),
        ('manager', 'hub.services.read'), ('manager', 'activity.discovery.read'),
        ('administrator', 'users.manage'), ('administrator', 'roles.manage'), ('administrator', 'audit.read'),
        ('administrator', 'criteria.manage'), ('administrator', 'reports.view'), ('administrator', 'hub.services.read'),
        ('administrator', 'hub.services.manage'), ('administrator', 'ai.usage.read'), ('administrator', 'ai.flags.review'),
        ('administrator', 'ai.settings.manage'), ('administrator', 'ai.knowledge.manage'),
        ('administrator', 'administrators.manage')
    ) AS v(role_code, code)
    JOIN "Role" r ON r.code = v.role_code
    ON CONFLICT DO NOTHING;

    -- Nothing is dropped or widened silently (D-008).
    SELECT string_agg(r.code || ': ' || p.code, ', ' ORDER BY r.code, p.code) INTO bad
    FROM "RolePermission" rp JOIN "Role" r ON r.role_id = rp.role_id JOIN "Permission" p ON p.permission_id = rp.permission_id
    WHERE NOT permission_role_allows(rp.role_id, rp.permission_id) OR p.code = 'administrators.manage';
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'Role grants outside the allowed set of the role, remove them first: %', bad;
    END IF;

    -- Every account that has no set yet keeps exactly what its role gives today.
    WITH pending AS (
        SELECT u.user_id, ur.role_id FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id
        WHERE NOT u.permissions_initialized
          AND EXISTS (SELECT 1 FROM "RoleAllowedPermission" a WHERE a.role_id = ur.role_id)
    ), copied AS (
        INSERT INTO "UserPermission" (user_id, permission_id)
        SELECT pending.user_id, rp.permission_id FROM pending JOIN "RolePermission" rp ON rp.role_id = pending.role_id
        ON CONFLICT DO NOTHING
    )
    UPDATE "User" u SET permissions_initialized = TRUE FROM pending WHERE u.user_id = pending.user_id;

    IF NOT EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE r.code = 'administrator') THEN
        RETURN;
    END IF;

    -- First holder of administrators.manage (D-001), only while nobody holds it.
    IF NOT EXISTS (SELECT 1 FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id
                   WHERE p.code = 'administrators.manage') THEN
        IF NOT EXISTS (SELECT 1 FROM "User" u JOIN "UserRole" ur ON ur.user_id = u.user_id JOIN "Role" r ON r.role_id = ur.role_id
                       WHERE u.user_id = bootstrap AND r.code = 'administrator' AND u.is_active IS NOT FALSE) THEN
            RAISE EXCEPTION 'The account % is not an active administrator: set myhcmus.bootstrap_admin to the first holder of administrators.manage', bootstrap;
        END IF;
        SELECT COALESCE(jsonb_agg(p.code ORDER BY p.code), '[]'::jsonb) INTO before_codes
        FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = bootstrap;
        INSERT INTO "UserPermission" (user_id, permission_id)
        SELECT bootstrap, permission_id FROM "Permission" WHERE code = 'administrators.manage';
        INSERT INTO "AuditLog" (actor_user_id, entity_type, entity_id, action, reason, before_values, after_values)
        SELECT bootstrap, 'User', bootstrap, 'administrator.governance.update',
               'Migration 008: first holder of administrators.manage',
               jsonb_build_object('permissions', before_codes),
               jsonb_build_object('permissions', (SELECT jsonb_agg(p.code ORDER BY p.code)
                   FROM "UserPermission" up JOIN "Permission" p ON p.permission_id = up.permission_id WHERE up.user_id = bootstrap));
    END IF;

    SELECT string_agg(needed.code, ', ' ORDER BY needed.code) INTO bad
    FROM unnest(ARRAY['administrators.manage', 'users.manage', 'roles.manage', 'criteria.manage', 'reports.view', 'audit.read']) AS needed(code)
    WHERE NOT EXISTS (
        SELECT 1 FROM "UserPermission" up
        JOIN "Permission" p ON p.permission_id = up.permission_id AND p.code = needed.code
        JOIN "User" u ON u.user_id = up.user_id AND u.is_active IS NOT FALSE
        JOIN "UserRole" ur ON ur.user_id = u.user_id
        JOIN "Role" r ON r.role_id = ur.role_id AND r.code = 'administrator');
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'No active administrator holds: % (grant them to the administrator role, then run again)', bad;
    END IF;
END $$;

-- Id 929 is in the range reserved for administration (920-929). It is fixed, so seeding afterwards cannot collide with it.
INSERT INTO "Permission" (permission_id, code, description)
VALUES (929, 'administrators.manage', 'Create administrators and change what administrators may do')
ON CONFLICT (permission_id) DO NOTHING;

SELECT apply_permission_catalogue();

-- Recorded in the same transaction as the changes above (constitution Principle VII).
INSERT INTO schema_migrations (name) VALUES ('008_permission_model') ON CONFLICT (name) DO NOTHING;

-- Match the Express role/RLS convention for newly introduced runtime tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON "RoleAllowedPermission", "UserPermission" TO app_runtime;
ALTER TABLE "RoleAllowedPermission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserPermission" ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_runtime_full_access ON "RoleAllowedPermission" FOR ALL TO app_runtime USING (true) WITH CHECK (true);
CREATE POLICY app_runtime_full_access ON "UserPermission" FOR ALL TO app_runtime USING (true) WITH CHECK (true);
COMMIT;
