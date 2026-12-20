-- Restore the private scoring RLS contract lost when fresh plans superseded 010.
-- Local numbered releases only; no changes to scoring data, passwords or signing keys.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
  IF (inet_server_addr() IS NOT NULL AND NOT (inet_server_addr() <<= '127.0.0.0/8'::inet
      OR inet_server_addr()='::1'::inet)) OR to_regnamespace('supabase_migrations') IS NOT NULL
    OR EXISTS (SELECT FROM pg_event_trigger WHERE evtname='ensure_rls')
    OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('app_runtime','phase_c_requests')
      AND (r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
        OR EXISTS (SELECT FROM pg_auth_members WHERE r.oid IN (roleid,member))))
    OR EXISTS (SELECT FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner
      WHERE c.oid IN ('public."TrainingPolicyEvidence"'::regclass,'public."TrainingAssessmentContext"'::regclass)
        AND r.rolname IN ('app_runtime','phase_c_requests','phase_c_publisher','ai_gateway'))
    OR (SELECT count(*) FROM public.schema_migrations WHERE name IN ('034_policy_privilege_reconciliation',
      '035_scoped_private_scoring','038_handbook_policy_localization')) <> 3 THEN
    RAISE EXCEPTION 'Unexpected private scoring migration target';
  END IF;
END
$guard$;
LOCK TABLE public."TrainingPolicyEvidence", public."TrainingAssessmentContext" IN ACCESS EXCLUSIVE MODE;

