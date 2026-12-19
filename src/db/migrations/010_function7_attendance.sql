BEGIN;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0);
INSERT INTO schema_migrations (name) VALUES ('010_function7_attendance') ON CONFLICT DO NOTHING;
COMMIT;
