-- Hosted companion 045: share the normal Backend runtime for F7/F10 authority publication.
-- Keep the legacy publisher grants for coordinated deployment; role retirement
-- is a separate operation because PostgreSQL login roles are cluster-wide.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $hosted_guard$
BEGIN
 IF current_user <> 'postgres' OR (SELECT count(*) FROM public.schema_migrations WHERE name IN
 ('038_handbook_policy_localization','043_backend_rbac_authority','044_scoring_policy_activation'))<>3
 OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('app_runtime','phase_c_requests','phase_c_publisher','ai_gateway')
  AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit
  OR EXISTS (SELECT FROM pg_auth_members m WHERE (m.roleid=r.oid OR m.member=r.oid) AND m.member<>'postgres'::regrole::oid))) THEN
  RAISE EXCEPTION 'Unexpected hosted predecessor or restricted role';
 END IF;
END $hosted_guard$;
DO $guard$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['ManagerFaculty','StudentSemesterFaculty'] LOOP
    IF NOT EXISTS (SELECT FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
        WHERE c.oid=format('public.%I',item)::regclass AND c.relrowsecurity
          AND p.polname='phase_c_publish' AND p.polcmd='*' AND p.polpermissive
          AND p.polroles=ARRAY['phase_c_publisher'::regrole::oid]
          AND pg_get_expr(p.polqual,p.polrelid)='true'
          AND pg_get_expr(p.polwithcheck,p.polrelid)='true') THEN
      RAISE EXCEPTION 'Unexpected publisher policy on %',item;
    END IF;
  END LOOP;
END
$guard$;
GRANT SELECT ON public."ManagerFaculty", public."StudentSemesterFaculty", public."SemesterTrainingPolicy" TO app_runtime;
GRANT INSERT (manager_user_id, faculty_id, assigned_by_user_id, source_ref),
  UPDATE (assigned_at, assigned_by_user_id, source_ref, revoked_at, revoked_by_user_id, revision)
  ON public."ManagerFaculty" TO app_runtime;
GRANT INSERT (student_user_id, semester_id, faculty_id, source_ref, certified_by_user_id),
  UPDATE (faculty_id, source_ref, certified_by_user_id, certified_at, revision)
  ON public."StudentSemesterFaculty" TO app_runtime;
GRANT INSERT (semester_id, policy_key, interpretation_revision, approved_by_user_id, approval_ref,
  publication_ref, approved_at, published_at, initialized_current) ON public."SemesterTrainingPolicy" TO app_runtime;
ALTER POLICY phase_c_publish ON public."ManagerFaculty" TO phase_c_publisher, app_runtime;
ALTER POLICY phase_c_publish ON public."StudentSemesterFaculty" TO phase_c_publisher, app_runtime;
INSERT INTO public.schema_migrations(name) VALUES ('045_shared_publisher_runtime');
COMMIT;
