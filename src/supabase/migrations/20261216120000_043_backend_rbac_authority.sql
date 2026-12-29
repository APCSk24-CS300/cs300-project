-- Restore the existing Backend RBAC role-change path on Supabase.
-- Keep migration 008, its ceilings, RLS and specialized runtime guards unchanged.
BEGIN;
DROP TRIGGER IF EXISTS phase_d_dev_authority_lock_only ON public."UserRole";
DROP FUNCTION IF EXISTS public.phase_c_replace_manager_permissions(text,text,integer[],integer,text);
INSERT INTO public.schema_migrations(name) VALUES ('043_backend_rbac_authority')
  ON CONFLICT (name) DO NOTHING;
COMMIT;
