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

DO $private_scoring_rls$
DECLARE
  item record;
  request_effects boolean := EXISTS (SELECT FROM release_ledger WHERE name='050_c4_request_scoring_effects');
BEGIN
  -- A valid evidence lock must also be able to read its policy dependencies.
  FOR item IN SELECT * FROM (VALUES
      ('TrainingEvidenceState', ARRAY['record_id','student_user_id','semester_id','policy_key','activity_id','interpretation_revision']),
      ('TrainingEvidenceReview', ARRAY['review_id','actor_user_id','semester_id','policy_key','activity_id','interpretation_revision','receipt','expires_at'])
    ) AS dependencies(relation_name,column_names) LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=format('public.%I',item.relation_name)::regclass AND relrowsecurity)
      OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=format('public.%I',item.relation_name)::regclass
        AND polname='reconciled_scoring_evidence_read' AND polcmd='r' AND polpermissive
        AND polroles=ARRAY['app_runtime'::regrole::oid] AND pg_get_expr(polqual,polrelid)='true')
      OR EXISTS (SELECT FROM unnest(item.column_names) AS c(name)
        WHERE NOT has_column_privilege('app_runtime',format('public.%I',item.relation_name),c.name,'SELECT')) THEN
      RAISE EXCEPTION 'Missing private scoring policy dependency access on %',item.relation_name;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('public."TrainingPolicyEvidence"'::regclass,
      'public."TrainingAssessmentContext"'::regclass) AND relrowsecurity) <> 2 THEN
    RAISE EXCEPTION 'Private scoring RLS is not enabled';
  END IF;
  IF (SELECT count(*) FROM pg_policy WHERE polrelid IN ('public."TrainingPolicyEvidence"'::regclass,
      'public."TrainingAssessmentContext"'::regclass) AND polname <> 'd2b_lifecycle_read') <> (CASE WHEN request_effects THEN 12 ELSE 11 END) THEN
    RAISE EXCEPTION 'Unexpected private scoring policy inventory';
  END IF;
  FOR item IN SELECT * FROM (VALUES
      ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_read','r','phase_c_requests'),
      ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_lock','w','phase_c_requests'),
      ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_insert','a','phase_c_requests'),
      ('TrainingAssessmentContext','phase_d_scoped_assessment_insert','a','app_runtime'),
      ('TrainingAssessmentContext','phase_d_scoped_assessment_update','w','app_runtime'),
      ('TrainingAssessmentContext','phase_d_owned_assessment_read','r','phase_c_requests'),
      ('TrainingPolicyEvidence','app_runtime_read','r','app_runtime'),
      ('TrainingAssessmentContext','app_runtime_read','r','app_runtime'),
      ('TrainingPolicyEvidence','reconciled_reviewed_evidence_insert','a','app_runtime'),
      ('TrainingPolicyEvidence','reconciled_reviewed_evidence_lock','w','app_runtime'),
      ('TrainingPolicyEvidence','shared_requests_scoped_evidence_lock','w','app_runtime')
    ) AS expected(relation_name, policy_name, command, role_name) LOOP
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=format('public.%I',item.relation_name)::regclass
        AND polname=item.policy_name AND polcmd::text=item.command AND polpermissive
        AND polroles=ARRAY[item.role_name::regrole::oid]
        AND (item.policy_name NOT IN ('reconciled_reviewed_evidence_lock','phase_d_scoped_request_evidence_lock','shared_requests_scoped_evidence_lock')
          OR pg_get_expr(polwithcheck,polrelid)='false')) THEN
      RAISE EXCEPTION 'Unexpected private scoring policy % on %',item.policy_name,item.relation_name;
    END IF;
  END LOOP;
  -- Migration 050 adds a SELECT policy. Compare its deparsed predicate as well as its catalog metadata.
  IF request_effects AND NOT EXISTS (
      SELECT FROM pg_policy WHERE polrelid='public."TrainingAssessmentContext"'::regclass
        AND polname='declarative_assessment_context_read' AND polcmd='r' AND polpermissive
        AND polroles=ARRAY['app_runtime'::regrole::oid] AND polwithcheck IS NULL
        AND regexp_replace(pg_get_expr(polqual,polrelid), '[[:space:]]+', ' ', 'g')
          = btrim(regexp_replace($assessment_policy$
    (phase_d_assessment_write_scope(student_user_id, semester_id, NULL::text) OR (EXISTS ( SELECT FROM ( SELECT
    phase_d_scoring_claims() AS claim) signed WHERE (((signed.claim ->> 'student'::text) =
    "TrainingAssessmentContext".student_user_id) AND ((signed.claim ->> 'semester'::text) =
    ("TrainingAssessmentContext".semester_id)::text) AND ((((signed.claim ->> 'operation'::text) =
    'student_subject'::text) AND ((signed.claim ->> 'actor'::text) = (signed.claim ->> 'student'::text))) OR
    (((signed.claim ->> 'operation'::text) = ANY (ARRAY['request_read'::text, 'request_approve'::text])) AND
    (EXISTS ( SELECT FROM ("ManagedRequest" h JOIN "ManagedRequestAssignment" a USING (request_id)) WHERE
    (((h.request_id)::text = (signed.claim ->> 'request'::text)) AND (h.kind = 'non_activity_score_appeal'::text)
    AND (h.policy_subject = 'assessment-context'::text) AND (h.owner_id = (signed.claim ->> 'student'::text)) AND
    ((h.semester_id)::text = (signed.claim ->> 'semester'::text)) AND ((h.current_revision)::text = (signed.claim
    ->> 'revision'::text)) AND ((a.assignment_id)::text = (signed.claim ->> 'assignment'::text)) AND (a.manager_id
    = (signed.claim ->> 'actor'::text)) AND phase_d_live_manager(a.manager_id, 'appeal.review'::text) AND
    phase_d_live_manager(a.manager_id, 'score.submit'::text) AND (((a.ended_at IS NULL) AND ((h.version)::text =
    (signed.claim ->> 'version'::text))) OR (((signed.claim ->> 'operation'::text) = 'request_approve'::text) AND
    (a.end_reason = 'decision'::text) AND (((h.version - 1))::text = (signed.claim ->>
    'version'::text)))))))))))))
  $assessment_policy$, '[[:space:]]+', ' ', 'g'))) THEN
    RAISE EXCEPTION 'Unexpected declarative assessment-context read authorization';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingPolicyEvidence"'::regclass
      AND tgname='phase_c_manual_evidence_insert' AND tgtype=7 AND tgenabled IN ('O','A')
      AND tgfoid='public.phase_d_policy_evidence_guard()'::regprocedure)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingPolicyEvidence"'::regclass
      AND tgname='phase_c_manual_evidence_lock_only' AND tgtype=18 AND tgenabled IN ('O','A')
      AND tgfoid='public.phase_d_policy_evidence_guard()'::regprocedure)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingPolicyEvidence"'::regclass
      AND tgname='phase_d_scoped_evidence_lineage' AND tgenabled IN ('O','A') AND tginitdeferred
      AND tgfoid='public.phase_d_require_scoped_evidence_lineage()'::regprocedure) THEN
    RAISE EXCEPTION 'Missing private scoring evidence guard';
  END IF;
  IF EXISTS (SELECT FROM pg_roles r CROSS JOIN pg_class c
      WHERE r.rolname IN ('app_runtime','phase_c_requests','phase_c_publisher','ai_gateway')
      AND c.oid IN ('public."TrainingPolicyEvidence"'::regclass,'public."TrainingAssessmentContext"'::regclass)
      AND (r.rolsuper OR r.rolbypassrls OR c.relowner=r.oid
        OR has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER')
        OR (r.rolname IN ('phase_c_publisher','ai_gateway')
          AND has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))) THEN
    RAISE EXCEPTION 'Unexpected private scoring service privilege';
  END IF;
  IF NOT has_table_privilege('app_runtime','public."TrainingPolicyEvidence"','SELECT')
    OR NOT has_table_privilege('app_runtime','public."TrainingAssessmentContext"','SELECT')
    OR NOT has_column_privilege('phase_c_requests','public."TrainingAssessmentContext"','verified_at','SELECT')
    OR has_any_column_privilege('phase_c_requests','public."TrainingAssessmentContext"','INSERT,UPDATE')
    OR has_column_privilege('phase_c_requests','public."TrainingAssessmentContext"','evidence_ref','SELECT')
    OR has_column_privilege('phase_c_requests','public."TrainingAssessmentContext"','verified_by_user_id','SELECT')
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."TrainingPolicyEvidence"'::regclass
      AND attnum>0 AND NOT attisdropped AND attname<>'evidence_id'
      AND (has_column_privilege('app_runtime',attrelid,attnum,'UPDATE')
        OR has_column_privilege('phase_c_requests',attrelid,attnum,'UPDATE'))) THEN
    RAISE EXCEPTION 'Private scoring column privilege contract failed';
  END IF;
  FOR item IN SELECT * FROM (VALUES ('User','user_id'), ('Role','role_id'),
      ('UserPermission','permission_id'), ('Permission','permission_id'),
      ('RoleAllowedPermission','permission_code')) AS keys(relation_name,column_name) LOOP
    IF NOT EXISTS (SELECT FROM pg_trigger t JOIN pg_attribute a ON a.attrelid=t.tgrelid
      WHERE t.tgrelid=format('public.%I',item.relation_name)::regclass
        AND a.attname=item.column_name AND t.tgattr::text=a.attnum::text
        AND t.tgname='phase_d_dev_authority_lock_only' AND t.tgtype=18 AND t.tgenabled IN ('O','A')
        AND t.tgqual IS NULL AND t.tgnargs=0
        AND t.tgfoid='public.phase_d_dev_authority_lock_only()'::regprocedure)
      OR NOT has_column_privilege('app_runtime',format('public.%I',item.relation_name),item.column_name,'UPDATE') THEN
      RAISE EXCEPTION 'Missing protected authority lock on %.%',item.relation_name,item.column_name;
    END IF;
  END LOOP;