-- Check the exact policy expressions using PostgreSQL's own parser on the same
-- relation. Restore only the four missing policies; the six 035 policies must
-- already exist. Refuse custom or incompatible policies, rather than widening access.
DO $policies$
DECLARE item record;
  rel regclass;
  existing_name text;
  actual record;
  expected record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_read', $policy$FOR SELECT TO phase_c_requests USING (student_user_id = (SELECT public.phase_d_request_scoring_scope()->>'student'))$policy$, false),
    ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_lock', $policy$FOR UPDATE TO phase_c_requests USING (student_user_id = (SELECT public.phase_d_request_scoring_scope()->>'student'))
  WITH CHECK (false)$policy$, false),
    ('TrainingPolicyEvidence','phase_d_scoped_request_evidence_insert', $policy$FOR INSERT TO phase_c_requests WITH CHECK (activity_id IS NULL AND status = 'verified' AND EXISTS (
    SELECT FROM (SELECT public.phase_d_request_scoring_scope() AS claim) scope
    JOIN public."ManagedRequest" h ON h.request_id = (scope.claim->>'request')::bigint AND h.kind = 'non_activity_score_appeal'
    WHERE scope.claim->>'operation' = 'request_approve' AND scope.claim->>'student' = student_user_id
      AND scope.claim->>'semester' = "TrainingPolicyEvidence".semester_id::text AND scope.claim->>'actor' = verified_by_user_id
  ))$policy$, false),
    ('TrainingAssessmentContext','phase_d_scoped_assessment_insert', $policy$FOR INSERT TO app_runtime WITH CHECK (public.phase_d_assessment_write_scope(student_user_id,semester_id,verified_by_user_id))$policy$, false),
    ('TrainingAssessmentContext','phase_d_scoped_assessment_update', $policy$FOR UPDATE TO app_runtime USING (public.phase_d_assessment_write_scope(student_user_id,semester_id,NULL))
  WITH CHECK (public.phase_d_assessment_write_scope(student_user_id,semester_id,verified_by_user_id))$policy$, false),
    ('TrainingAssessmentContext','phase_d_owned_assessment_read', $policy$FOR SELECT TO phase_c_requests USING (EXISTS (
    SELECT FROM (SELECT public.phase_d_request_scoring_scope() AS claim) scope
    WHERE claim->>'operation' = 'owned_score' AND claim->>'student' = student_user_id
  ))$policy$, false),
    ('TrainingPolicyEvidence','app_runtime_read', $policy$FOR SELECT TO app_runtime USING (true)$policy$, true),
    ('TrainingAssessmentContext','app_runtime_read', $policy$FOR SELECT TO app_runtime USING (true)$policy$, true),
    ('TrainingPolicyEvidence','reconciled_reviewed_evidence_insert', $policy$FOR INSERT TO app_runtime WITH CHECK (status = 'verified' AND EXISTS (
        SELECT FROM public."TrainingEvidenceState" AS state
        JOIN public."TrainingEvidenceReview" AS review
          ON review.review_id::text = split_part("TrainingPolicyEvidence".evidence_ref, ':', 2)
        WHERE state.record_id::text = split_part("TrainingPolicyEvidence".occurrence_key, ':', 2)
          AND state.student_user_id = "TrainingPolicyEvidence".student_user_id
          AND state.semester_id = "TrainingPolicyEvidence".semester_id
          AND state.policy_key = "TrainingPolicyEvidence".policy_key
          AND state.activity_id IS NOT DISTINCT FROM "TrainingPolicyEvidence".activity_id
          AND review.actor_user_id = "TrainingPolicyEvidence".verified_by_user_id
          AND (review.semester_id, review.policy_key, review.interpretation_revision) =
              (state.semester_id, state.policy_key, state.interpretation_revision)
      ))$policy$, true),
    ('TrainingPolicyEvidence','reconciled_reviewed_evidence_lock', $policy$FOR UPDATE TO app_runtime USING (status = 'verified' AND EXISTS (
        SELECT FROM public."TrainingEvidenceState" AS state
        JOIN public."TrainingEvidenceReview" AS review
          ON review.review_id::text = split_part("TrainingPolicyEvidence".evidence_ref, ':', 2)
        WHERE state.record_id::text = split_part("TrainingPolicyEvidence".occurrence_key, ':', 2)
          AND state.student_user_id = "TrainingPolicyEvidence".student_user_id
          AND state.semester_id = "TrainingPolicyEvidence".semester_id
          AND state.policy_key = "TrainingPolicyEvidence".policy_key
          AND state.activity_id IS NOT DISTINCT FROM "TrainingPolicyEvidence".activity_id
          AND review.actor_user_id = "TrainingPolicyEvidence".verified_by_user_id
          AND review.receipt IS NULL AND review.expires_at > statement_timestamp()
          AND (review.semester_id, review.policy_key, review.interpretation_revision) =
              (state.semester_id, state.policy_key, state.interpretation_revision)
      )) WITH CHECK (false)$policy$, true)
  ) AS policies(relation_name,policy_name,definition,may_create) LOOP
    rel := format('public.%I',item.relation_name)::regclass;
    existing_name := item.policy_name;
    IF item.policy_name='reconciled_reviewed_evidence_lock'
      AND EXISTS (SELECT FROM pg_policy WHERE polrelid=rel AND polname='fs1_reviewed_evidence_lock') THEN
      IF EXISTS (SELECT FROM pg_policy WHERE polrelid=rel AND polname=item.policy_name) THEN
        RAISE EXCEPTION 'Both local and reconciled evidence lock policies exist';
      END IF;
      existing_name := 'fs1_reviewed_evidence_lock';
    END IF;
    EXECUTE format('CREATE POLICY private_scoring_expected ON %s %s',rel,item.definition);
    SELECT polcmd,polroles,polpermissive,pg_get_expr(polqual,polrelid) AS qual,
      pg_get_expr(polwithcheck,polrelid) AS check_expr INTO STRICT expected
      FROM pg_policy WHERE polrelid=rel AND polname='private_scoring_expected';
    SELECT polcmd,polroles,polpermissive,pg_get_expr(polqual,polrelid) AS qual,
      pg_get_expr(polwithcheck,polrelid) AS check_expr INTO actual
      FROM pg_policy WHERE polrelid=rel AND polname=existing_name;
    IF FOUND THEN
      IF actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Incompatible policy % on %',existing_name,rel;
      END IF;
      EXECUTE format('DROP POLICY private_scoring_expected ON %s',rel);
      IF existing_name<>item.policy_name THEN
        EXECUTE format('ALTER POLICY %I ON %s RENAME TO %I',existing_name,rel,item.policy_name);
      END IF;
    ELSIF item.may_create THEN
      EXECUTE format('ALTER POLICY private_scoring_expected ON %s RENAME TO %I',rel,item.policy_name);
    ELSE
      RAISE EXCEPTION 'Missing pinned 035 policy % on %',item.policy_name,rel;
    END IF;
  END LOOP;
