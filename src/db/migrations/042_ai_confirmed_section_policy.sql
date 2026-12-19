-- Migration 042: a confirmed section counts for the AI ranking only when it belongs to the policy published for the
-- activity's scoring semester (its scoring semester, else its semester; "SemesterTrainingPolicy").
-- Migration 039 used any confirmed section by its first digit, but the older policy (hcmus-1028-2020-v1) numbers its
-- categories differently from the handbook policy, so an old section could be matched to the wrong missing points.
-- The section of a published scoring rule is unchanged: its binding is always to the semester's published policy.
-- Without a published policy for that semester, a confirmed section does not count.
-- Same columns, names and types as 039, so CREATE OR REPLACE keeps the owner and the ai_gateway grant.
-- The AI schema is optional in local PostgreSQL: nothing is changed when ai_activity_public_v does not exist.
-- Run after migrations 020 and 039 (normally run by db/migrate.sh). Safe to run more than once.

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
                   CASE WHEN a.section_classification = 'confirmed' AND a.training_policy_key = (
                       SELECT p.policy_key FROM public."SemesterTrainingPolicy" p
                       WHERE p.semester_id = COALESCE(a.scoring_semester_id, a.semester_id))
                   THEN a.training_section_key END
               ) AS training_section_key
        FROM public."Activity" a
        JOIN public."ActivityCategory" c ON c.category_id = a.category_id
        JOIN public."Organization" o ON o.organization_id = a.organization_id
        WHERE a.status IN ('published', 'ongoing');
    END IF;
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('042_ai_confirmed_section_policy') ON CONFLICT (name) DO NOTHING;

COMMIT;