END
$private_scoring_rls$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v9',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v8' ON CONFLICT (version) DO NOTHING;
\endif
DO $private_scoring_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v8'
    WHERE current_plan.version = 'd3.2-v9' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The private scoring RLS plan receipt is missing or incompatible with D3.2';
  END IF;
END
$private_scoring_receipt$;

DO $backend_rbac$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
      ('UserPermission','user_id','INSERT'), ('UserPermission','permission_id','INSERT'),
      ('UserPermission','granted_by_user_id','INSERT'), ('RolePermission','role_id','INSERT'),
      ('RolePermission','permission_id','INSERT'), ('User','permissions_initialized','UPDATE'),
      ('UserRole','role_id','UPDATE'), ('UserRole','granted_by_user_id','UPDATE'),
      ('UserRole','granted_at','UPDATE'), ('Role','version','UPDATE')) AS grants(relation_name,column_name,privilege_name) LOOP
    IF NOT has_column_privilege('app_runtime',format('public.%I',item.relation_name),item.column_name,item.privilege_name) THEN
      RAISE EXCEPTION 'Missing Backend RBAC grant on %.%',item.relation_name,item.column_name;
    END IF;
  END LOOP;
  IF NOT has_table_privilege('app_runtime','public."UserPermission"','DELETE')
     OR NOT has_table_privilege('app_runtime','public."RolePermission"','DELETE')
     OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."UserRole"'::regclass
        AND tgname IN ('local_foundation_lock_only','phase_d_dev_authority_lock_only'))
     OR to_regprocedure('public.phase_c_replace_manager_permissions(text,text,integer[],integer,text)') IS NOT NULL
     OR to_regprocedure('public.local_admin_initialize_account(text,text,text,integer[],text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Backend RBAC authority postconditions failed';
  END IF;
  -- The Phase C service roles still have only lock privileges on authority rows.
  FOR item IN SELECT * FROM (VALUES ('UserRole'),('Role'),('UserPermission')) AS relations(name) LOOP
    IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=format('public.%I',item.name)::regclass
      AND tgname='phase_c_publisher_lock_only' AND tgtype=18 AND tgenabled IN ('O','A')
      AND tgfoid='public.phase_c_publisher_lock_only()'::regprocedure) THEN
      RAISE EXCEPTION 'Missing specialized runtime authority guard on %',item.name;
    END IF;
  END LOOP;
