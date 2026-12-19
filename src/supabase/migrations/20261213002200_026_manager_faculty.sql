BEGIN;

CREATE TABLE "ManagerFaculty" (
    manager_user_id text NOT NULL REFERENCES "Manager"(user_id),
    faculty_id text NOT NULL REFERENCES "Faculty"(faculty_id),
    assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    assigned_by_user_id text NOT NULL REFERENCES "User"(user_id),
    source_ref text NOT NULL CHECK (btrim(source_ref) <> ''),
    revoked_at timestamptz,
    revoked_by_user_id text REFERENCES "User"(user_id),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    PRIMARY KEY (manager_user_id, faculty_id),
    CHECK (isfinite(assigned_at)),
    CHECK ((revoked_at IS NULL) = (revoked_by_user_id IS NULL)),
    CHECK (revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at >= assigned_at))
);

CREATE INDEX manager_faculty_active_reviewers ON "ManagerFaculty" (faculty_id, manager_user_id)
    WHERE revoked_at IS NULL;
ALTER TABLE "ManagerFaculty" ENABLE ROW LEVEL SECURITY;

-- Serialize publication against authority readers, including absent-row checks.
CREATE FUNCTION public.lock_faculty_authority_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NOT pg_try_advisory_xact_lock(73002, 1) THEN
        RAISE EXCEPTION 'Faculty authority in use; retry the transaction' USING ERRCODE = '40001';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.lock_faculty_authority_write() FROM PUBLIC;

CREATE TRIGGER manager_faculty_authority_write
    BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ManagerFaculty"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();
CREATE TRIGGER office_membership_authority_write
    BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "OrganizationMember"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();
CREATE TRIGGER office_identity_authority_write
    BEFORE UPDATE OR DELETE OR TRUNCATE ON "Organization"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();
CREATE TRIGGER activity_assignment_authority_write
    BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ActivityManage"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();

LOCK TABLE "Permission" IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO "Permission" (permission_id, code, description)
SELECT max(permission_id) + 1, 'appeal.window.manage', 'Manage appeal windows for assigned faculties' FROM "Permission";
INSERT INTO "RoleAllowedPermission" (role_id, permission_code)
SELECT role_id, 'appeal.window.manage' FROM "Role" WHERE code = 'manager';

CREATE FUNCTION public.manager_faculty_for(text)
RETURNS TABLE (faculty_id text, revision integer, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT m.faculty_id, m.revision, m.revoked_at IS NULL AND m.assigned_at <= statement_timestamp()
    FROM public."ManagerFaculty" m WHERE m.manager_user_id = $1
$$;
CREATE FUNCTION public.faculty_manager_candidates(text)
RETURNS TABLE (manager_user_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT m.manager_user_id FROM public."ManagerFaculty" m
    WHERE m.faculty_id = $1 AND m.revoked_at IS NULL AND m.assigned_at <= statement_timestamp()
    ORDER BY m.manager_user_id
$$;
REVOKE ALL ON FUNCTION public.manager_faculty_for(text), public.faculty_manager_candidates(text) FROM PUBLIC;

INSERT INTO schema_migrations (name) VALUES ('026_manager_faculty');
COMMIT;
