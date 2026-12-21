-- Restore UC-30 activation through the existing Backend RBAC path.
-- Preserve hosted ACLs, RLS and the other Phase D guards.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DROP TRIGGER IF EXISTS phase_d_runtime_lock_only ON public."ScoringPolicyVersion";
INSERT INTO public.schema_migrations(name) VALUES ('044_scoring_policy_activation')
  ON CONFLICT (name) DO NOTHING;
COMMIT;
