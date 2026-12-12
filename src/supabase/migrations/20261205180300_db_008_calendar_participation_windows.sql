-- Migration 008: registration-owned flexible participation windows for Calendar Management (UC-15/UC-16).
-- These intervals are distinct from ActivitySchedule selections and are read-only to the calendar feature.
-- Run after migrations 003 and 007 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"Registration"') IS NULL OR to_regclass('"Activity"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql and registration_schema.sql first: "Registration" or "Activity" does not exist';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "RegistrationParticipationWindow" (
    participation_window_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    registration_id BIGINT NOT NULL REFERENCES "Registration"(registration_id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    location TEXT,
    access_mode TEXT CHECK (access_mode IS NULL OR access_mode IN ('online', 'offline', 'hybrid')),
    access_link TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (starts_at < ends_at)
);

CREATE INDEX IF NOT EXISTS registration_participation_window_registration
    ON "RegistrationParticipationWindow" (registration_id, starts_at);

INSERT INTO schema_migrations (name) VALUES ('008_calendar_participation_windows') ON CONFLICT (name) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON "RegistrationParticipationWindow" TO app_runtime;
GRANT USAGE, SELECT ON SEQUENCE "RegistrationParticipationWindow_participation_window_id_seq" TO app_runtime;
ALTER TABLE "RegistrationParticipationWindow" ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_runtime_full_access ON "RegistrationParticipationWindow" FOR ALL TO app_runtime USING (true) WITH CHECK (true);
COMMIT;
