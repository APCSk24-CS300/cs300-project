CREATE TEMP TABLE release_dispositions AS
SELECT coalesce(jsonb_object_agg(p.name, CASE p.phase WHEN 'superseded' THEN 'superseded'
  ELSE 'profile_excluded' END), '{}'::jsonb) AS value
FROM release_plan p CROSS JOIN release_context c LEFT JOIN release_ledger l USING (name)
WHERE l.name IS NULL AND (p.phase IN ('superseded','profile') OR (p.phase = 'ai' AND NOT c.ai_enabled));

DO $receipt_exists$
BEGIN
  IF to_regclass('public.numbered_migration_plans') IS NULL THEN
    RAISE EXCEPTION 'The numbered release plan has not started';
  END IF;
END
$receipt_exists$;

DO $postconditions$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans WHERE version = 'd3.1-v1')
    OR EXISTS (SELECT FROM release_plan p CROSS JOIN release_context c LEFT JOIN release_ledger l USING (name)
      WHERE l.name IS NULL AND (p.phase IN ('base','core') OR (p.phase = 'ai' AND c.ai_enabled))) THEN
    RAISE EXCEPTION 'The numbered release plan is incomplete';
  END IF;
  PERFORM pg_temp.check_policy_catalogue();
  IF to_regclass('public."ActivityTopicCredit"') IS NULL
    OR to_regclass('public.activity_training_section') IS NULL
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."Activity"'::regclass
      AND conname = 'activity_training_section_fk' AND convalidated AND confmatchtype = 'f')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."Activity"'::regclass
      AND conname = 'activity_training_section_classification' AND convalidated)
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid = 'public."ActivityTopicCredit"'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public."ActivityTopicCredit"'::regclass
      AND polname = 'app_runtime_read' AND polcmd = 'r' AND polroles = ARRAY['app_runtime'::regrole::oid])
    OR NOT has_table_privilege('app_runtime','public."ActivityTopicCredit"','SELECT')
    OR NOT has_table_privilege('app_runtime','public."TrainingPolicySectionText"','SELECT') THEN
    RAISE EXCEPTION 'Activity policy replacement postconditions failed';
  END IF;

  IF EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('app_runtime','phase_c_publisher','phase_c_requests','ai_gateway')
    AND (has_any_column_privilege(r.oid,'public.schema_migrations'::regclass,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_any_column_privilege(r.oid,'public.numbered_migration_plans'::regclass,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(r.oid,'public.schema_migrations'::regclass,'DELETE,TRUNCATE')
      OR has_table_privilege(r.oid,'public.numbered_migration_plans'::regclass,'DELETE,TRUNCATE'))) THEN
    RAISE EXCEPTION 'A service role can access a migration ledger';
  END IF;

  IF (SELECT ai_enabled FROM release_context) THEN
    IF NOT has_table_privilege('ai_gateway','public.ai_training_section_v','SELECT')
      OR NOT has_table_privilege('ai_gateway','public.ai_my_interest_v','SELECT')
      OR NOT has_table_privilege('ai_gateway','public.ai_my_participated_category_v','SELECT')
      OR NOT has_table_privilege('ai_gateway','public.ai_activity_public_v','SELECT')
      OR NOT has_table_privilege('ai_gateway','public.ai_my_registration_v','SELECT')
      OR NOT has_table_privilege('ai_gateway','public.ai_my_score_v','SELECT')
      OR (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.ai_activity_public_v'::regclass
        AND attname IN ('category_id','training_section_key') AND NOT attisdropped) <> 2
      OR position('invalidated_at IS NULL' IN pg_get_viewdef('public.ai_my_participated_category_v'::regclass)) = 0
      OR position('"ParticipationListVersion"' IN pg_get_viewdef('public.ai_my_registration_v'::regclass)) = 0
      OR position('invalidated_at IS NULL' IN pg_get_viewdef('public.ai_my_score_v'::regclass)) = 0
      OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.ai_my_registration_v'::regclass
        AND attname = 'activity_id' AND NOT attisdropped) THEN
      RAISE EXCEPTION 'Official or ranked AI projections do not match the numbered release';
    END IF;
  END IF;
END
$postconditions$;

SELECT :'plan_mode' = 'apply' AS complete_release \gset
\if :complete_release
UPDATE public.numbered_migration_plans SET completed_at = statement_timestamp(),
  dispositions = (SELECT value FROM release_dispositions)
  WHERE version = 'd3.1-v1' AND completed_at IS NULL;
\endif
DO $verified$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans p CROSS JOIN release_dispositions d
    WHERE p.version = 'd3.1-v1' AND p.completed_at IS NOT NULL AND p.dispositions = d.value) THEN
    RAISE EXCEPTION 'The completed numbered plan has missing or incompatible migration dispositions';
  END IF;
END
$verified$;

SELECT p.version, p.origin, (SELECT count(*) FROM release_ledger) AS applied, p.dispositions
FROM public.numbered_migration_plans p WHERE version = 'd3.1-v1';
