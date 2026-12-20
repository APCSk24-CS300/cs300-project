-- Restore the existing Backend RBAC account-management contract on numbered local releases.
-- Keep authority catalogue identities, private scoring RLS and specialized runtime guards.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
GRANT INSERT (user_id, permission_id, granted_by_user_id), DELETE ON public."UserPermission" TO app_runtime;
GRANT INSERT (role_id, permission_id), DELETE ON public."RolePermission" TO app_runtime;
GRANT UPDATE (permissions_initialized) ON public."User" TO app_runtime;
GRANT UPDATE (role_id, granted_by_user_id, granted_at) ON public."UserRole" TO app_runtime;
GRANT UPDATE (version) ON public."Role" TO app_runtime;

DROP TRIGGER phase_d_dev_authority_lock_only ON public."UserRole";
DROP TRIGGER IF EXISTS local_foundation_lock_only ON public."UserRole";
-- The local bootstrap guard is absent when a fresh release runs before provisioning.
DO $local_role_guard$
BEGIN
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."Role"'::regclass
      AND tgname='local_foundation_lock_only') THEN
    CREATE OR REPLACE TRIGGER local_foundation_lock_only BEFORE UPDATE OF role_id ON public."Role"
      FOR EACH STATEMENT EXECUTE FUNCTION public.local_foundation_deny_update();
  END IF;
END
$local_role_guard$;

-- Retire only our duplicate privileged entry points; no CASCADE.
DROP FUNCTION IF EXISTS public.local_admin_initialize_account(text,text,text,integer[],text);
DROP FUNCTION public.phase_c_replace_manager_permissions(text,text,integer[],integer,text);
INSERT INTO public.schema_migrations(name) VALUES ('043_backend_rbac_authority');
COMMIT;
