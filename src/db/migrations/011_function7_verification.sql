BEGIN;
ALTER TABLE "Participation" ADD COLUMN IF NOT EXISTS invalidated_at timestamptz;
INSERT INTO schema_migrations (name) VALUES ('011_function7_verification') ON CONFLICT DO NOTHING;
COMMIT;
