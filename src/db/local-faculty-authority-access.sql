-- Apply as the verified local migration owner after 026 and 027.
-- The function owner cannot log in, bypass RLS, or publish authority.
BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'db02_authority_reader') THEN
        CREATE ROLE db02_authority_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'db02_authority_reader'
        AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolinherit))
        OR EXISTS (SELECT FROM pg_auth_members WHERE roleid = 'db02_authority_reader'::regrole
            OR member = 'db02_authority_reader'::regrole) THEN
        RAISE EXCEPTION 'Unexpected DB-02 authority reader role';
    END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO db02_authority_reader;
GRANT SELECT (manager_user_id, faculty_id, assigned_at, revoked_at, revision)
    ON "ManagerFaculty" TO db02_authority_reader;
GRANT SELECT (student_user_id, semester_id, faculty_id, revision)
    ON "StudentSemesterFaculty" TO db02_authority_reader;
DROP POLICY IF EXISTS db02_projection_reader ON "ManagerFaculty";
CREATE POLICY db02_projection_reader ON "ManagerFaculty" FOR SELECT TO db02_authority_reader
    USING (manager_user_id IS NOT NULL);
DROP POLICY IF EXISTS db02_projection_reader ON "StudentSemesterFaculty";
CREATE POLICY db02_projection_reader ON "StudentSemesterFaculty" FOR SELECT TO db02_authority_reader
    USING (student_user_id IS NOT NULL);
ALTER FUNCTION public.manager_faculty_for(text) OWNER TO db02_authority_reader;
ALTER FUNCTION public.faculty_manager_candidates(text) OWNER TO db02_authority_reader;
ALTER FUNCTION public.certified_faculty_for(text[], integer) OWNER TO db02_authority_reader;
GRANT EXECUTE ON FUNCTION public.manager_faculty_for(text), public.faculty_manager_candidates(text),
    public.certified_faculty_for(text[], integer) TO app_runtime;
COMMIT;
