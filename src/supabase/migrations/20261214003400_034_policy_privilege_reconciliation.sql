BEGIN;
SET LOCAL search_path = pg_catalog, public;

DO $roles$
DECLARE
  runtime record;
BEGIN
  FOR runtime IN SELECT * FROM pg_roles WHERE rolname IN ('app_runtime','ai_gateway',
    'phase_c_publisher','phase_c_requests','phase_c_score_reader','phase_c_payload_reader',
    'phase_c_evidence_cleanup')
  LOOP
    IF runtime.rolsuper OR runtime.rolbypassrls OR runtime.rolcreatedb OR runtime.rolcreaterole OR runtime.rolreplication
      OR EXISTS (SELECT FROM pg_auth_members WHERE member <> 'postgres'::regrole::oid
        AND (roleid = runtime.oid OR member = runtime.oid))
      OR (runtime.rolcanlogin AND runtime.rolname IN
        ('phase_c_score_reader','phase_c_payload_reader','phase_c_evidence_cleanup'))
      OR (runtime.rolinherit AND runtime.rolname <> 'ai_gateway'
        AND (runtime.rolname <> 'app_runtime' OR runtime.rolcanlogin)) THEN
      RAISE EXCEPTION 'Unexpected policy service role attributes or membership for %', runtime.rolname;
    END IF;
  END LOOP;
  -- 009 creates a non-login placeholder. The local AI baseline also starts with INHERIT.
  ALTER ROLE app_runtime NOINHERIT;
  IF to_regrole('ai_gateway') IS NOT NULL THEN
    ALTER ROLE ai_gateway NOINHERIT;
    REVOKE ALL ON SEQUENCE public."TrainingPolicyEvidence_evidence_id_seq" FROM ai_gateway;
  END IF;
END
$roles$;

-- Supabase grants EXECUTE to browser roles on newly created functions.
-- Remove those explicit grants before the restricted-helper boundary check.
GRANT phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader
  TO postgres WITH SET TRUE;
REVOKE EXECUTE ON FUNCTION public.manager_faculty_for(text),
  public.faculty_manager_candidates(text), public.certified_faculty_for(text[], integer),
  public.phase_c_clean_expired_evidence(integer), public.phase_c_owned_score_proof(text),
  public.phase_c_request_payload(text,bigint,integer,bigint)
  FROM anon, authenticated, ai_gateway;
REVOKE phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader
  FROM postgres GRANTED BY postgres;

GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT ON public."TrainingPolicy", public."TrainingPolicySection", public."TrainingPolicyRule"
  TO app_runtime, phase_c_publisher, phase_c_requests;
DO $metadata$
DECLARE
  relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY['"TrainingPolicy"','"TrainingPolicySection"','"TrainingPolicyRule"']::regclass[]
  LOOP
    IF (SELECT relrowsecurity FROM pg_class WHERE oid = relation) THEN
      EXECUTE format('CREATE POLICY reconciled_policy_metadata ON %s FOR SELECT
        TO app_runtime, phase_c_publisher, phase_c_requests USING (true)', relation);
    END IF;
  END LOOP;
END
$metadata$;

-- Existing RLS on private tables stays in effect. This path relies on the 031
-- live-review guard and the existing visibility of the review and state rows.
DO $private_evidence$
BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'public."TrainingPolicyEvidence"'::regclass) THEN
    IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."TrainingPolicyEvidence"'::regclass
      AND tgname = 'phase_c_manual_evidence_insert' AND tgtype = 7 AND tgenabled IN ('O','A')
      AND tgfoid = 'public.phase_d_policy_evidence_guard()'::regprocedure) THEN
      RAISE EXCEPTION 'TrainingPolicyEvidence requires the 031 live-review guard';
    END IF;
    CREATE POLICY reconciled_reviewed_evidence_insert ON public."TrainingPolicyEvidence"
      FOR INSERT TO app_runtime WITH CHECK (status = 'verified' AND EXISTS (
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
      ));
    RAISE NOTICE 'Dev evidence RLS remains closed to Request payload reads and writes without a trusted request scope';
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'public."TrainingAssessmentContext"'::regclass) THEN
    RAISE NOTICE 'Dev assessment-context writes remain closed without a trusted actor scope';
  END IF;
END
$private_evidence$;

ALTER TABLE public."ActivityTopicCredit" ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public."ActivityTopicCredit" TO app_runtime;
DO $topic$
BEGIN
  IF EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public."ActivityTopicCredit"'::regclass
    AND polname = 'app_runtime_read') THEN
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public."ActivityTopicCredit"'::regclass
      AND polname = 'app_runtime_read' AND polcmd = 'r' AND polpermissive
      AND polroles = ARRAY['app_runtime'::regrole::oid] AND pg_get_expr(polqual, polrelid) = 'true'
      AND polwithcheck IS NULL) THEN
      RAISE EXCEPTION 'Incompatible ActivityTopicCredit reader policy';
    END IF;
  ELSE
    CREATE POLICY app_runtime_read ON public."ActivityTopicCredit" FOR SELECT TO app_runtime USING (true);
  END IF;
END
$topic$;

