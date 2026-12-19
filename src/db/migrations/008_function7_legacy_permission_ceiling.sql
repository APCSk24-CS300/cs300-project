BEGIN;

-- An E2 database already has 009's role defaults. Upstream 008 rejects them unless its
-- catalogue recognizes them before the one-time copy to existing accounts.
DO $bridge$
BEGIN
    IF to_regclass('"RoleAllowedPermission"') IS NULL
       AND EXISTS (SELECT FROM schema_migrations WHERE name = '009_function7_previews') THEN
        CREATE TABLE "RoleAllowedPermission" (
            role_id INT NOT NULL REFERENCES "Role"(role_id) ON DELETE CASCADE,
            permission_code TEXT NOT NULL CHECK (btrim(permission_code) <> ''),
            PRIMARY KEY (role_id, permission_code)
        );
        -- Include upstream's existing student ceiling so 008 can perform its discovery-code repair.
        INSERT INTO "RoleAllowedPermission" (role_id, permission_code)
        SELECT r.role_id, p.code FROM "Role" r CROSS JOIN (VALUES
            ('registration.create'), ('appeal.submit'), ('ai.chat'), ('hub.services.read'),
            ('activity.discovery.read'), ('participation.read_own'), ('score.read_own')
        ) AS p(code) WHERE r.code = 'student';
    END IF;
END $bridge$;

INSERT INTO schema_migrations (name) VALUES ('008_function7_legacy_permission_ceiling') ON CONFLICT DO NOTHING;
COMMIT;
