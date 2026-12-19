BEGIN;

CREATE TABLE "StudentSemesterFaculty" (
    student_user_id text NOT NULL REFERENCES "Student"(user_id),
    semester_id integer NOT NULL REFERENCES "Semester"(semester_id),
    faculty_id text REFERENCES "Faculty"(faculty_id),
    source_ref text NOT NULL CHECK (btrim(source_ref) <> ''),
    certified_by_user_id text NOT NULL REFERENCES "User"(user_id),
    certified_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(certified_at)),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    PRIMARY KEY (student_user_id, semester_id)
);

COMMENT ON COLUMN "StudentSemesterFaculty".faculty_id IS
    'A NULL faculty in a certified row records explicit absence. A missing row means unsupported history.';
CREATE INDEX student_semester_faculty_roster ON "StudentSemesterFaculty" (semester_id, faculty_id, student_user_id);
ALTER TABLE "StudentSemesterFaculty" ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER semester_faculty_authority_write
    BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "StudentSemesterFaculty"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();
CREATE TRIGGER student_current_faculty_authority_write
    BEFORE INSERT OR UPDATE OF faculty_id OR DELETE OR TRUNCATE ON "Student"
    FOR EACH STATEMENT EXECUTE FUNCTION public.lock_faculty_authority_write();

CREATE FUNCTION public.certified_faculty_for(text[], integer)
RETURNS TABLE (student_user_id text, faculty_id text, revision integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT f.student_user_id, f.faculty_id, f.revision FROM public."StudentSemesterFaculty" f
    WHERE f.student_user_id = ANY($1) AND f.semester_id = $2
    ORDER BY f.student_user_id
$$;
REVOKE ALL ON FUNCTION public.certified_faculty_for(text[], integer) FROM PUBLIC;

INSERT INTO schema_migrations (name) VALUES ('027_student_semester_faculty');
COMMIT;
