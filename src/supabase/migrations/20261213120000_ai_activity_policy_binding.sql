-- Mirror db/migrations/039_ai_activity_policy_binding.sql and 042_ai_confirmed_section_policy.sql for hosted databases, and bring the hosted preference view
-- in line with numbered 027 once participation invalidation exists.
-- ai_activity_public_v:
--   base_points           the fixed points of the activity's published numeric scoring binding; NULL without one.
--   training_section_key  the section of the published scoring rule, else the section confirmed by Student Affairs
--                         when it belongs to the policy published for the activity's semester (numbered 042).
--   Hosted databases without the pending Function 7 binding table ("ActivityTrainingPolicy") get NULL points and
--   confirmed sections only. Re-run this file after the binding table is deployed there.
-- ai_my_participated_category_v: counts only participation that has not been invalidated, when the column exists.
-- Columns, names and types are unchanged, so CREATE OR REPLACE keeps the owner and grants.
DO $migration$
DECLARE
  bound boolean := to_regclass('public."ActivityTrainingPolicy"') IS NOT NULL;
BEGIN
  EXECUTE format($view$
    CREATE OR REPLACE VIEW public.ai_activity_public_v WITH (security_invoker = false) AS
    SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
           c.name AS category, a.semester_id, o.name AS organization,
           a.capacity, a.registration_opens_at, a.registration_closes_at, a.status,
           %s AS base_points,
           a.capacity - (SELECT count(*) FROM public."Registration" r
                         WHERE r.activity_id = a.activity_id
                           AND r.status IN ('pending_approval', 'confirmed')) AS seats_left,
           (SELECT array_agg(e.faculty_id)
              FROM public."ActivityEligibility" e
             WHERE e.activity_id = a.activity_id) AS faculty_ids,
           (SELECT json_agg(json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'location', s.location)
                            ORDER BY s.starts_at)
              FROM public."ActivitySchedule" s
             WHERE s.activity_id = a.activity_id) AS schedule,
           a.category_id,
           COALESCE(%s, %s) AS training_section_key
    FROM public."Activity" a
    JOIN public."ActivityCategory" c ON c.category_id = a.category_id
    JOIN public."Organization" o ON o.organization_id = a.organization_id
    WHERE a.status IN ('published', 'ongoing')
  $view$,
  CASE WHEN bound THEN $sql$(SELECT s.base_points::numeric
      FROM public."ActivityTrainingPolicy" b
      JOIN public."ActivityScore" s ON s.activity_id = b.activity_id AND s.policy_version_id = b.policy_version_id
      WHERE b.activity_id = a.activity_id AND b.mode = 'required_numeric_base')$sql$
    ELSE 'NULL::numeric' END,
  CASE WHEN bound THEN $sql$(SELECT r.section_key
      FROM public."ActivityTrainingPolicy" b
      JOIN public."TrainingPolicyRule" r ON r.policy_key = b.policy_key AND r.rule_key = b.base_rule_key
      WHERE b.activity_id = a.activity_id)$sql$
    ELSE 'NULL::text' END,
  CASE WHEN to_regclass('public."SemesterTrainingPolicy"') IS NOT NULL THEN $sql$CASE WHEN a.section_classification = 'confirmed'
      AND a.training_policy_key = (SELECT p.policy_key FROM public."SemesterTrainingPolicy" p
                                   WHERE p.semester_id = COALESCE(a.scoring_semester_id, a.semester_id))
      THEN a.training_section_key END$sql$
    ELSE 'NULL::text' END);

  IF EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public."Participation"'::regclass
             AND attname = 'invalidated_at' AND NOT attisdropped) THEN
    CREATE OR REPLACE VIEW public.ai_my_participated_category_v WITH (security_invoker = false) AS
    SELECT r.user_id, a.category_id, count(*)::int AS participations
    FROM public."Participation" p
    JOIN public."Registration" r ON r.registration_id = p.registration_id
    JOIN public."Activity" a ON a.activity_id = r.activity_id
    WHERE p.invalidated_at IS NULL
    GROUP BY r.user_id, a.category_id;
  END IF;
END
$migration$;

REVOKE ALL ON public.ai_activity_public_v FROM anon, authenticated;
REVOKE ALL ON public.ai_my_participated_category_v FROM anon, authenticated;
