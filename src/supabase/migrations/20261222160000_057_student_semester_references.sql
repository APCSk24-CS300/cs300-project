BEGIN;

-- Only the backend supplies the authenticated subject. Recheck effective permissions
-- here because the shared reference endpoint also serves participation-only accounts.
CREATE FUNCTION public.student_semester_references(subject text)
RETURNS TABLE(program_id text, faculty_id text, term_id integer, semester_id integer, pinned boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH student AS (
    SELECT s.program_id, s.faculty_id,
      bool_or(p.code = 'participation.read_own') AS can_read_participation,
      bool_or(p.code = 'score.read_own') AS can_read_score
    FROM public."Student" s JOIN public."User" u USING (user_id)
    JOIN public."UserRole" ur USING (user_id) JOIN public."Role" r USING (role_id)
    JOIN public."UserPermission" up USING (user_id)
    JOIN public."Permission" p USING (permission_id)
    JOIN public."RoleAllowedPermission" a ON a.role_id = ur.role_id AND a.permission_code = p.code
    WHERE s.user_id = subject AND u.is_active IS NOT FALSE AND NOT u.must_change_password
      AND r.code = 'student' AND p.code IN ('participation.read_own','score.read_own')
      AND NOT EXISTS (SELECT FROM public."UserRole" other
                      WHERE other.user_id = subject AND other.role_id <> ur.role_id)
    GROUP BY s.program_id, s.faculty_id
  )
  SELECT st.program_id::text, st.faculty_id, refs.term_id, refs.semester_id, refs.pinned
  FROM student st LEFT JOIN LATERAL (
    SELECT x.term_id, x.semester_id, true AS pinned
    FROM public."TrainingScoreStudentTerm" x WHERE x.student_user_id = subject
    UNION ALL
    SELECT m.term_id, m.semester_id, false
    FROM public."ProgramCalendar" pc JOIN public."TermCalendar" c USING (calendar_id)
    JOIN public."Term" t USING (calendar_id)
    JOIN public."TermSemesterMapping" m USING (term_id)
    JOIN public.d2b_mapping_candidates candidate USING (term_id, semester_id)
    WHERE pc.program_id = st.program_id AND c.is_active
      -- Known dates suffice for reference reads; certification remains a lifecycle requirement.
      AND t.end_date IS NOT NULL AND isfinite(t.start_date) AND isfinite(t.end_date)
      AND t.start_date < t.end_date
      -- Ended terms enter through pins or actual owned history, not the current program.
      AND t.end_date >= (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      AND (pc.faculty_id = st.faculty_id OR (pc.faculty_id IS NULL AND NOT EXISTS (
        SELECT FROM public."ProgramCalendar" specific
        WHERE specific.program_id = st.program_id AND specific.faculty_id = st.faculty_id
          AND specific.academic_year_id = pc.academic_year_id)))
      AND (SELECT count(*) FROM public.d2b_mapping_candidates v WHERE v.term_id = m.term_id) = 1
      AND NOT EXISTS (SELECT FROM public."TrainingScoreStudentTerm" x
                      WHERE x.student_user_id = subject AND x.semester_id = m.semester_id
                        AND (x.term_id, x.academic_year, x.term_code, x.end_date)
                          IS DISTINCT FROM (m.term_id, candidate.academic_year, candidate.term_code, t.end_date))
    UNION ALL
    -- Reference IDs only: mirror UC23's own completed-registration filter, including both activity semesters.
    SELECT DISTINCT NULL::integer, history.semester_id, false
    FROM public."Registration" r JOIN public."Activity" a USING (activity_id)
    CROSS JOIN LATERAL (VALUES (a.semester_id), (a.second_semester_id)) history(semester_id)
    WHERE st.can_read_participation AND r.user_id = subject AND a.status = 'completed'
      AND history.semester_id IS NOT NULL
      AND (r.status = 'confirmed' OR EXISTS (
        SELECT FROM (SELECT snapshot FROM public."ParticipationListVersion" WHERE activity_id = r.activity_id
                     ORDER BY version DESC LIMIT 1) latest
        CROSS JOIN LATERAL jsonb_array_elements(latest.snapshot->'evidence'->'registrations') entry
        WHERE entry->>'registrationId' = r.registration_id::text AND entry->>'studentNumber' = subject))
    UNION ALL
    -- Actual owned score/evidence references do not certify a historical calendar or a score outcome.
    SELECT DISTINCT NULL::integer, history.semester_id, false
    FROM (
      SELECT e.semester_id FROM public."TrainingEvidenceState" e WHERE e.student_user_id = subject
      UNION
      SELECT score.semester_id FROM public."TrainingScore" score
      LEFT JOIN public."Participation" p USING (participation_id)
      LEFT JOIN public."Registration" r ON r.registration_id = p.registration_id
      LEFT JOIN public."Recognition" rec USING (recognition_id)
      WHERE (r.user_id = subject OR rec.student_user_id = subject)
        AND (r.user_id IS NULL OR r.user_id = subject)
        AND (rec.student_user_id IS NULL OR rec.student_user_id = subject)
    ) history
    WHERE st.can_read_score AND history.semester_id IS NOT NULL
  ) refs ON true
$$;
REVOKE ALL ON FUNCTION public.student_semester_references(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_semester_references(text) TO app_runtime;

INSERT INTO public.schema_migrations (name) VALUES ('057_student_semester_references');
COMMIT;
