-- Migration 027: the categories a student has taken part in, for the ranking of their activity search
-- (specs/003-ai-assistant-safety). A student's preferences are the categories they chose ("UserInterest") plus the
-- categories they have verified participation in at least a few times (the threshold is in AiToolViewsRepository).
-- Counts verified participation that has not been invalidated (migration 011).
-- The AI schema is optional in local PostgreSQL: nothing is changed when the role ai_gateway does not exist.
-- Run after migrations 011 and 026 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $migration$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_gateway') THEN
        CREATE OR REPLACE VIEW ai_my_participated_category_v AS
        SELECT r.user_id, a.category_id, count(*)::int AS participations
        FROM "Participation" p
        JOIN "Registration" r ON r.registration_id = p.registration_id
        JOIN "Activity" a ON a.activity_id = r.activity_id
        WHERE p.invalidated_at IS NULL
        GROUP BY r.user_id, a.category_id;
        GRANT SELECT ON ai_my_participated_category_v TO ai_gateway;
    END IF;
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('027_ai_participated_categories') ON CONFLICT (name) DO NOTHING;

COMMIT;
