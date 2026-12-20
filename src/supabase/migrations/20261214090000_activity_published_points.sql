-- Mirror db/migrations/040_activity_published_points.sql for hosted databases.
-- Without the pending Function 7 binding table ("ActivityTrainingPolicy") the view is empty, so Activity Discovery
-- shows no points. Re-run this file after the binding table is deployed. Same columns and types either way.
DO $migration$
BEGIN
  IF to_regclass('public."ActivityTrainingPolicy"') IS NOT NULL THEN
    CREATE OR REPLACE VIEW public.activity_published_points_v WITH (security_invoker = false) AS
    SELECT b.activity_id, s.base_points::numeric AS base_points, b.criterion_id::text AS criterion_id, cr.name::text AS criterion_name
    FROM public."ActivityTrainingPolicy" b
    JOIN public."ActivityScore" s ON s.activity_id = b.activity_id AND s.policy_version_id = b.policy_version_id
    JOIN public."ScoreCriterion" cr ON cr.criterion_id = b.criterion_id
    WHERE b.mode = 'required_numeric_base';
  ELSE
    CREATE OR REPLACE VIEW public.activity_published_points_v WITH (security_invoker = false) AS
    SELECT NULL::text AS activity_id, NULL::numeric AS base_points, NULL::text AS criterion_id, NULL::text AS criterion_name
    WHERE false;
  END IF;
  IF to_regrole('app_runtime') IS NOT NULL THEN
    GRANT SELECT ON public.activity_published_points_v TO app_runtime;
  END IF;
END
$migration$;

REVOKE ALL ON public.activity_published_points_v FROM PUBLIC, anon, authenticated;