END
$backend_rbac$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v10',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v9' ON CONFLICT (version) DO NOTHING;
\endif
DO $backend_rbac_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v9'
    WHERE current_plan.version = 'd3.2-v10' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The Backend RBAC plan receipt is missing or incompatible with D3.2-v6';
  END IF;
END
$backend_rbac_receipt$;

DO $scoring_activation$
BEGIN
  IF NOT has_column_privilege('app_runtime','public."ScoringPolicyVersion"','activated_at','UPDATE')
     OR NOT has_column_privilege('app_runtime','public."ScoringPolicyVersion"','version','UPDATE')
     OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."ScoringPolicyVersion"'::regclass
       AND tgname='phase_d_runtime_lock_only') THEN
    RAISE EXCEPTION 'Scoring policy activation postconditions failed';
  END IF;
END
$scoring_activation$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v11',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v10' ON CONFLICT (version) DO NOTHING;
\endif
DO $scoring_activation_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v10'
    WHERE current_plan.version = 'd3.2-v11' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The scoring activation plan receipt is missing or incompatible with D3.2-v7';
  END IF;
END
$scoring_activation_receipt$;

DO $shared_publisher$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('ManagerFaculty', ARRAY['manager_user_id','faculty_id','assigned_by_user_id','source_ref'],
      ARRAY['assigned_at','assigned_by_user_id','source_ref','revoked_at','revoked_by_user_id','revision']),
    ('StudentSemesterFaculty', ARRAY['student_user_id','semester_id','faculty_id','source_ref','certified_by_user_id'],
      ARRAY['faculty_id','source_ref','certified_by_user_id','certified_at','revision']),
    ('SemesterTrainingPolicy', ARRAY['semester_id','policy_key','interpretation_revision','approved_by_user_id',
      'approval_ref','publication_ref','approved_at','published_at','initialized_current'], ARRAY[]::text[])
  ) AS contract(relation_name, insert_columns, update_columns) LOOP
    IF NOT has_table_privilege('app_runtime',format('public.%I',item.relation_name),'SELECT')
      OR has_table_privilege('app_runtime',format('public.%I',item.relation_name),'DELETE,TRUNCATE,TRIGGER')
      OR EXISTS (SELECT FROM pg_attribute a
        WHERE a.attrelid=format('public.%I',item.relation_name)::regclass AND a.attnum>0 AND NOT a.attisdropped
          AND (has_column_privilege('app_runtime',a.attrelid,a.attnum,'INSERT') IS DISTINCT FROM
            (a.attname::text=ANY(item.insert_columns))
          OR has_column_privilege('app_runtime',a.attrelid,a.attnum,'UPDATE') IS DISTINCT FROM
            (a.attname::text=ANY(item.update_columns))))
      OR EXISTS (SELECT FROM unnest(item.insert_columns || item.update_columns) AS required(column_name)
        WHERE NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=format('public.%I',item.relation_name)::regclass
          AND a.attnum>0 AND NOT a.attisdropped AND a.attname::text=required.column_name)) THEN
      RAISE EXCEPTION 'Unexpected shared Publisher privilege on %',item.relation_name;
    END IF;
    IF item.relation_name <> 'SemesterTrainingPolicy' AND NOT EXISTS (
      SELECT FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
      WHERE c.oid=format('public.%I',item.relation_name)::regclass AND c.relrowsecurity
        AND p.polname='phase_c_publish' AND p.polcmd='*' AND p.polpermissive
        AND p.polroles @> ARRAY['app_runtime'::regrole::oid,'phase_c_publisher'::regrole::oid]
        AND cardinality(p.polroles)=2
        AND pg_get_expr(p.polqual,p.polrelid)='true'
        AND pg_get_expr(p.polwithcheck,p.polrelid)='true') THEN
      RAISE EXCEPTION 'Missing shared Publisher RLS policy on %',item.relation_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime' AND (rolsuper OR rolbypassrls))
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."Semester"'::regclass
      AND tgname='phase_c_publisher_term_lock_only' AND tgtype=18 AND tgenabled IN ('O','A')
      AND tgfoid='public.phase_c_deny_semester_update()'::regprocedure) THEN
    RAISE EXCEPTION 'Missing restricted shared Publisher runtime boundary';
  END IF;
END
$shared_publisher$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
  SELECT 'd3.2-v12',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
  WHERE version = 'd3.2-v11' ON CONFLICT (version) DO NOTHING;
