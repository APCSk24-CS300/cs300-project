BEGIN;

ALTER TABLE "ImportSession" DROP CONSTRAINT IF EXISTS import_session_resource_check;
ALTER TABLE "ImportSession" ADD CONSTRAINT import_session_resource_check
    CHECK (resource IN ('users', 'user-role', 'score-criteria', 'activity-categories', 'activities',
                        'attendance', 'non-activity-scores'));

WITH missing AS (
    SELECT code, description
    FROM (VALUES ('participation.read_own', 'Read own participation history'),
                 ('score.read_own', 'Read own training scores')) AS permissions(code, description)
    WHERE NOT EXISTS (SELECT 1 FROM "Permission" p WHERE p.code = permissions.code)
)
INSERT INTO "Permission" (permission_id, code, description)
SELECT (SELECT COALESCE(max(permission_id), 0) FROM "Permission") + row_number() OVER (ORDER BY code),
       code, description
FROM missing;

INSERT INTO "RolePermission" (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM "Role" r CROSS JOIN "Permission" p
WHERE r.code = 'student' AND p.code IN ('participation.read_own', 'score.read_own')
ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations (name) VALUES ('009_function7_previews') ON CONFLICT DO NOTHING;
COMMIT;
