-- Migration 040: the points an activity awards, as published by its organizer (Phase D1 scoring binding).
-- activity_published_points_v gives one row per activity with a published numeric binding ("ActivityTrainingPolicy",
-- mode required_numeric_base): the fixed points of its bound policy version and the bound legacy criterion.
-- Activity Discovery reads it instead of the newest "ActivityScore" row, which ignored the semester binding.
-- The view runs with its owner's rights, so the normal runtime gets read-only access to published points without any
-- access to "ActivityTrainingPolicy" itself. Run after migrations 022 and 031. Safe to run more than once.

BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE OR REPLACE VIEW public.activity_published_points_v WITH (security_invoker = false) AS
SELECT b.activity_id, s.base_points::numeric AS base_points, b.criterion_id::text AS criterion_id, cr.name::text AS criterion_name
FROM public."ActivityTrainingPolicy" b
JOIN public."ActivityScore" s ON s.activity_id = b.activity_id AND s.policy_version_id = b.policy_version_id
JOIN public."ScoreCriterion" cr ON cr.criterion_id = b.criterion_id
WHERE b.mode = 'required_numeric_base';

REVOKE ALL ON public.activity_published_points_v FROM PUBLIC;
DO $grants$
BEGIN
  IF to_regrole('app_runtime') IS NOT NULL THEN
    GRANT SELECT ON public.activity_published_points_v TO app_runtime;
  END IF;
END
$grants$;

INSERT INTO schema_migrations (name) VALUES ('040_activity_published_points') ON CONFLICT (name) DO NOTHING;

COMMIT;