\endif
DO $shared_publisher_receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
    JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v11'
    WHERE current_plan.version = 'd3.2-v12' AND current_plan.completed_at >= prior.completed_at
      AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions) =
        (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'The shared Publisher plan receipt is missing or incompatible with D3.2-v8';
  END IF;
END
$shared_publisher_receipt$;

DO $shared_requests$
BEGIN
 IF to_regprocedure('public.phase_d_read_subjects()') IS NULL
 OR has_column_privilege('app_runtime','public."ManagedRequestEvidencePayload"','payload','SELECT')
 OR has_any_column_privilege('app_runtime','public."ManagedRequestDecision"','UPDATE')
 OR NOT has_table_privilege('app_runtime','public."ManagedRequestDecision"','SELECT')
 OR NOT has_table_privilege('app_runtime','public."ManagedRequestDecision"','INSERT')
 OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."Manager"'::regclass
    AND tgname='shared_requests_manager_key_lock_only' AND tgenabled IN ('O','A'))
 OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='public."TrainingPolicyEvidence"'::regclass
    AND polname='shared_requests_scoped_evidence_lock' AND polcmd='w' AND pg_get_expr(polwithcheck,polrelid)='false')
 OR EXISTS (SELECT FROM pg_policy WHERE polrelid IN ('public."TrainingPolicyEvidence"'::regclass,'public."TrainingAssessmentContext"'::regclass)
    AND polname='app_runtime_read' AND pg_get_expr(polqual,polrelid)='true') THEN
  RAISE EXCEPTION 'Shared Requests runtime postconditions failed';
 END IF;
END $shared_requests$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v13',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v12' ON CONFLICT (version) DO NOTHING;
\endif
DO $shared_requests_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v12'
  WHERE current_plan.version='d3.2-v13' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'Shared Requests release receipt is missing or incompatible';
 END IF;
END $shared_requests_receipt$;

DO $required_topic_ab_sessions$
BEGIN
 IF NOT EXISTS (SELECT FROM release_ledger WHERE name='043_required_topic_ab_sessions')
   OR NOT EXISTS (SELECT FROM release_ledger WHERE name='044_set_policy_topic_ab_mandatory') THEN
  RAISE EXCEPTION 'Required Topic A/B sessions migrations are missing';
 END IF;
END $required_topic_ab_sessions$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v14',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v13' ON CONFLICT (version) DO NOTHING;
\endif
DO $required_topic_ab_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v13'
  WHERE current_plan.version='d3.2-v14' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'Required Topic A/B release receipt is missing or incompatible';
 END IF;
END $required_topic_ab_receipt$;

-- D3.2-v15 (047-051): admin reference data (specs/020-admin-reference-data). Additive tables with app_runtime access
-- under RLS, the reference.manage permission for administrators and the calendar and organization rules.
DO $reference_data$
DECLARE relation TEXT;
BEGIN
 FOREACH relation IN ARRAY ARRAY['Program','AcademicYear','TermCalendar','Term','ProgramCalendar','ActivityEligibleProgram',
   'Campus','Building','Room'] LOOP
  IF to_regclass(format('public.%I', relation)) IS NULL
   OR NOT EXISTS (SELECT FROM pg_class WHERE oid = to_regclass(format('public.%I', relation)) AND relrowsecurity)
   OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = to_regclass(format('public.%I', relation))
     AND polname = 'app_runtime_full_access' AND polroles = ARRAY['app_runtime'::regrole::oid])
   OR NOT has_table_privilege('app_runtime', format('public.%I', relation), 'SELECT,INSERT,UPDATE,DELETE') THEN
   RAISE EXCEPTION 'Reference data runtime access is missing on %', relation;
  END IF;
 END LOOP;
 IF to_regclass('public."ReferenceMigrationReport"') IS NULL
  OR has_table_privilege('app_runtime', 'public."ReferenceMigrationReport"', 'SELECT')
  OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public."Student"'::regclass AND attname = 'program_id' AND NOT attisdropped)
  OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public."ActivitySchedule"'::regclass AND attname = 'room_id' AND NOT attisdropped)
  OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public."Organization"'::regclass AND attname = 'faculty_id' AND NOT attisdropped)
  OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."Term"'::regclass AND tgname = 'term_rules' AND tgdeferrable AND tginitdeferred)
  OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."Organization"'::regclass AND tgname = 'organization_tree_rules')
  OR NOT EXISTS (SELECT FROM public."RoleAllowedPermission" a JOIN public."Role" r USING (role_id)
    WHERE r.code = 'administrator' AND a.permission_code = 'reference.manage')
  OR EXISTS (SELECT FROM public."RoleAllowedPermission" a JOIN public."Role" r USING (role_id)
    WHERE r.code <> 'administrator' AND a.permission_code = 'reference.manage')
  OR (SELECT count(*) FROM public."Campus" WHERE code IN ('NVC','LT')) <> 2
  OR (SELECT count(*) FROM public."TermCalendar") < 8 THEN
  RAISE EXCEPTION 'Reference data postconditions failed';
 END IF;
END $reference_data$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v15',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v14' ON CONFLICT (version) DO NOTHING;
\endif
DO $reference_data_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v14'
  WHERE current_plan.version='d3.2-v15' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'Reference data release receipt is missing or incompatible';
 END IF;
END $reference_data_receipt$;

-- D3.2-v16 (052): AI flag review (specs/005 FR-032, FR-033). The backend reads the review queue, records a review
-- and deletes expired flags; ai_gateway keeps INSERT only on AiFlag.
DO $ai_flag_history$
BEGIN
 IF to_regclass('public."AiFlag"') IS NOT NULL AND (
    NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."AiFlag"'::regclass AND attname='redacted_history' AND NOT attisdropped)
 OR NOT has_table_privilege('app_runtime','public."AiFlag"','SELECT')
 OR NOT has_table_privilege('app_runtime','public."AiFlag"','DELETE')
 OR NOT has_column_privilege('app_runtime','public."AiFlag"','status','UPDATE')
 OR has_column_privilege('app_runtime','public."AiFlag"','redacted_prompt','UPDATE')
 OR NOT has_table_privilege('app_runtime','public."AiRequestLog"','SELECT')
 OR NOT has_table_privilege('app_runtime','public."AiToolCall"','SELECT')
 OR has_table_privilege('ai_gateway','public."AiFlag"','SELECT')) THEN
  RAISE EXCEPTION 'AI flag review postconditions failed';
 END IF;
