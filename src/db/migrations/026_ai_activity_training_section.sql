-- Migration 026: ranking of a student's activity search by missing points and interests (specs/003-ai-assistant-safety).
-- Adds two columns to ai_activity_public_v (made again, see below, and granted to ai_gateway again):
--   category_id           matched against ai_my_interest_v (the student's "UserInterest" categories)
--   training_section_key  the policy section the activity counts under, e.g. '2.3'; NULL when unclassified.
--                         Its first digit is the score category ("Section 2") whose missing points it can fill.
-- Also creates ai_my_interest_v when the database was built before ai_schema.sql had it.
-- The AI schema is optional in local PostgreSQL: nothing is changed when ai_activity_public_v does not exist.
-- Run after migration 010 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $migration$
BEGIN
    IF to_regclass('ai_activity_public_v') IS NOT NULL THEN
        -- Dropped and made again rather than replaced: databases built from an older ai_schema.sql have a view
        -- without base_points, which CREATE OR REPLACE cannot reshape. Nothing depends on the view; the grant is restored.
        DROP VIEW ai_activity_public_v;
        CREATE VIEW ai_activity_public_v AS
        SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
               c.name AS category, a.semester_id, o.name AS organization,
               a.capacity, a.registration_opens_at, a.registration_closes_at, a.status,
               (SELECT sum(s.base_points) FROM "ActivityScore" s WHERE s.activity_id = a.activity_id) AS base_points,
               a.capacity - (SELECT count(*) FROM "Registration" r
                             WHERE r.activity_id = a.activity_id AND r.status IN ('pending_approval', 'confirmed')) AS seats_left,
               (SELECT array_agg(e.faculty_id) FROM "ActivityEligibility" e WHERE e.activity_id = a.activity_id) AS faculty_ids,
               (SELECT json_agg(json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'location', s.location)
                                ORDER BY s.starts_at)
                FROM "ActivitySchedule" s WHERE s.activity_id = a.activity_id) AS schedule,
               a.category_id,
               a.training_section_key
        FROM "Activity" a
        JOIN "ActivityCategory" c ON c.category_id = a.category_id
        JOIN "Organization" o ON o.organization_id = a.organization_id
        WHERE a.status IN ('published', 'ongoing');
        GRANT SELECT ON ai_activity_public_v TO ai_gateway;

        -- The student's interests, read by the ranking. Older databases were built before ai_schema.sql had it.
        CREATE OR REPLACE VIEW ai_my_interest_v AS
        SELECT i.user_id, c.category_id, c.name AS category
        FROM "UserInterest" i
        JOIN "ActivityCategory" c ON c.category_id = i.category_id;
        GRANT SELECT ON ai_my_interest_v TO ai_gateway;
    END IF;
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('026_ai_activity_training_section') ON CONFLICT (name) DO NOTHING;

COMMIT;