END
$policies$;

-- Restore the 010 reader grant and the 035 grants skipped on a fresh origin.
GRANT SELECT ON public."TrainingPolicyEvidence",public."TrainingAssessmentContext" TO app_runtime;
GRANT SELECT (student_user_id, semester_id, discipline, disability, suspended, expelled, verified_at)
      ON public."TrainingAssessmentContext" TO phase_c_requests;
    GRANT SELECT (user_id, is_active, must_change_password) ON public."User" TO app_runtime;
    GRANT SELECT (user_id, faculty_id) ON public."Student" TO app_runtime;
    GRANT SELECT ON public."Role", public."RoleAllowedPermission", public."Permission", public."UserRole",
      public."UserPermission", public."Semester", public."SemesterTrainingPolicy", public."Faculty" TO app_runtime;
    GRANT SELECT (organization_id,type,is_active) ON public."Organization" TO app_runtime;
    GRANT SELECT (membership_id,organization_id,user_id,starts_at,ends_at) ON public."OrganizationMember" TO app_runtime;

-- The reviewed-evidence policies and 031 guard query these two relations as
-- app_runtime. Historical origins do not run local-foundation-runtime.sql.
-- Restore only the referenced SELECT columns, not reviewed_rows or any additional write privileges.
GRANT SELECT (record_id, student_user_id, semester_id, policy_key, activity_id, interpretation_revision)
  ON public."TrainingEvidenceState" TO app_runtime;
GRANT SELECT (review_id, actor_user_id, semester_id, policy_key, activity_id, interpretation_revision, receipt, expires_at)
  ON public."TrainingEvidenceReview" TO app_runtime;
-- Use the existing local runtime reader contract; a separate policy name keeps
-- subsequent local foundation provisioning compatible. Column grants still apply.
CREATE POLICY reconciled_scoring_evidence_read ON public."TrainingEvidenceState"
  FOR SELECT TO app_runtime USING (true);
CREATE POLICY reconciled_scoring_evidence_read ON public."TrainingEvidenceReview"
  FOR SELECT TO app_runtime USING (true);

DO $locks$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES ('User','user_id'), ('UserRole','role_id'), ('Role','role_id'),
      ('UserPermission','permission_id'), ('Permission','permission_id'),
      ('RoleAllowedPermission','permission_code')) AS keys(relation_name,column_name) LOOP
    IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=format('public.%I',item.relation_name)::regclass
      AND tgname='phase_d_dev_authority_lock_only') THEN
      EXECUTE format('CREATE TRIGGER phase_d_dev_authority_lock_only BEFORE UPDATE OF %I ON public.%I
        FOR EACH STATEMENT EXECUTE FUNCTION public.phase_d_dev_authority_lock_only()',item.column_name,item.relation_name);
    END IF;
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO app_runtime',item.column_name,item.relation_name);
  END LOOP;
END
$locks$;
ALTER TABLE public."TrainingPolicyEvidence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TrainingAssessmentContext" ENABLE ROW LEVEL SECURITY;

DO $private_scoring_rls$
DECLARE item record;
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
      'public."TrainingAssessmentContext"'::regclass)) <> 10 THEN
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
      ('TrainingPolicyEvidence','reconciled_reviewed_evidence_lock','w','app_runtime')
    ) AS expected(relation_name, policy_name, command, role_name) LOOP
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=format('public.%I',item.relation_name)::regclass
        AND polname=item.policy_name AND polcmd::text=item.command AND polpermissive
        AND polroles=ARRAY[item.role_name::regrole::oid]
        AND (item.policy_name NOT IN ('reconciled_reviewed_evidence_lock','phase_d_scoped_request_evidence_lock')
          OR pg_get_expr(polwithcheck,polrelid)='false')) THEN
      RAISE EXCEPTION 'Unexpected private scoring policy % on %',item.policy_name,item.relation_name;
    END IF;
  END LOOP;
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
  FOR item IN SELECT * FROM (VALUES ('User','user_id'), ('UserRole','role_id'), ('Role','role_id'),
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
INSERT INTO public.schema_migrations(name) VALUES ('039_private_scoring_rls_reconciliation');
COMMIT;