END $ai_flag_history$;

-- D3.2-v16 (053): AI administration (specs/005 FR-025 to FR-027). The backend changes ai.* settings and per-user
-- limits, reads the usage bars and can lift a pause.
DO $ai_admin_monitoring$
BEGIN
 IF to_regclass('public."AiUserQuota"') IS NOT NULL AND (
    NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."AiUserQuota"'::regclass AND attname='pause_cleared_at' AND NOT attisdropped)
 OR NOT has_table_privilege('app_runtime','public."AiUserQuota"','SELECT')
 OR NOT has_table_privilege('app_runtime','public."AiUserQuota"','INSERT')
 OR NOT has_table_privilege('app_runtime','public."AiUserQuota"','UPDATE')
 OR has_table_privilege('app_runtime','public."AiUserQuota"','DELETE')
 OR NOT has_table_privilege('app_runtime','public."AiUsageWindow"','SELECT')
 OR has_table_privilege('app_runtime','public."AiUsageWindow"','UPDATE')
 OR NOT has_table_privilege('app_runtime','public."SystemSetting"','INSERT')
 OR NOT has_table_privilege('app_runtime','public."SystemSetting"','UPDATE')
 OR has_column_privilege('ai_gateway','public."AiUserQuota"','pause_cleared_at','UPDATE')) THEN
  RAISE EXCEPTION 'AI administration postconditions failed';
 END IF;
END $ai_admin_monitoring$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v16',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v15' ON CONFLICT (version) DO NOTHING;
\endif
DO $ai_flag_history_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v15'
  WHERE current_plan.version='d3.2-v16' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'AI flag review release receipt is missing or incompatible';
 END IF;
END $ai_flag_history_receipt$;

