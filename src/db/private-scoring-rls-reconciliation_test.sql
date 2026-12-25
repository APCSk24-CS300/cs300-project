-- Run as a local migration superuser on an isolated v6 database. All work rolls back.
-- No signing key access or fixture inserts. Positive signed flows need separate integration tests.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;
SET LOCAL SESSION AUTHORIZATION phase_c_requests;
DO $requests$
BEGIN
  IF NOT row_security_active('public."TrainingPolicyEvidence"'::regclass)
    OR NOT row_security_active('public."TrainingAssessmentContext"'::regclass)
    OR EXISTS (SELECT FROM public."TrainingPolicyEvidence")
    OR EXISTS (SELECT student_user_id FROM public."TrainingAssessmentContext") THEN
    RAISE EXCEPTION 'Unsigned Requests session can read private scoring rows';
  END IF;
  RAISE NOTICE 'PASS: unsigned Requests private reads are closed';
END
$requests$;
RESET SESSION AUTHORIZATION;
SET LOCAL SESSION AUTHORIZATION app_runtime;
DO $runtime$
DECLARE n bigint;
BEGIN
  IF NOT row_security_active('public."TrainingPolicyEvidence"'::regclass)
    OR NOT row_security_active('public."TrainingAssessmentContext"'::regclass) THEN
    RAISE EXCEPTION 'Runtime private RLS inactive';
  END IF;
  BEGIN
    UPDATE public."TrainingPolicyEvidence" SET evidence_id=DEFAULT WHERE false;
    RAISE EXCEPTION 'Runtime evidence UPDATE was not blocked';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public."TrainingAssessmentContext" SET discipline=discipline;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'Unsigned assessment update succeeded'; END IF;
  PERFORM evidence_id FROM public."TrainingPolicyEvidence" LIMIT 1 FOR SHARE;
  RAISE NOTICE 'PASS: runtime private RLS, evidence UPDATE guard, unsigned assessment denial and lock statement';
END
$runtime$;
RESET SESSION AUTHORIZATION;
SELECT EXISTS (SELECT FROM public.schema_migrations WHERE name = '047_trusted_training_policy_publication') AS policy_storage_installed \gset
\if :policy_storage_installed
DO $policy_grants$
DECLARE
  outsider text;
BEGIN
  FOR outsider IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('ai_gateway','phase_c_requests','phase_c_publisher','anon','authenticated','service_role')
  LOOP
    IF has_function_privilege(outsider,'public.read_training_policy_binding_seal_v1(integer)','EXECUTE')
      OR has_column_privilege(outsider,'public."TrainingPolicy"','publication_receipt','SELECT') THEN
      RAISE EXCEPTION 'Unexpected protected policy data grant for %',outsider;
    END IF;
  END LOOP;
  IF to_regprocedure('public.publish_training_policy_v1(text,text,text)') IS NOT NULL
    OR to_regprocedure('public.bind_training_policy_v1(integer,text,text,text)') IS NOT NULL
    OR to_regprocedure('public.training_policy_command_v1(text,text)') IS NOT NULL
    OR NOT has_function_privilege('app_runtime','public.read_training_policy_binding_seal_v1(integer)','EXECUTE')
    OR NOT has_column_privilege('phase_c_publisher','public."TrainingPolicy"','definition','SELECT')
    OR pg_has_role('app_runtime','training_policy_publisher','MEMBER')
    OR EXISTS (SELECT FROM unnest(ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule']) AS relations(name)
      WHERE has_any_column_privilege('app_runtime',format('public.%I',name),'INSERT,UPDATE'))
    OR EXISTS (SELECT FROM unnest(ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule','SemesterTrainingPolicy','AuditLog']) AS relations(name)
      WHERE has_any_column_privilege('training_policy_publisher',format('public.%I',name),'INSERT,UPDATE')
        OR has_table_privilege('training_policy_publisher',format('public.%I',name),'DELETE,TRUNCATE')) THEN
    RAISE EXCEPTION 'Unexpected training policy write path or read privileges';
  END IF;
  RAISE NOTICE 'PASS: protected seal reads and closed declarative writes';
END
$policy_grants$;
DO $policy_guards$
BEGIN
  BEGIN
    INSERT INTO public."TrainingPolicy"(policy_key,definition)
      VALUES ('untrusted-fixture','{"schemaVersion":"training-policy-schema-1"}');
    RAISE EXCEPTION 'Raw declarative catalogue insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public."AuditLog"(actor_user_id,entity_type,entity_id,action,reason)
      VALUES ('SEED-ADMIN','SemesterTrainingPolicy','20261','training_policy.semester_bind_v1','forged seal');
    RAISE EXCEPTION 'Raw policy seal insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    TRUNCATE public."AuditLog" CASCADE;
    RAISE EXCEPTION 'Raw policy seal truncation succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS: raw declarative insert, policy seal forgery and truncation are closed';
END
$policy_guards$;
\endif
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
