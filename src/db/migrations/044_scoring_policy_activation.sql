-- Restore the existing AdminConfigRepository activation path (UC-30).
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
  IF (SELECT array_agg(attname::text ORDER BY attname::text)
      FROM pg_attribute
      WHERE attrelid='public."ScoringPolicyVersion"'::regclass
        AND attnum>0 AND NOT attisdropped)
     IS DISTINCT FROM ARRAY['activated_at','activation_at','criterion_id','max_points','min_points',
       'policy_version_id','semester_cap','semester_id','version','weight']::text[]
     OR EXISTS (SELECT FROM pg_trigger
       WHERE tgrelid='public."ScoringPolicyVersion"'::regclass
         AND tgname='phase_d_runtime_lock_only'
         AND (tgfoid<>'public.phase_c_deny_semester_update()'::regprocedure
              OR tgtype<>18 OR tgenabled NOT IN ('O','A'))) THEN
    RAISE EXCEPTION 'Unexpected scoring table or trigger contract';
  END IF;
END
$guard$;
GRANT UPDATE (activated_at, version)
ON public."ScoringPolicyVersion" TO app_runtime;
-- The old identity-column grant was only needed for row locking.
-- The activation grants now suffice for SELECT FOR UPDATE.
REVOKE UPDATE (policy_version_id) ON public."ScoringPolicyVersion" FROM app_runtime;
DROP TRIGGER IF EXISTS phase_d_runtime_lock_only ON public."ScoringPolicyVersion";
INSERT INTO public.schema_migrations(name) VALUES ('044_scoring_policy_activation');
COMMIT;
