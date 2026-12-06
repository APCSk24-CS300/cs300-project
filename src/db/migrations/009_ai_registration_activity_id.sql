-- Migration 009: add activity_id to the AI view ai_my_registration_v, so the assistant's activity search can leave out
-- activities the student already registered for (specs/003-ai-assistant-safety). Same view as db/ai_schema.sql.
-- Run after ai_schema.sql and migration 001 (normally run by db/migrate.sh). Safe to run more than once.
-- The new column is added last, so CREATE OR REPLACE VIEW keeps the existing columns and the ai_gateway grant.

BEGIN;

DO $$
BEGIN
    IF to_regclass('ai_my_registration_v') IS NULL THEN
        RAISE EXCEPTION 'Run ai_schema.sql first: the view ai_my_registration_v does not exist';
    END IF;
END $$;

CREATE OR REPLACE VIEW ai_my_registration_v AS
SELECT r.user_id, a.title AS activity_title, r.status, r.registered_at, r.confirmed_at,
       (SELECT count(*) FROM "Attendance" t WHERE t.registration_id = r.registration_id AND t.status = 'attended') AS sessions_attended,
       (SELECT count(*) FROM "ActivitySchedule" s WHERE s.activity_id = r.activity_id) AS sessions_total,
       r.activity_id
FROM "Registration" r
JOIN "Activity" a ON a.activity_id = r.activity_id;

INSERT INTO schema_migrations (name) VALUES ('009_ai_registration_activity_id') ON CONFLICT (name) DO NOTHING;

COMMIT;
