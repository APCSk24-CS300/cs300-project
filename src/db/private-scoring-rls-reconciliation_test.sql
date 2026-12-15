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
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