-- D3.2-v17 (054): read-only lookups of the student assistant (specs/005 FR-010, FR-013): the student's own participation
-- results and request statuses, as narrow views for ai_gateway without free text.
DO $ai_student_lookups$
BEGIN
 IF to_regrole('ai_gateway') IS NOT NULL AND (
    (to_regclass('public."Participation"') IS NOT NULL AND (to_regclass('public.ai_my_participation_v') IS NULL
      OR NOT has_table_privilege('ai_gateway','public.ai_my_participation_v','SELECT')))
 OR (to_regclass('public."ManagedRequest"') IS NOT NULL AND (to_regclass('public.ai_my_request_v') IS NULL
      OR NOT has_table_privilege('ai_gateway','public.ai_my_request_v','SELECT')
      OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.ai_my_request_v'::regclass AND attname IN ('claim','external_subject') AND NOT attisdropped)))
 OR has_table_privilege('ai_gateway','public."ManagedRequest"','SELECT')
 OR has_table_privilege('ai_gateway','public."Participation"','SELECT')) THEN
  RAISE EXCEPTION 'AI student lookup postconditions failed';
 END IF;
END $ai_student_lookups$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v17',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v16' ON CONFLICT (version) DO NOTHING;
\endif
DO $ai_student_lookups_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v16'
  WHERE current_plan.version='d3.2-v17' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'AI student lookup release receipt is missing or incompatible';
 END IF;
END $ai_student_lookups_receipt$;

-- D3.2-v18 (055): student usage bars default to 200,000 units per 5 hours and 1,000,000 per week (specs/005 FR-018).
-- Values an administrator changed are kept, so the only failure is a row still holding the old default.
DO $ai_student_limits$
BEGIN
 IF to_regclass('public."SystemSetting"') IS NOT NULL AND EXISTS (SELECT FROM public."SystemSetting"
    WHERE (setting_key, setting_value) IN (('ai.limit.5h.student','40000'),('ai.limit.week.student','200000'))) THEN
  RAISE EXCEPTION 'AI student limit postconditions failed';
 END IF;
END $ai_student_limits$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v18',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v17' ON CONFLICT (version) DO NOTHING;
\endif
DO $ai_student_limits_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v17'
  WHERE current_plan.version='d3.2-v18' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'AI student limit release receipt is missing or incompatible';
 END IF;
END $ai_student_limits_receipt$;

-- D3.2-v19 (056): accent-insensitive Activity Discovery search (#186). discovery_fold folds Vietnamese diacritics
-- so the catalog matches "ngay hoi" to "Ngày hội"; the runtime role executes it.
DO $discovery_fold$
BEGIN
 IF to_regprocedure('public.discovery_fold(text)') IS NULL
 OR public.discovery_fold('Ngày hội đổi mới') IS DISTINCT FROM 'ngay hoi doi moi'
 OR NOT has_function_privilege('app_runtime','public.discovery_fold(text)','EXECUTE') THEN
  RAISE EXCEPTION 'Activity Discovery search postconditions failed';
 END IF;
END $discovery_fold$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v19',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v18' ON CONFLICT (version) DO NOTHING;
\endif
DO $discovery_fold_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v18'
  WHERE current_plan.version='d3.2-v19' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'Activity Discovery search release receipt is missing or incompatible';
 END IF;
END $discovery_fold_receipt$;

DO $trusted_training_policy$
DECLARE routine regprocedure := to_regprocedure('public.read_training_policy_binding_seal_v1(integer)');
BEGIN
  IF NOT EXISTS (SELECT FROM release_ledger WHERE name = '047_trusted_training_policy_publication')
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid = to_regclass('public.training_policy_admitted_publication_ref')
      AND indisvalid AND indisunique)
    OR (SELECT count(*) FROM pg_trigger WHERE tgname = 'a_training_policy_admission' AND tgenabled = 'A'
      AND tgrelid IN ('public."TrainingPolicy"'::regclass,'public."TrainingPolicySection"'::regclass,
        'public."TrainingPolicyRule"'::regclass,'public."SemesterTrainingPolicy"'::regclass)) <> 4
    OR (SELECT count(*) FROM pg_trigger WHERE tgname = 'training_policy_no_truncate' AND tgenabled = 'A'
      AND tgrelid IN ('public."TrainingPolicy"'::regclass,'public."TrainingPolicySection"'::regclass,
        'public."TrainingPolicyRule"'::regclass,'public."SemesterTrainingPolicy"'::regclass,'public."AuditLog"'::regclass)) <> 5
    OR EXISTS (SELECT FROM pg_roles WHERE rolname = 'training_policy_publisher'
      AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE 'training_policy_publisher'::regrole::oid IN (roleid,member))
    OR to_regprocedure('public.publish_training_policy_v1(text,text,text)') IS NOT NULL
    OR to_regprocedure('public.bind_training_policy_v1(integer,text,text,text)') IS NOT NULL
    OR to_regprocedure('public.training_policy_command_v1(text,text)') IS NOT NULL
    OR EXISTS (
      SELECT FROM unnest(ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule','SemesterTrainingPolicy','AuditLog']) AS relations(name)
      WHERE has_any_column_privilege('training_policy_publisher',format('public.%I',name),'INSERT,UPDATE')
        OR has_table_privilege('training_policy_publisher',format('public.%I',name),'DELETE,TRUNCATE')
    ) THEN
    RAISE EXCEPTION 'Trusted training policy storage or guards are missing';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = routine AND p.prosecdef
    AND p.proowner = 'training_policy_publisher'::regrole
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.privilege_type = 'EXECUTE' AND a.grantee NOT IN (p.proowner,'app_runtime'::regrole)))
    OR NOT has_function_privilege('app_runtime',routine,'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected training policy seal reader authority';
  END IF;
END
$trusted_training_policy$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v20',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v19' ON CONFLICT (version) DO NOTHING;
\endif
DO $trusted_training_policy_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v19'
  WHERE current_plan.version = 'd3.2-v20' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
  RAISE EXCEPTION 'Trusted training policy release receipt is missing or incompatible';
 END IF;
END $trusted_training_policy_receipt$;

DO $declarative_evidence$
BEGIN
  IF NOT EXISTS (SELECT FROM release_ledger WHERE name = '048_rule_bound_training_evidence') OR
    (SELECT count(*) FROM pg_trigger WHERE tgname IN ('declarative_training_event_proof','declarative_training_amount_lineage',
        'declarative_native_award_lineage','declarative_recognition_lineage','declarative_decision_lineage')
      AND tgdeferrable AND tginitdeferred AND tgenabled IN ('O','A')) <> 5 THEN
    RAISE EXCEPTION 'Declarative evidence integrity guards are missing';
  END IF;
END $declarative_evidence$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v21',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v20' ON CONFLICT (version) DO NOTHING;
\endif
DO $declarative_evidence_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v20'
  WHERE current_plan.version = 'd3.2-v21' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
    RAISE EXCEPTION 'Declarative evidence release receipt is missing or incompatible';
  END IF;
END $declarative_evidence_receipt$;

DO $declarative_f7$
BEGIN
 IF NOT EXISTS (SELECT FROM release_ledger WHERE name='049_f7_declarative_scoring_effects') OR
   NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingScoreRuleLink"'::regclass
     AND tgname='declarative_native_award_lineage' AND tgdeferrable AND tginitdeferred AND tgenabled IN ('O','A')
     AND tgfoid=to_regprocedure('public.check_declarative_native_award()')) OR
   NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='public."TrainingEvidenceState"'::regclass
     AND polname='declarative_activity_occurrence_write' AND polpermissive AND polcmd='*'
     AND polroles=ARRAY['app_runtime'::regrole::oid]) THEN
   RAISE EXCEPTION 'Declarative F7 materialization guards are missing';
 END IF;
END $declarative_f7$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v22',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v21' ON CONFLICT (version) DO NOTHING;
\endif
DO $declarative_f7_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v21'
  WHERE current_plan.version='d3.2-v22' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Declarative F7 release receipt is missing or incompatible';
 END IF;
END $declarative_f7_receipt$;

DO $declarative_c4$
DECLARE
 occurrence_review regprocedure := to_regprocedure(
   'public.declarative_faculty_occurrence_review(text,integer,text,text,text,text,uuid,text,boolean)');
