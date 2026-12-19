BEGIN;

-- One-time provision for seeded students when the owned-reader codes first enter an account-level
-- database. On an E2 upgrade, 008 already copied the approved legacy defaults to accounts.
DO $catalogue$
DECLARE new_permissions INT[];
BEGIN
    IF EXISTS (SELECT FROM schema_migrations WHERE name = '009_account_function7_access') THEN
        RETURN;
    END IF;

    INSERT INTO "RoleAllowedPermission" (role_id, permission_code)
    SELECT r.role_id, p.code
    FROM "Role" r CROSS JOIN (VALUES ('participation.read_own'), ('score.read_own')) AS p(code)
    WHERE r.code = 'student'
    ON CONFLICT DO NOTHING;

    WITH missing AS (
        SELECT code, description
        FROM (VALUES ('participation.read_own', 'Read own participation history'),
                     ('score.read_own', 'Read own training scores')) AS p(code, description)
        WHERE NOT EXISTS (SELECT FROM "Permission" WHERE "Permission".code = p.code)
    ), created AS (
        INSERT INTO "Permission" (permission_id, code, description)
        SELECT (SELECT COALESCE(max(permission_id), 0) FROM "Permission") + row_number() OVER (ORDER BY code),
               code, description
        FROM missing
        RETURNING permission_id
    )
    SELECT array_agg(permission_id) INTO new_permissions FROM created;

    INSERT INTO "RolePermission" (role_id, permission_id)
    SELECT r.role_id, p.permission_id
    FROM "Role" r CROSS JOIN unnest(new_permissions) AS p(permission_id)
    WHERE r.code = 'student'
    ON CONFLICT DO NOTHING;

    INSERT INTO "UserPermission" (user_id, permission_id)
    SELECT ur.user_id, p.permission_id
    FROM "UserRole" ur JOIN "Role" r USING (role_id) CROSS JOIN unnest(new_permissions) AS p(permission_id)
    WHERE r.code = 'student'
    ON CONFLICT DO NOTHING;
END $catalogue$;
INSERT INTO schema_migrations (name) VALUES ('009_account_function7_access') ON CONFLICT DO NOTHING;
COMMIT;
