-- Migration 010: the sessions a student is booked into, for the assistant's activity search, so it can leave out
-- activities that clash with the student's schedule (specs/003-ai-assistant-safety, BR-REG-14).
-- Same rule as RegistrationRepository.bookedSessions: confirmed registrations, the chosen sessions or, when the
-- registration chose none, all of the activity's sessions. Overlaps are then checked in code with
-- helper/scheduleOverlap.ts, the function registration uses.
-- Here and not in ai_schema.sql: "RegistrationSession" comes from registration_schema.sql, which runs later.
-- Run after registration_schema.sql and migration 001 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"RegistrationSession"') IS NULL THEN
        RAISE EXCEPTION 'Run registration_schema.sql first: the table "RegistrationSession" does not exist';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_gateway') THEN
        RAISE EXCEPTION 'Run ai_schema.sql first: the role ai_gateway does not exist';
    END IF;
END $$;

CREATE OR REPLACE VIEW ai_my_booked_session_v AS
SELECT r.user_id, r.activity_id, s.starts_at, s.ends_at
FROM "Registration" r
JOIN "ActivitySchedule" s ON s.activity_id = r.activity_id
WHERE r.status = 'confirmed'
  AND (EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id AND rs.schedule_id = s.schedule_id)
       OR NOT EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id));

GRANT SELECT ON ai_my_booked_session_v TO ai_gateway;

INSERT INTO schema_migrations (name) VALUES ('010_ai_booked_sessions') ON CONFLICT (name) DO NOTHING;

COMMIT;