-- Give the authority projections only their established column access. The
-- former fresh-only setup used the same owner and scope.
DO $authority$
BEGIN
  IF to_regrole('db02_authority_reader') IS NULL THEN
    CREATE ROLE db02_authority_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'db02_authority_reader'
      AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member <> 'postgres'::regrole::oid
      AND (roleid = 'db02_authority_reader'::regrole
        OR member = 'db02_authority_reader'::regrole)) THEN
    RAISE EXCEPTION 'Unexpected DB-02 authority reader role';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public."ManagerFaculty"'::regclass
    AND polname = 'db02_projection_reader') THEN
    CREATE POLICY db02_projection_reader ON public."ManagerFaculty" FOR SELECT TO db02_authority_reader
      USING (manager_user_id IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public."StudentSemesterFaculty"'::regclass
    AND polname = 'db02_projection_reader') THEN
    CREATE POLICY db02_projection_reader ON public."StudentSemesterFaculty" FOR SELECT TO db02_authority_reader
      USING (student_user_id IS NOT NULL);
  END IF;
END
$authority$;
GRANT USAGE ON SCHEMA public TO db02_authority_reader;
GRANT SELECT (manager_user_id, faculty_id, assigned_at, revoked_at, revision)
  ON public."ManagerFaculty" TO db02_authority_reader;
GRANT SELECT (student_user_id, semester_id, faculty_id, revision)
  ON public."StudentSemesterFaculty" TO db02_authority_reader;
GRANT db02_authority_reader TO postgres WITH SET TRUE;
GRANT CREATE ON SCHEMA public TO db02_authority_reader;
ALTER FUNCTION public.manager_faculty_for(text) OWNER TO db02_authority_reader;
ALTER FUNCTION public.faculty_manager_candidates(text) OWNER TO db02_authority_reader;
ALTER FUNCTION public.certified_faculty_for(text[], integer) OWNER TO db02_authority_reader;
REVOKE db02_authority_reader FROM postgres GRANTED BY postgres;
REVOKE CREATE ON SCHEMA public FROM db02_authority_reader;
GRANT EXECUTE ON FUNCTION public.manager_faculty_for(text), public.faculty_manager_candidates(text),
  public.certified_faculty_for(text[], integer) TO app_runtime, phase_c_requests;

-- Refuse unexpected access to these local objects instead of masking role or
-- default-ACL drift. Owner connections are outside application composition.
DO $boundaries$
DECLARE
  relation record;
  browser_role record;
  helper record;
BEGIN
  FOR relation IN SELECT oid, relname, relowner, relacl FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relname IN ('TrainingPolicy','TrainingPolicySection',
      'TrainingPolicyRule','TrainingPolicyEvidence','TrainingAssessmentContext','ActivityTopicCredit',
      'TrainingPolicySectionText','ai_training_section_v','ai_activity_public_v','ai_my_interest_v',
      'ai_my_participated_category_v','schema_migrations','numbered_migration_plans')
  LOOP
    IF EXISTS (SELECT FROM aclexplode(coalesce(relation.relacl, acldefault('r', relation.relowner))) acl
      WHERE acl.grantee = 0)
      OR EXISTS (SELECT FROM pg_attribute att, LATERAL aclexplode(att.attacl) acl
        WHERE att.attrelid = relation.oid AND acl.grantee = 0) THEN
      RAISE EXCEPTION 'Unexpected PUBLIC access on %', relation.relname;
    END IF;
    FOR browser_role IN SELECT oid, rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      IF has_any_column_privilege(browser_role.oid, relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(browser_role.oid, relation.oid, 'DELETE,TRUNCATE,TRIGGER') THEN
        RAISE EXCEPTION 'Unexpected browser role access on % for %', relation.relname, browser_role.rolname;
      END IF;
    END LOOP;
    IF relation.relname IN ('TrainingPolicy','TrainingPolicySection','TrainingPolicyRule',
      'TrainingPolicyEvidence','TrainingAssessmentContext','ActivityTopicCredit','TrainingPolicySectionText',
      'schema_migrations','numbered_migration_plans') AND to_regrole('ai_gateway') IS NOT NULL
      AND (has_any_column_privilege('ai_gateway', relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege('ai_gateway', relation.oid, 'DELETE,TRUNCATE,TRIGGER')) THEN
      RAISE EXCEPTION 'Unexpected ai_gateway access on %', relation.relname;
    END IF;
  END LOOP;

  FOR helper IN SELECT * FROM (VALUES
    ('public.manager_faculty_for(text)'::regprocedure, 'db02_authority_reader'::regrole),
    ('public.faculty_manager_candidates(text)'::regprocedure, 'db02_authority_reader'::regrole),
    ('public.certified_faculty_for(text[],integer)'::regprocedure, 'db02_authority_reader'::regrole),
    ('public.phase_c_clean_expired_evidence(integer)'::regprocedure, 'phase_c_evidence_cleanup'::regrole),
    ('public.phase_c_owned_score_proof(text)'::regprocedure, 'phase_c_score_reader'::regrole),
    ('public.phase_c_request_payload(text,bigint,integer,bigint)'::regprocedure, 'phase_c_payload_reader'::regrole)
  ) AS functions(routine, owner)
  LOOP
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = helper.routine AND p.proowner = helper.owner AND p.prosecdef
      AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
        LEFT JOIN pg_roles r ON r.oid = acl.grantee
        WHERE acl.grantee = 0 OR r.rolname IN ('anon','authenticated','ai_gateway'))) THEN
      RAISE EXCEPTION 'Unexpected restricted helper ownership or execution privilege for %', helper.routine;
    END IF;
  END LOOP;
END
$boundaries$;

INSERT INTO public.schema_migrations(name) VALUES ('034_policy_privilege_reconciliation');
COMMIT;
