BEGIN;

CREATE OR REPLACE FUNCTION public.phase_c_replace_manager_permissions(
  actor_id text, manager_id text, permission_ids integer[], expected_version integer, change_reason text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  actual_version integer;
  before_codes jsonb;
  after_codes jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('myhcmus.administrators'));
  IF actor_id IS NULL OR manager_id IS NULL OR actor_id = manager_id
     OR nullif(btrim(change_reason), '') IS NULL OR permission_ids IS NULL
     OR (SELECT count(*) FROM public."UserRole" WHERE user_id = actor_id) <> 1
     OR NOT EXISTS (
       SELECT FROM public."User" u JOIN public."UserRole" ur USING (user_id)
       JOIN public."Role" r USING (role_id) JOIN public."UserPermission" up USING (user_id)
       JOIN public."Permission" p USING (permission_id)
       JOIN public."RoleAllowedPermission" a ON a.role_id = r.role_id AND a.permission_code = p.code
       WHERE u.user_id = actor_id AND u.is_active IS NOT FALSE AND NOT u.must_change_password
         AND r.code = 'administrator' AND p.code = 'roles.manage'
     ) THEN
    RAISE EXCEPTION 'Manager permission change is unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT u.version INTO actual_version FROM public."User" u
  JOIN public."UserRole" ur USING (user_id) JOIN public."Role" r USING (role_id)
  WHERE u.user_id = manager_id AND r.code = 'manager'
    AND (SELECT count(*) FROM public."UserRole" WHERE user_id = manager_id) = 1
  FOR UPDATE OF u;
  IF NOT FOUND OR expected_version IS DISTINCT FROM actual_version THEN
    RAISE EXCEPTION 'Manager permission target or version changed' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT FROM unnest(permission_ids) AS requested(id)
    WHERE NOT EXISTS (
      SELECT FROM public."Permission" p JOIN public."RoleAllowedPermission" a ON a.permission_code = p.code
      JOIN public."Role" r USING (role_id) WHERE p.permission_id = requested.id AND r.code = 'manager'
    )
  ) THEN
    RAISE EXCEPTION 'Permission exceeds the Manager ceiling' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(p.code ORDER BY p.code), '[]') INTO before_codes
  FROM public."UserPermission" up JOIN public."Permission" p USING (permission_id) WHERE up.user_id = manager_id;
  DELETE FROM public."UserPermission" WHERE user_id = manager_id AND NOT (permission_id = ANY(permission_ids));
  INSERT INTO public."UserPermission" (user_id, permission_id, granted_by_user_id)
    SELECT manager_id, id, actor_id FROM unnest(permission_ids) AS requested(id)
    ON CONFLICT DO NOTHING;
  UPDATE public."User" SET permissions_initialized = true, version = version + 1 WHERE user_id = manager_id;
  SELECT coalesce(jsonb_agg(p.code ORDER BY p.code), '[]') INTO after_codes
  FROM public."UserPermission" up JOIN public."Permission" p USING (permission_id) WHERE up.user_id = manager_id;
  INSERT INTO public."AuditLog" (actor_user_id, entity_type, entity_id, action, reason, before_values, after_values)
  VALUES (actor_id, 'User', manager_id, 'user.permissions.replace', change_reason,
          jsonb_build_object('permissions', before_codes), jsonb_build_object('permissions', after_codes));
END
$$;

REVOKE ALL ON FUNCTION public.phase_c_replace_manager_permissions(text,text,integer[],integer,text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.phase_c_replace_manager_permissions(text,text,integer[],integer,text) TO app_runtime;
  END IF;
END $$;
INSERT INTO schema_migrations(name) VALUES ('030_phase_c_manager_permission_editor') ON CONFLICT DO NOTHING;
COMMIT;
