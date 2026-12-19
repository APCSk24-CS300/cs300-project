-- Migration 039: align the AI activity view with the published training policy (Phase B to D2 scoring decisions).
--   base_points           the fixed points of the activity's published scoring binding ("ActivityTrainingPolicy", mode
--                         required_numeric_base) for its bound policy version; NULL when the activity has no numeric
--                         binding. It no longer adds up every "ActivityScore" row across policy versions.
--   training_section_key  the section of the organizer's published scoring rule when there is one; otherwise the
--                         activity's section only once Student Affairs has confirmed it (section_classification
--                         'confirmed'). Proposed sections are ignored. The ranking of search_activities reads it.
-- Same columns, names and types as 026, so CREATE OR REPLACE keeps the owner and the ai_gateway grant. The AI role
-- still has no access to "ActivityTrainingPolicy", "TrainingPolicyRule" or "ActivityScore" themselves.
-- The AI schema is optional in local PostgreSQL: nothing is changed when ai_activity_public_v does not exist.
-- Run after migrations 022, 026, 033 and 038 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $migration$
BEGIN
    IF to_regclass('public.ai_activity_public_v') IS NOT NULL THEN
        CREATE OR REPLACE VIEW public.ai_activity_public_v AS
        SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
               c.name AS category, a.semester_id, o.name AS organization,
               a.capacity, a.registration_opens_at, a.registration_closes_at, a.status,
               (SELECT s.base_points::numeric
                FROM public."ActivityTrainingPolicy" b
                JOIN public."ActivityScore" s ON s.activity_id = b.activity_id AND s.policy_version_id = b.policy_version_id
                WHERE b.activity_id = a.activity_id AND b.mode = 'required_numeric_base') AS base_points,
               a.capacity - (SELECT count(*) FROM public."Registration" r
                             WHERE r.activity_id = a.activity_id AND r.status IN ('pending_approval', 'confirmed')) AS seats_left,
               (SELECT array_agg(e.faculty_id) FROM public."ActivityEligibility" e WHERE e.activity_id = a.activity_id) AS faculty_ids,
               (SELECT json_agg(json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'location', s.location)
                                ORDER BY s.starts_at)
                FROM public."ActivitySchedule" s WHERE s.activity_id = a.activity_id) AS schedule,
               a.category_id,
               COALESCE(
                   (SELECT r.section_key
                    FROM public."ActivityTrainingPolicy" b
                    JOIN public."TrainingPolicyRule" r ON r.policy_key = b.policy_key AND r.rule_key = b.base_rule_key
                    WHERE b.activity_id = a.activity_id),
                   CASE WHEN a.section_classification = 'confirmed' THEN a.training_section_key END
               ) AS training_section_key
        FROM public."Activity" a
        JOIN public."ActivityCategory" c ON c.category_id = a.category_id
        JOIN public."Organization" o ON o.organization_id = a.organization_id
        WHERE a.status IN ('published', 'ongoing');
    END IF;
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('039_ai_activity_policy_binding') ON CONFLICT (name) DO NOTHING;

COMMIT;