BEGIN
 IF NOT EXISTS (SELECT FROM release_ledger WHERE name='050_c4_request_scoring_effects') OR
   NOT EXISTS (SELECT FROM pg_index
     WHERE indexrelid=to_regclass('public.activity_course_feedback_semester')
       AND indrelid='public."ActivityTrainingPolicy"'::regclass AND indisunique AND indisvalid
       AND indnatts=1 AND pg_get_indexdef(indexrelid,1,true)='semester_id'
       AND pg_get_expr(indpred,indrelid) =
         '((mode = ''required_numeric_base''::text) AND (base_rule_key = ''2.2.course-feedback''::text) AND '
         || '(interpretation_revision = ''training-policy-declarative-1''::text))') OR
   (SELECT count(*) FROM pg_trigger WHERE (tgname,tgrelid) IN (
     ('declarative_recognition_lineage','public."RecognitionEntitlement"'::regclass),
     ('declarative_decision_lineage','public."ManagedRequestDecision"'::regclass))
     AND tgfoid=to_regprocedure('public.check_declarative_request_effect()')
     AND tgtype=5 AND tgconstraint<>0 AND NOT tgisinternal AND tgdeferrable AND tginitdeferred AND tgenabled IN ('O','A'))<>2 THEN
   RAISE EXCEPTION 'Declarative Request materialization guards are missing';
 END IF;
 IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=occurrence_review AND NOT p.prosecdef AND p.provolatile='s'
     AND has_function_privilege('app_runtime',p.oid,'EXECUTE')
     AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
       WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) OR
   (SELECT count(*) FROM pg_policy p WHERE (p.polname,p.polrelid,p.polcmd::text) IN (
     ('declarative_faculty_occurrence_insert','public."TrainingEvidenceState"'::regclass,'a'),
     ('declarative_faculty_occurrence_update','public."TrainingEvidenceState"'::regclass,'w'),
     ('declarative_faculty_occurrence_event','public."TrainingEvidenceEvent"'::regclass,'a'))
     AND p.polpermissive AND p.polroles=ARRAY['app_runtime'::regrole::oid] AND p.polwithcheck IS NOT NULL
     AND (p.polqual IS NOT NULL)=(p.polcmd='w')
     AND EXISTS (SELECT FROM pg_depend d WHERE d.classid='pg_policy'::regclass AND d.objid=p.oid
       AND d.refclassid='pg_proc'::regclass AND d.refobjid=occurrence_review))<>3 THEN
   RAISE EXCEPTION 'Direct reviewed occurrence write authorization is missing';
 END IF;
END $declarative_c4$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v23',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v22' ON CONFLICT (version) DO NOTHING;
\endif
DO $declarative_c4_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v22'
  WHERE current_plan.version='d3.2-v23' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Declarative Request release receipt is missing or incompatible';
 END IF;
END $declarative_c4_receipt$;

DO $training_lifecycle$
BEGIN
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('public."TermSemesterMapping"'::regclass,
    'public."TrainingScoreStudentTerm"'::regclass,'public."TrainingScoreResult"'::regclass) AND relrowsecurity) <> 3
    OR has_table_privilege('app_runtime','public."TrainingScoreResult"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    OR NOT has_function_privilege('app_runtime','public.d2b_publish_preliminary(text,integer,text,jsonb,jsonb,jsonb)','EXECUTE')
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingScoreResult"'::regclass
      AND tgname='d2b_result_immutable' AND tgenabled IN ('O','A')) THEN
    RAISE EXCEPTION 'Training lifecycle privilege or immutability postcondition failed';
  END IF;
END
$training_lifecycle$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v24',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v23' ON CONFLICT (version) DO NOTHING;
\endif
DO $training_lifecycle_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v23'
  WHERE current_plan.version='d3.2-v24' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Training lifecycle release receipt is missing or incompatible';
 END IF;
END $training_lifecycle_receipt$;

DO $complete_training_lifecycle$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public."TrainingScoreActivityClosure"'::regclass)
    OR has_table_privilege('app_runtime','public."TrainingScoreActivityClosure"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_table_privilege('app_runtime','public."TrainingScoreStudentTerm"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    OR NOT has_function_privilege('app_runtime','public.p1_publish_final(text,integer,text,jsonb,jsonb,jsonb,text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('app_runtime','public.p1_close_activity(text,text,jsonb,text[])','EXECUTE')
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."TrainingScoreActivityClosure"'::regclass
      AND tgname='p1_closure_immutable' AND tgenabled IN ('O','A')) THEN
    RAISE EXCEPTION 'Scoring closure and finalization privilege or immutability postcondition failed';
  END IF;
END
$complete_training_lifecycle$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v25',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v24' ON CONFLICT (version) DO NOTHING;
\endif
DO $complete_training_lifecycle_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v24'
  WHERE current_plan.version='d3.2-v25' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Scoring closure release receipt is missing or incompatible';
 END IF;
END $complete_training_lifecycle_receipt$;

DO $verification_notice_runtime$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public."VerificationNotice"'::regclass)
    OR NOT has_column_privilege('app_runtime','public."VerificationNotice"','notification_id','SELECT')
    OR NOT has_column_privilege('app_runtime','public."VerificationNotice"','recipient_user_id','INSERT')
    OR has_table_privilege('app_runtime','public."VerificationNotice"','UPDATE,DELETE,TRUNCATE')
    OR (SELECT count(*) FROM pg_policy WHERE polrelid='public."VerificationNotice"'::regclass
      AND (polname,polcmd::text) IN (('verification_notice_runtime_read','r'),('verification_notice_runtime_queue','a'))
      AND polroles=ARRAY['app_runtime'::regrole::oid]) <> 2 THEN
    RAISE EXCEPTION 'Verification notice runtime privilege postcondition failed';
  END IF;
END $verification_notice_runtime$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v26',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v25' ON CONFLICT (version) DO NOTHING;
\endif
DO $verification_notice_runtime_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v25'
  WHERE current_plan.version='d3.2-v26' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Verification notice release receipt is missing or incompatible';
 END IF;
END $verification_notice_runtime_receipt$;

DO $evidence_cleanup_writer_barrier$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_proc
      WHERE oid='public.phase_c_clean_expired_evidence(integer)'::regprocedure
        AND prosecdef AND proowner='phase_c_evidence_cleanup'::regrole)
    OR NOT has_function_privilege('phase_c_evidence_cleanup','public.phase_d_scoring_claims()','EXECUTE')
    OR EXISTS (SELECT FROM pg_proc p, aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='public.phase_d_scoring_claims()'::regprocedure AND acl.privilege_type='EXECUTE'
        AND (acl.grantee=0 OR (acl.grantee='phase_c_evidence_cleanup'::regrole AND acl.is_grantable)))
    OR has_schema_privilege('phase_c_evidence_cleanup','phase_d_scope','USAGE')
    OR has_table_privilege('phase_c_evidence_cleanup','phase_d_scope.signing_key','SELECT')
    OR EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_evidence_cleanup'
      AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE 'phase_c_evidence_cleanup'::regrole::oid IN (roleid,member))
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public."RequestEvidenceStage"'::regclass)
    OR NOT EXISTS (SELECT FROM pg_trigger
      WHERE tgrelid='public."RequestEvidenceStage"'::regclass AND tgname='d2b_writer_barrier'
        AND tgfoid='public.d2b_writer_barrier()'::regprocedure AND tgenabled IN ('O','A')) THEN
    RAISE EXCEPTION 'Evidence cleanup writer barrier privilege postcondition failed';
  END IF;
