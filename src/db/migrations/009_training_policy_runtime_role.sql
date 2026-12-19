-- The hosted database creates app_runtime separately. A local Compose database
-- needs this role before 010_training_policy_sections grants it read access.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOLOGIN;
  END IF;
END $$;
INSERT INTO schema_migrations (name)
VALUES ('009_training_policy_runtime_role')
ON CONFLICT DO NOTHING;
COMMIT;
