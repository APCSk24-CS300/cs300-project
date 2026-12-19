DO $extension$
BEGIN
  IF EXISTS (SELECT FROM release_plan p LEFT JOIN release_ledger l USING (name)
    WHERE p.phase = 'extension' AND l.name IS NULL)
    OR to_regprocedure('public.phase_d_scoring_claims()') IS NULL
    OR to_regclass('phase_d_scope.signing_key') IS NULL
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."TrainingPolicyEvidence"'::regclass
      AND tgname = 'phase_d_scoped_evidence_lineage' AND tgenabled IN ('O','A') AND tginitdeferred)
    OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('app_runtime','phase_c_requests','ai_gateway')
      AND has_any_column_privilege(r.oid,'phase_d_scope.signing_key'::regclass,'SELECT,INSERT,UPDATE,REFERENCES')) THEN
    RAISE EXCEPTION 'Scoped scoring extension postconditions failed';
  END IF;
END
$extension$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v2',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.1-v1' ON CONFLICT (version) DO NOTHING;
\endif
DO $verified$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.1-v1'
    WHERE current_plan.version = 'd3.2-v2' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The scoped scoring plan receipt is missing or incompatible with D3.1';
  END IF;
END
$verified$;

DO $session_eligibility$
BEGIN
  IF position('required.mandatory' IN pg_get_functiondef('public.function7_valid_participation_snapshot(jsonb,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Participation snapshot session eligibility postcondition failed';
  END IF;
END
$session_eligibility$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v3',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v2' ON CONFLICT (version) DO NOTHING;
\endif
DO $session_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v2'
    WHERE current_plan.version = 'd3.2-v3' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The session eligibility plan receipt is missing or incompatible with D3.2';
  END IF;
END
$session_receipt$;

DO $handbook$
BEGIN
  IF (SELECT count(*) FROM public."TrainingPolicySection" WHERE policy_key = 'hcmus-1028-2020-handbook-v1') <> 51
    OR (SELECT count(*) FROM public."TrainingPolicyRule" WHERE policy_key = 'hcmus-1028-2020-handbook-v1') <> 75
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."TrainingPolicyEvidence"'::regclass
      AND tgname = 'handbook_verified_evidence_amount' AND tgenabled IN ('O','A')) THEN
    RAISE EXCEPTION 'Handbook catalogue or evidence guard postcondition failed';
  END IF;
END
$handbook$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v4',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v3' ON CONFLICT (version) DO NOTHING;
\endif
DO $handbook_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v3'
    WHERE current_plan.version = 'd3.2-v4' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The handbook plan receipt is missing or incompatible with D3.2';
  END IF;
END
$handbook_receipt$;

DO $localization$
BEGIN
  IF (SELECT count(*) FROM public."TrainingPolicyLocalizedText"
      WHERE policy_key = 'hcmus-1028-2020-handbook-v1') <> 410
    OR NOT (SELECT relrowsecurity FROM pg_class
      WHERE oid = 'public."TrainingPolicyLocalizedText"'::regclass)
    OR EXISTS (SELECT FROM pg_roles r WHERE rolname IN ('app_runtime','phase_c_requests')
      AND (NOT has_table_privilege(r.oid,'public."TrainingPolicyLocalizedText"','SELECT')
        OR has_table_privilege(r.oid,'public."TrainingPolicyLocalizedText"','INSERT,UPDATE,DELETE,TRUNCATE'))) THEN
    RAISE EXCEPTION 'Handbook localization postconditions failed';
  END IF;
END
$localization$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v5',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v4' ON CONFLICT (version) DO NOTHING;
\endif
DO $localization_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v4'
    WHERE current_plan.version = 'd3.2-v5' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The localization plan receipt is missing or incompatible with D3.2';
  END IF;
END
$localization_receipt$;

DO $ai_policy_binding$
BEGIN
  IF to_regclass('public.ai_activity_public_v') IS NOT NULL
    AND position('"ActivityTrainingPolicy"' IN pg_get_viewdef('public.ai_activity_public_v'::regclass)) = 0 THEN
    RAISE EXCEPTION 'AI activity policy binding postcondition failed';
  END IF;
END
$ai_policy_binding$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v6',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v5' ON CONFLICT (version) DO NOTHING;
\endif
DO $ai_policy_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v5'
    WHERE current_plan.version = 'd3.2-v6' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The AI policy binding plan receipt is missing or incompatible with D3.2';
  END IF;
END
$ai_policy_receipt$;

DO $published_points$
BEGIN
  IF to_regclass('public.activity_published_points_v') IS NULL
    OR (to_regrole('app_runtime') IS NOT NULL
      AND NOT has_table_privilege('app_runtime','public.activity_published_points_v','SELECT'))
    OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','ai_gateway')
      AND has_table_privilege(r.oid,'public.activity_published_points_v','SELECT'))
    OR (to_regclass('public.ai_training_section_v') IS NOT NULL
      AND position('"TrainingPolicyLocalizedText"' IN pg_get_viewdef('public.ai_training_section_v'::regclass)) = 0) THEN
    RAISE EXCEPTION 'Published points or handbook AI knowledge postcondition failed';
  END IF;
END
$published_points$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v7',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v6' ON CONFLICT (version) DO NOTHING;
\endif
DO $published_points_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v6'
    WHERE current_plan.version = 'd3.2-v7' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The published points plan receipt is missing or incompatible with D3.2';
  END IF;
END
$published_points_receipt$;

DO $confirmed_section$
BEGIN
  IF to_regclass('public.ai_activity_public_v') IS NOT NULL
    AND position('"SemesterTrainingPolicy"' IN pg_get_viewdef('public.ai_activity_public_v'::regclass)) = 0 THEN
    RAISE EXCEPTION 'AI confirmed section policy postcondition failed';
  END IF;
END
$confirmed_section$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v8',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v7' ON CONFLICT (version) DO NOTHING;
\endif
DO $confirmed_section_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v7'
    WHERE current_plan.version = 'd3.2-v8' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The confirmed section plan receipt is missing or incompatible with D3.2';
  END IF;
END
$confirmed_section_receipt$;

SELECT p.version, p.origin, (SELECT count(*) FROM release_ledger) AS applied, p.dispositions
FROM public.numbered_migration_plans p WHERE p.version = 'd3.2-v8';