END $evidence_cleanup_writer_barrier$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v27',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v26' ON CONFLICT (version) DO NOTHING;
\endif
DO $evidence_cleanup_writer_barrier_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v26'
  WHERE current_plan.version='d3.2-v27' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Evidence cleanup writer barrier release receipt is missing or incompatible';
 END IF;
END $evidence_cleanup_writer_barrier_receipt$;

DO $student_semester_references$
BEGIN
 IF NOT has_function_privilege('app_runtime','public.student_semester_references(text)','EXECUTE')
    OR EXISTS (SELECT FROM pg_proc p, aclexplode(p.proacl) acl
      WHERE p.oid='public.student_semester_references(text)'::regprocedure AND acl.grantee=0)
    OR has_table_privilege('app_runtime','public."TermSemesterMapping"','SELECT')
    OR has_table_privilege('app_runtime','public."TrainingScoreStudentTerm"','SELECT') THEN
   RAISE EXCEPTION 'Student semester reference privileges are incompatible';
 END IF;
END $student_semester_references$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v28',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v27' ON CONFLICT (version) DO NOTHING;
\endif
DO $student_semester_references_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v27'
  WHERE current_plan.version='d3.2-v28' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Student semester references release receipt is missing or incompatible';
 END IF;
END $student_semester_references_receipt$;

DO $official_guard$
BEGIN
 IF NOT EXISTS (SELECT FROM release_ledger WHERE name='058_official_base_lineage') OR
    EXISTS (SELECT FROM unnest(ARRAY[
      'public.check_declarative_native_award()'::regprocedure,
      'public.check_declarative_request_effect()'::regprocedure,
      'public.p1_assert_legacy_score_mutable(bigint)'::regprocedure
    ]) guard WHERE strpos(pg_get_functiondef(guard),'officialBase')=0) THEN
   RAISE EXCEPTION 'Official Base guards are incomplete';
 END IF;
END $official_guard$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v29',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v28' ON CONFLICT (version) DO NOTHING;
\endif
DO $official_base_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v28'
  WHERE current_plan.version='d3.2-v29' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Official Base lineage release receipt is missing or incompatible';
 END IF;
END $official_base_receipt$;

\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v30',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v29' ON CONFLICT (version) DO NOTHING;
\endif
DO $activity_lifecycle_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v29'
  WHERE current_plan.version='d3.2-v30' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Activity lifecycle release receipt is missing or incompatible';
 END IF;
END $activity_lifecycle_receipt$;

SELECT pg_temp.check_room_floor();
DO $floor_record$
BEGIN
 IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name='057_room_floor' AND applied_at <= statement_timestamp()) THEN
   RAISE EXCEPTION 'Missing or invalid room floor ledger entry';
 END IF;
END $floor_record$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v31',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v30' ON CONFLICT (version) DO NOTHING;
\endif
DO $room_floor_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v30'
  WHERE current_plan.version='d3.2-v31' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'Room floor release receipt is missing or incompatible';
 END IF;
END $room_floor_receipt$;

DO $successor_record$
BEGIN
 IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name='060_school_wide_official_base' AND applied_at <= statement_timestamp()) THEN
   RAISE EXCEPTION 'Missing or invalid school-wide Base ledger entry';
 END IF;
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.check_declarative_native_award()'::regprocedure
       AND strpos(prosrc,'handbook-b1-school-wide')>0)
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.check_declarative_request_effect()'::regprocedure
       AND strpos(prosrc,'handbook-b1-school-wide')>0) THEN
   RAISE EXCEPTION 'School-wide Base lineage protection is missing';
 END IF;
END $successor_record$;
\if :complete_release
INSERT INTO public.numbered_migration_plans(version,origin,ai_enabled,completed_at,dispositions)
 SELECT 'd3.2-v32',origin,ai_enabled,statement_timestamp(),dispositions FROM public.numbered_migration_plans
 WHERE version='d3.2-v31' ON CONFLICT (version) DO NOTHING;
\endif
DO $successor_receipt$
BEGIN
 IF NOT EXISTS (SELECT FROM public.numbered_migration_plans current_plan
  JOIN public.numbered_migration_plans prior ON prior.version='d3.2-v31'
  WHERE current_plan.version='d3.2-v32' AND current_plan.completed_at>=prior.completed_at
  AND (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)=(prior.origin,prior.ai_enabled,prior.dispositions)) THEN
   RAISE EXCEPTION 'School-wide Base release receipt is missing or incompatible';
 END IF;
END $successor_receipt$;

SELECT p.version, p.origin, (SELECT count(*) FROM release_ledger) AS applied, p.dispositions
FROM public.numbered_migration_plans p WHERE p.version = 'd3.2-v32';
