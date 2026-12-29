BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE TABLE public."TermSemesterMapping" (
  term_id integer PRIMARY KEY REFERENCES public."Term"(term_id),
  semester_id integer NOT NULL REFERENCES public."Semester"(semester_id),
  mapped_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (term_id, semester_id)
);
CREATE TABLE public."TrainingScoreStudentTerm" (
  student_user_id text REFERENCES public."Student"(user_id),
  semester_id integer,
  term_id integer NOT NULL,
  faculty_id text NOT NULL REFERENCES public."Faculty"(faculty_id),
  academic_year text NOT NULL,
  term_code text NOT NULL CHECK (term_code IN ('HK1','HK2','HK3')),
  end_date date NOT NULL CHECK (isfinite(end_date)),
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  resolved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (student_user_id, semester_id),
  UNIQUE (student_user_id, semester_id, term_id),
  FOREIGN KEY (term_id, semester_id) REFERENCES public."TermSemesterMapping"(term_id, semester_id)
);
CREATE TABLE public."TrainingScoreResult" (
  student_user_id text,
  semester_id integer,
  term_id integer NOT NULL,
  stage text CHECK (stage IN ('preliminary','final')),
  policy_key text NOT NULL REFERENCES public."TrainingPolicy"(policy_key),
  policy_revision text NOT NULL,
  policy_digest text NOT NULL CHECK (policy_digest ~ '^[0-9a-f]{64}$'),
  published_at timestamptz NOT NULL CHECK (isfinite(published_at)),
  feedback_until timestamptz NOT NULL CHECK (isfinite(feedback_until)),
  summary jsonb NOT NULL,
  contributions jsonb NOT NULL CHECK (jsonb_typeof(contributions) = 'array'),
  provenance jsonb NOT NULL CHECK (jsonb_typeof(provenance) = 'object'),
  PRIMARY KEY (student_user_id, semester_id, stage),
  FOREIGN KEY (student_user_id, semester_id, term_id)
    REFERENCES public."TrainingScoreStudentTerm"(student_user_id, semester_id, term_id),
  CHECK (jsonb_typeof(summary) = 'object'
    AND (summary->>'semesterId' = semester_id::text AND summary->>'policyKey' = policy_key
      AND summary->>'interpretationRevision' = policy_revision
      AND summary->>'status' IN ('available','incomplete','no_records','not_assessed')) IS TRUE),
  CHECK (CASE WHEN stage='preliminary' THEN feedback_until = published_at + interval '360 hours'
    ELSE published_at >= feedback_until AND summary->>'status' IN ('available','not_assessed') END)
);
CREATE TABLE public."TrainingScoreActivityPublication" (
  activity_id text PRIMARY KEY REFERENCES public."Activity"(activity_id),
  version integer NOT NULL DEFAULT 1 CHECK (version=1),
  published_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(published_at)),
  FOREIGN KEY (activity_id,version) REFERENCES public."ParticipationListVersion"(activity_id,version)
);
ALTER TABLE public."TermSemesterMapping" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TrainingScoreStudentTerm" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TrainingScoreResult" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TrainingScoreActivityPublication" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."TermSemesterMapping",public."TrainingScoreStudentTerm",public."TrainingScoreResult",
  public."TrainingScoreActivityPublication"
  FROM PUBLIC, app_runtime, ai_gateway, phase_c_requests;

CREATE VIEW public.d2b_mapping_candidates AS
SELECT t.term_id, s.semester_id, y.code AS academic_year, t.code AS term_code
FROM public."Term" t JOIN public."TermCalendar" c USING (calendar_id)
JOIN public."AcademicYear" y USING (academic_year_id)
JOIN public."Semester" s ON btrim(s.quarter_academic_year) = right(t.code,1) || left(y.code,4)
WHERE t.type='regular' AND t.conduct_evaluated AND t.code IN ('HK1','HK2','HK3');
REVOKE ALL ON public.d2b_mapping_candidates FROM PUBLIC, app_runtime, ai_gateway, phase_c_requests;

-- Owner operation. A used mapping is retained even if edits invalidate the source.
CREATE FUNCTION public.d2b_reconcile_mapping(target integer) RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE matched integer; matches bigint; pinned integer;
BEGIN
  PERFORM pg_advisory_xact_lock(20261222, 20);
  SELECT min(semester_id),count(*) INTO matched,matches FROM public.d2b_mapping_candidates WHERE term_id=target;
  SELECT semester_id INTO pinned FROM public."TermSemesterMapping" WHERE term_id=target;
  IF NOT EXISTS (SELECT FROM public."Term" WHERE term_id=target) THEN RETURN 'missing_term'; END IF;
  IF matches<>1 THEN RETURN CASE WHEN matches=0 THEN 'missing_or_excluded' ELSE 'ambiguous' END; END IF;
  IF pinned=matched THEN RETURN 'mapped'; END IF;
  IF EXISTS (SELECT FROM public."TrainingScoreStudentTerm" WHERE term_id=target) THEN RETURN 'used_mismatch'; END IF;
  INSERT INTO public."TermSemesterMapping" (term_id,semester_id) VALUES (target,matched)
    ON CONFLICT (term_id) DO UPDATE SET semester_id=excluded.semester_id,mapped_at=clock_timestamp();
  RETURN 'mapped';
END
$$;
REVOKE ALL ON FUNCTION public.d2b_reconcile_mapping(integer) FROM PUBLIC;

CREATE VIEW public.d2b_valid_student_term AS
SELECT x.*
FROM public."TrainingScoreStudentTerm" x JOIN public."Term" t USING (term_id)
JOIN public.d2b_mapping_candidates m USING (term_id,semester_id,academic_year,term_code)
WHERE t.end_date_confirmed AND t.end_date=x.end_date
  AND (SELECT count(*) FROM public.d2b_mapping_candidates WHERE term_id=x.term_id)=1;
REVOKE ALL ON public.d2b_valid_student_term FROM PUBLIC, app_runtime, ai_gateway, phase_c_requests;

CREATE FUNCTION public.d2b_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Training score lifecycle history is immutable' USING ERRCODE='23514';
END
$$;
REVOKE ALL ON FUNCTION public.d2b_immutable() FROM PUBLIC;
CREATE TRIGGER d2b_term_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public."TrainingScoreStudentTerm"
  FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_immutable();
CREATE TRIGGER d2b_result_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public."TrainingScoreResult"
  FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_immutable();
CREATE TRIGGER d2b_activity_publication_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public."TrainingScoreActivityPublication"
  FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_immutable();
CREATE FUNCTION public.d2b_record_activity_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public."TrainingScoreActivityPublication"(activity_id) VALUES (NEW.activity_id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_record_activity_publication() FROM PUBLIC;
CREATE TRIGGER d2b_activity_publication AFTER INSERT ON public."ParticipationListVersion"
  FOR EACH ROW WHEN (NEW.version=1) EXECUTE FUNCTION public.d2b_record_activity_publication();

CREATE FUNCTION public.d2b_due(ends date) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT (ends+8)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;
REVOKE ALL ON FUNCTION public.d2b_due(date) FROM PUBLIC;

CREATE FUNCTION public.d2b_claim(operation text, student text DEFAULT NULL, semester integer DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(session_user='app_runtime' AND claim->>'operation'=operation
    AND (claim->>'student') IS NOT DISTINCT FROM student AND (claim->>'semester') IS NOT DISTINCT FROM semester::text,false)
  FROM (SELECT public.phase_d_scoring_claims() AS claim) signed
$$;
REVOKE ALL ON FUNCTION public.d2b_claim(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.d2b_claim(text,text,integer) TO app_runtime;
CREATE POLICY d2b_lifecycle_read ON public."TrainingPolicyEvidence" FOR SELECT TO app_runtime
  USING (student_user_id=(SELECT public.phase_d_scoring_claims()->>'student'
    WHERE public.phase_d_scoring_claims()->>'operation'='lifecycle_subject'));
CREATE POLICY d2b_lifecycle_read ON public."TrainingAssessmentContext" FOR SELECT TO app_runtime
  USING (public.d2b_claim('lifecycle_subject',student_user_id,semester_id));

CREATE OR REPLACE FUNCTION public.phase_d_read_subjects() RETURNS text[]
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS c)
  SELECT CASE
    WHEN c->>'operation' IN ('staff_scoring','staff_report') THEN ARRAY(SELECT jsonb_array_elements_text(c->'students'))
    WHEN c->>'operation' IN ('assessment','student_subject','owned_score','request_read','request_approve','lifecycle_subject') THEN ARRAY[c->>'student']
    ELSE ARRAY[]::text[] END FROM signed
$$;

DO $approved_effect_scope$
DECLARE ddl text;
  prior text := 'IN (''owned_score'',''staff_report'')';
BEGIN
  SELECT pg_get_functiondef('public.phase_d_approved_request_effects(text,integer)'::regprocedure) INTO STRICT ddl;
  IF strpos(ddl,prior)=0 THEN RAISE EXCEPTION 'Unexpected approved effect scope'; END IF;
  EXECUTE replace(ddl,prior,'IN (''owned_score'',''staff_report'',''lifecycle_subject'')');
END
$approved_effect_scope$;

CREATE FUNCTION public.d2b_due_subjects(after_student text, after_semester integer, batch integer)
RETURNS TABLE(student text, semester integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT x.student_user_id,x.semester_id FROM public."TrainingScoreStudentTerm" x
  WHERE public.d2b_claim('lifecycle_scan') AND public.d2b_due(x.end_date)<=statement_timestamp()
    AND (after_student IS NULL OR (x.student_user_id,x.semester_id)>(after_student,after_semester))
    AND NOT EXISTS (SELECT FROM public."TrainingScoreResult" p WHERE
      (p.student_user_id,p.semester_id,p.stage)=(x.student_user_id,x.semester_id,'preliminary'))
  ORDER BY x.student_user_id,x.semester_id LIMIT least(greatest(coalesce(batch,0),0),50)
$$;

-- The table owner sees the exact inventory. The claim grants no Request mutations.
CREATE FUNCTION public.d2b_request_inventory(student text, semester integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
  SELECT CASE WHEN public.d2b_claim('lifecycle_subject',student,semester) THEN jsonb_build_object(
    'requests', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.request_id::text,'version',h.version,
        'revision',h.current_revision,'status',h.status,'effect',d.effect_ref,'outcome',d.outcome)
        ORDER BY h.request_id),'[]'::jsonb)
      FROM public."ManagedRequest" h LEFT JOIN public."ManagedRequestDecision" d USING (request_id)
      WHERE h.owner_id=student AND h.semester_id=semester
    ),
    'assessment', (SELECT verified_at FROM public."TrainingAssessmentContext"
      WHERE student_user_id=student AND semester_id=semester),
    'incompleteApprovals', (SELECT count(*)::integer
      FROM public.phase_d_approved_request_effects(student,semester) e
      WHERE e."semesterId"=semester::text AND NOT e.complete),
    'activities',(
      SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.activity_id,'status',a.status,'mode',b.mode,
        'firstPublishedAt',coalesce(p.published_at,v.confirmed_at),'officialRevision',latest.version) ORDER BY a.activity_id),'[]'::jsonb)
      FROM public."Registration" r JOIN public."Activity" a USING (activity_id)
      LEFT JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id)=(a.activity_id,semester)
      LEFT JOIN public."ParticipationListVersion" v ON (v.activity_id,v.version,v.scoring_semester_id)=(a.activity_id,1,semester)
      LEFT JOIN public."TrainingScoreActivityPublication" p ON p.activity_id=v.activity_id
      LEFT JOIN LATERAL (
        SELECT version FROM public."ParticipationListVersion" l
        WHERE l.activity_id=a.activity_id AND l.scoring_semester_id=semester ORDER BY version DESC LIMIT 1
      ) latest ON true
      WHERE r.user_id=student AND r.status='confirmed' AND a.scoring_semester_id=semester
    )
  ) END
$$;

-- The publication transaction takes the exclusive side before any scoring reads.
-- Writers take the shared side at their DML boundary, after any existing Activity lock.
-- The worker uses try-lock and takes no Activity, Request or occurrence row locks.
CREATE FUNCTION public.d2b_writer_barrier() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF session_user='app_runtime' THEN
    IF public.phase_d_scoring_claims()->>'operation' IN ('lifecycle_scan','lifecycle_subject') THEN
      RAISE EXCEPTION 'Lifecycle scope cannot modify scoring sources' USING ERRCODE='42501';
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(20261222,20);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_writer_barrier() FROM PUBLIC;
DO $writers$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'Activity','ActivitySchedule','ActivityTrainingPolicy','ActivityScore','ActivityEligibility',
    'ActivityEligibleYear','ActivityEligibleProgram','Registration','Participation','ParticipationListVersion',
    'RegistrationSession','Attendance','AttendanceList','AttendanceListMember','ActivityScoreAwardClaim','TrainingScore','TrainingScoreRuleLink','ScoreChange',
    'ScoreAdjustment','TrainingPolicyEvidence','TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview',
    'TrainingAssessmentContext','Recognition','RecognitionRequestDetail','RecognitionEntitlement','Appeal',
    'ManagedRequest','ManagedRequestRevision','ManagedRequestDecision','ManagedRequestAssignment',
    'ManagedRequestEvidence','ManagedRequestEvidencePayload','ManagedRequestRevisionEvidence','RequestEvidenceStage',
    'RequestInformationPrompt','FacultyAppealWindow','Semester','SemesterTrainingPolicy','TrainingPolicy',
    'TrainingPolicyRule','TrainingPolicySection','ScoreCriterion','ScoringPolicyVersion','StudentSemesterFaculty','Student',
    'Term','TermCalendar','AcademicYear','ProgramCalendar','Program','TermSemesterMapping','TrainingScoreStudentTerm'
  ] LOOP
    EXECUTE format('CREATE TRIGGER d2b_writer_barrier BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
      ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_writer_barrier()',relation);
  END LOOP;
END
$writers$;

CREATE FUNCTION public.d2b_assert_mutable(student text, semester integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF student IS NULL OR semester IS NULL THEN RETURN; END IF;
  -- Nonblocking locks preserve the existing Activity-first ordering and avoid deadlocks
  -- when a legacy statement changes several subjects in a different physical order.
  IF NOT pg_try_advisory_xact_lock_shared(hashtextextended(jsonb_build_array(student,semester)::text,20261222)) THEN
    RAISE EXCEPTION 'Concurrent training score lifecycle write' USING ERRCODE='40001';
  END IF;
  IF EXISTS (SELECT FROM public."TrainingScoreResult" r
    WHERE (r.student_user_id,r.semester_id,r.stage)=(student,semester,'final')) THEN
    RAISE EXCEPTION 'The official training score is final' USING ERRCODE='23514', CONSTRAINT='d2b_score_final';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_assert_mutable(text,integer) FROM PUBLIC;

CREATE FUNCTION public.d2b_direct_writer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item jsonb;
BEGIN
  IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(
    jsonb_build_array(CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,
      CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END)) WHERE value<>'null'::jsonb
    ORDER BY value LOOP
    PERFORM public.d2b_assert_mutable(item->>TG_ARGV[0],(item->>TG_ARGV[1])::integer);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_direct_writer() FROM PUBLIC;
DO $direct$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
      ('TrainingPolicyEvidence','student_user_id','semester_id'),('TrainingEvidenceState','student_user_id','semester_id'),
      ('TrainingAssessmentContext','student_user_id','semester_id'),('StudentSemesterFaculty','student_user_id','semester_id'),
      ('Recognition','student_user_id','semester_id'),
      ('ActivityScoreAwardClaim','student_id','semester_id'),('ManagedRequest','owner_id','semester_id')
    ) AS targets(relation,student,semester)
  LOOP
    EXECUTE format('CREATE TRIGGER d2b_final_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.d2b_direct_writer(%L,%L)',item.relation,item.student,item.semester);
  END LOOP;
END
$direct$;

CREATE FUNCTION public.d2b_material_activity(activity text, semester integer, student text, mode text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT mode IS DISTINCT FROM 'participation_only'
    OR EXISTS (SELECT FROM public."TrainingEvidenceState" e
      WHERE (e.activity_id,e.semester_id,e.student_user_id)=(activity,semester,student))
    OR EXISTS (SELECT FROM public."ActivityScoreAwardClaim" c
      WHERE (c.activity_id,c.semester_id,c.student_id)=(activity,semester,student))
$$;
REVOKE ALL ON FUNCTION public.d2b_material_activity(text,integer,text,text) FROM PUBLIC;

CREATE FUNCTION public.d2b_linked_writer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item jsonb; subject record;
BEGIN
  IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='Registration' AND TG_OP='UPDATE' THEN
    IF (NEW.user_id,NEW.activity_id,NEW.status) IS NOT DISTINCT FROM (OLD.user_id,OLD.activity_id,OLD.status) THEN RETURN NEW; END IF;
  END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(
    jsonb_build_array(CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,
      CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END)) WHERE value<>'null'::jsonb ORDER BY value LOOP
    IF TG_TABLE_NAME IN ('ManagedRequestDecision','ManagedRequestRevision','RequestInformationPrompt') THEN
      SELECT owner_id AS student,semester_id AS semester INTO subject
      FROM public."ManagedRequest" WHERE request_id=(item->>'request_id')::bigint;
    ELSIF TG_TABLE_NAME='TrainingEvidenceEvent' THEN
      SELECT student_user_id AS student,semester_id AS semester INTO subject
      FROM public."TrainingEvidenceState" WHERE record_id=(item->>'record_id')::uuid;
    ELSIF TG_TABLE_NAME='RecognitionRequestDetail' THEN
      SELECT a.submitted_by_user_id AS student,(item->>'target_semester_id')::integer AS semester INTO subject
      FROM public."Appeal" a WHERE appeal_id=(item->>'appeal_id')::bigint;
    ELSIF TG_TABLE_NAME='Appeal' THEN
      SELECT item->>'submitted_by_user_id' AS student,coalesce(
        (SELECT t.semester_id FROM public."TrainingScore" t WHERE t.score_id=(item->>'score_id')::bigint),
        (SELECT d.target_semester_id FROM public."RecognitionRequestDetail" d WHERE d.appeal_id=(item->>'appeal_id')::bigint),
        (SELECT a.scoring_semester_id FROM public."Activity" a LEFT JOIN public."ActivityTrainingPolicy" b
          ON (b.activity_id,b.semester_id)=(a.activity_id,a.scoring_semester_id)
          WHERE a.activity_id=coalesce(item->>'activity_id',(SELECT r.activity_id FROM public."Registration" r
            WHERE r.registration_id=(item->>'registration_id')::bigint))
            AND public.d2b_material_activity(a.activity_id,a.scoring_semester_id,item->>'submitted_by_user_id',b.mode))
      ) AS semester INTO subject;
    ELSIF TG_TABLE_NAME IN ('Registration','Participation','RegistrationSession','Attendance','AttendanceListMember') THEN
      SELECT r.user_id AS student,a.scoring_semester_id AS semester INTO subject
      FROM public."Activity" a JOIN public."Registration" r USING (activity_id)
      LEFT JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id)=(a.activity_id,a.scoring_semester_id)
      WHERE r.registration_id=(item->>'registration_id')::bigint AND r.status='confirmed'
        AND public.d2b_material_activity(a.activity_id,a.scoring_semester_id,r.user_id,b.mode);
      IF TG_TABLE_NAME='Registration' AND item->>'status'='confirmed' THEN
        SELECT item->>'user_id' AS student,a.scoring_semester_id AS semester INTO subject
        FROM public."Activity" a LEFT JOIN public."ActivityTrainingPolicy" b
          ON (b.activity_id,b.semester_id)=(a.activity_id,a.scoring_semester_id)
        WHERE a.activity_id=item->>'activity_id'
          AND public.d2b_material_activity(a.activity_id,a.scoring_semester_id,item->>'user_id',b.mode);
      END IF;
    ELSIF TG_TABLE_NAME='TrainingScore' THEN
      SELECT coalesce(
        (SELECT r.user_id FROM public."Participation" p JOIN public."Registration" r USING(registration_id)
          WHERE p.participation_id=(item->>'participation_id')::bigint),
        (SELECT n.student_user_id FROM public."Recognition" n WHERE n.recognition_id=(item->>'recognition_id')::bigint)
      ) AS student,(item->>'semester_id')::integer AS semester INTO subject;
    ELSE
      SELECT coalesce(r.user_id,n.student_user_id) AS student,t.semester_id AS semester INTO subject
      FROM public."TrainingScore" t LEFT JOIN public."Participation" p USING(participation_id)
      LEFT JOIN public."Registration" r USING(registration_id) LEFT JOIN public."Recognition" n USING(recognition_id)
      WHERE t.score_id=(item->>'score_id')::bigint;
    END IF;
    PERFORM public.d2b_assert_mutable(subject.student,subject.semester);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_linked_writer() FROM PUBLIC;
DO $linked$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['ManagedRequestDecision','ManagedRequestRevision','RequestInformationPrompt',
    'TrainingEvidenceEvent','Registration','Participation','RegistrationSession','Attendance','AttendanceListMember',
    'Appeal','RecognitionRequestDetail',
    'TrainingScore','TrainingScoreRuleLink','ScoreChange','ScoreAdjustment','RecognitionEntitlement']
  LOOP
    EXECUTE format('CREATE TRIGGER d2b_final_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.d2b_linked_writer()',relation);
  END LOOP;
END
$linked$;

-- Match Activity-side source changes to the currently confirmed subjects in its
-- designated scoring Semester. A published participation-only binding is exempt.
CREATE FUNCTION public.d2b_activity_writer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item jsonb; subject record; previous jsonb;
BEGIN
  IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='Activity' AND TG_OP='UPDATE' THEN
    IF (NEW.scoring_semester_id,NEW.status,NEW.min_attended_sessions)
      IS NOT DISTINCT FROM (OLD.scoring_semester_id,OLD.status,OLD.min_attended_sessions) THEN RETURN NEW; END IF;
  END IF;
  IF TG_TABLE_NAME='ParticipationListVersion' THEN
    SELECT snapshot INTO previous FROM public."ParticipationListVersion"
    WHERE (activity_id,version)=(NEW.activity_id,NEW.version-1);
  END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(
    jsonb_build_array(CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,
      CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END)) WHERE value<>'null'::jsonb ORDER BY value LOOP
    FOR subject IN SELECT DISTINCT r.user_id AS student,
      coalesce((item->>'scoring_semester_id')::integer,
        CASE WHEN TG_TABLE_NAME='ActivityTrainingPolicy' THEN (item->>'semester_id')::integer END,
        a.scoring_semester_id) AS semester
      FROM public."Activity" a JOIN public."Registration" r USING (activity_id)
      LEFT JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id)=
        (a.activity_id,coalesce((item->>'scoring_semester_id')::integer,a.scoring_semester_id))
      WHERE a.activity_id=item->>'activity_id' AND r.status='confirmed'
        AND public.d2b_material_activity(a.activity_id,
          coalesce((item->>'scoring_semester_id')::integer,a.scoring_semester_id),r.user_id,coalesce(item->>'mode',b.mode))
        AND (TG_TABLE_NAME<>'ParticipationListVersion' OR previous IS NULL
          OR (item->'snapshot'->'sessions') IS DISTINCT FROM (previous->'sessions')
          OR (SELECT p FROM jsonb_array_elements(item->'snapshot'->'participants') p
            WHERE p->'student'->>'studentNumber'=r.user_id LIMIT 1) IS DISTINCT FROM
          (SELECT p FROM jsonb_array_elements(previous->'participants') p
            WHERE p->'student'->>'studentNumber'=r.user_id LIMIT 1)
          OR (SELECT p FROM jsonb_array_elements(item->'snapshot'->'confirmation'->'baseScores') p
            WHERE p->>'studentId'=r.user_id LIMIT 1) IS DISTINCT FROM
          (SELECT p FROM jsonb_array_elements(previous->'confirmation'->'baseScores') p
            WHERE p->>'studentId'=r.user_id LIMIT 1))
      ORDER BY student,semester LOOP
      PERFORM public.d2b_assert_mutable(subject.student,subject.semester);
    END LOOP;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_activity_writer() FROM PUBLIC;
DO $activity_writers$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['Activity','ActivitySchedule','ActivityTrainingPolicy','ActivityScore',
    'ActivityEligibility','ActivityEligibleYear','ActivityEligibleProgram','AttendanceList','ParticipationListVersion']
  LOOP
    EXECUTE format('CREATE TRIGGER d2b_final_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.d2b_activity_writer()',relation);
  END LOOP;
END
$activity_writers$;

CREATE FUNCTION public.d2b_final_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE tick timestamptz; context public."TrainingScoreStudentTerm"%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(20261222,20);
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(NEW.student_user_id,NEW.semester_id)::text,20261222));
  tick:=clock_timestamp();
  SELECT * INTO context FROM public.d2b_valid_student_term WHERE
    (student_user_id,semester_id,term_id)=(NEW.student_user_id,NEW.semester_id,NEW.term_id);
  IF NOT FOUND OR public.d2b_due(context.end_date)>tick THEN
    RAISE EXCEPTION 'Training score Term is unavailable or has not ended' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT FROM public."TrainingScoreResult" p
    WHERE (p.student_user_id,p.semester_id,p.term_id,p.stage)=(NEW.student_user_id,NEW.semester_id,NEW.term_id,'preliminary')
      AND (p.policy_key,p.policy_revision,p.policy_digest)=(NEW.policy_key,NEW.policy_revision,NEW.policy_digest)
      AND p.feedback_until<=NEW.feedback_until AND NEW.feedback_until<=tick) THEN
    RAISE EXCEPTION 'Final score requires expired preliminary publication with the same policy' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT FROM public."TrainingAssessmentContext" a
    WHERE (a.student_user_id,a.semester_id)=(NEW.student_user_id,NEW.semester_id) AND isfinite(a.verified_at))
    OR EXISTS (SELECT FROM public."FacultyAppealWindow" w
    WHERE w.scoring_semester_id=NEW.semester_id AND w.closes_at>tick
      AND w.faculty_id IN (context.faculty_id,
        (SELECT s.faculty_id FROM public."Student" s WHERE s.user_id=NEW.student_user_id),
        (SELECT f.faculty_id FROM public."StudentSemesterFaculty" f WHERE
          (f.student_user_id,f.semester_id)=(NEW.student_user_id,NEW.semester_id))))
    OR EXISTS (SELECT FROM public."ManagedRequest" r
      WHERE (r.owner_id,r.semester_id)=(NEW.student_user_id,NEW.semester_id)
        AND (r.status NOT IN ('approved','withdrawn','rejected') OR (r.status='approved' AND NOT EXISTS (
          SELECT FROM public.phase_d_approved_request_effects(NEW.student_user_id,NEW.semester_id) e
          JOIN public."ManagedRequestDecision" d ON d.effect_ref=e."effectRef" AND d.request_id=r.request_id
          WHERE e."semesterId"=NEW.semester_id::text AND e.complete))))
    OR EXISTS (SELECT FROM public."Registration" r JOIN public."Activity" a USING (activity_id)
      LEFT JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id)=(a.activity_id,NEW.semester_id)
      LEFT JOIN public."TrainingScoreActivityPublication" first_result ON first_result.activity_id=a.activity_id
      LEFT JOIN LATERAL (
        SELECT snapshot FROM public."ParticipationListVersion" v
        WHERE (v.activity_id,v.scoring_semester_id)=(a.activity_id,NEW.semester_id) ORDER BY v.version DESC LIMIT 1
      ) latest ON true
      WHERE (r.user_id,a.scoring_semester_id,r.status)=(NEW.student_user_id,NEW.semester_id,'confirmed')
        AND a.status NOT IN ('cancelled','draft')
        AND public.d2b_material_activity(a.activity_id,NEW.semester_id,NEW.student_user_id,b.mode)
        AND (b.mode IS DISTINCT FROM 'required_numeric_base' OR a.status<>'completed' OR latest.snapshot IS NULL
          OR first_result.published_at IS NULL
          OR first_result.published_at+interval '360 hours'>tick
          OR latest.snapshot->'confirmation'->'baseScores' @>
            jsonb_build_array(jsonb_build_object('studentId',NEW.student_user_id,'state','held')))) THEN
    RAISE EXCEPTION 'Training score outcomes or feedback remain unresolved' USING ERRCODE='23514', CONSTRAINT='d2b_final_unresolved';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.d2b_final_lineage() FROM PUBLIC;
CREATE TRIGGER d2b_final_lineage BEFORE INSERT ON public."TrainingScoreResult"
  FOR EACH ROW WHEN (NEW.stage='final') EXECUTE FUNCTION public.d2b_final_lineage();

CREATE FUNCTION public.d2b_publish_preliminary(student text, semester integer, digest text,
  score jsonb, items jsonb, trace jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE context public."TrainingScoreStudentTerm"%ROWTYPE;
  tick timestamptz; notice bigint;
BEGIN
  IF NOT public.d2b_claim('lifecycle_subject',student,semester) THEN
    RAISE EXCEPTION 'Missing training lifecycle subject scope' USING ERRCODE='42501';
  END IF;
  IF NOT pg_try_advisory_xact_lock(20261222,20) THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(student,semester)::text,20261222));
  SELECT * INTO context FROM public.d2b_valid_student_term WHERE student_user_id=student AND semester_id=semester;
  IF NOT FOUND THEN RETURN false; END IF;
  tick:=clock_timestamp();
  IF tick<public.d2b_due(context.end_date) OR NOT EXISTS (
    SELECT FROM public."SemesterTrainingPolicy" b JOIN public."TrainingPolicy" p USING(policy_key)
    WHERE b.semester_id=semester AND b.policy_key=score->>'policyKey'
      AND b.interpretation_revision=score->>'interpretationRevision'
      AND p.publication_receipt->>'packageDigest'=digest
  ) THEN RETURN false; END IF;
  INSERT INTO public."TrainingScoreResult"
    (student_user_id,semester_id,term_id,stage,policy_key,policy_revision,policy_digest,published_at,
      feedback_until,summary,contributions,provenance)
  VALUES (student,semester,context.term_id,'preliminary',score->>'policyKey',score->>'interpretationRevision',
    digest,tick,tick+interval '360 hours',score,items,
    trace || jsonb_build_object('producer','training_score_lifecycle','calendar',context.source))
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public."Notification"(recipient_user_id,event_key,type,message,created_at)
  VALUES (student,'training-score-preliminary:'||semester,'training_score_preliminary',
    'Điểm rèn luyện sơ bộ đã được công bố. Vui lòng xem điểm và thời hạn phản hồi.',tick)
  RETURNING notification_id INTO notice;
  INSERT INTO public."NotificationDelivery"(notification_id,channel) VALUES (notice,'email');
  RETURN true;
END
$$;

CREATE FUNCTION public.d2b_owned_result(student text, semester integer)
RETURNS TABLE(stage text, published_at timestamptz, feedback_until timestamptz, summary jsonb, contributions jsonb, feedback_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT r.stage,r.published_at,r.feedback_until,
    CASE WHEN r.stage='final' THEN r.summary END,CASE WHEN r.stage='final' THEN r.contributions END,
    statement_timestamp()<r.feedback_until
  FROM public."TrainingScoreResult" r
  WHERE r.student_user_id=student AND r.semester_id=semester
    AND public.d2b_claim('owned_score',student)
    AND public.phase_d_scoring_claims()->>'actor'=student
  ORDER BY CASE r.stage WHEN 'final' THEN 0 ELSE 1 END LIMIT 1
$$;

CREATE FUNCTION public.d2b_feedback(student text, semester integer, activity text)
RETURNS TABLE(finalized boolean, applicable boolean, opens_at timestamptz, closes_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT f.student_user_id IS NOT NULL,
    EXISTS (SELECT FROM public.d2b_valid_student_term t JOIN public."Term" source USING(term_id)
      WHERE (t.student_user_id,t.semester_id)=(student,semester)
        AND source.start_date <= (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date),
    least(p.published_at,first_result.published_at),
    greatest(p.feedback_until,first_result.published_at+interval '360 hours')
  FROM (SELECT 1) tick
  LEFT JOIN public."TrainingScoreResult" f ON (f.student_user_id,f.semester_id,f.stage)=(student,semester,'final')
  LEFT JOIN public."TrainingScoreResult" p ON (p.student_user_id,p.semester_id,p.stage)=(student,semester,'preliminary')
  LEFT JOIN LATERAL (
    SELECT receipt.published_at FROM public."Activity" a
    JOIN public."ActivityTrainingPolicy" b USING (activity_id)
    JOIN public."ParticipationListVersion" v USING (activity_id)
    JOIN public."TrainingScoreActivityPublication" receipt ON (receipt.activity_id,receipt.version)=(v.activity_id,v.version)
    JOIN public."Registration" r ON r.activity_id=a.activity_id
    WHERE a.activity_id=activity AND a.scoring_semester_id=semester AND b.semester_id=semester
      AND b.mode='required_numeric_base' AND b.published_at<=v.confirmed_at
      AND v.version=1 AND v.scoring_semester_id=semester
      AND r.user_id=student AND r.status='confirmed'
      AND EXISTS (SELECT FROM public."TrainingScoreStudentTerm" x
        WHERE (x.student_user_id,x.semester_id)=(student,semester)
          AND receipt.published_at >= public.d2b_due(x.end_date))
  ) first_result ON true
  WHERE public.d2b_claim('student_subject',student,semester) AND public.phase_d_scoring_claims()->>'actor'=student
$$;

CREATE FUNCTION public.d2b_owned_aggregate(student text)
RETURNS TABLE(term_ref text, academic_year text, term_code text, semester_id text, ended boolean, final_summary jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT t.term_id::text,t.academic_year,t.term_code,t.semester_id::text,
    statement_timestamp()>=((t.end_date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'),r.summary
  FROM public."TrainingScoreStudentTerm" t
  LEFT JOIN public."TrainingScoreResult" r ON (r.student_user_id,r.semester_id,r.stage)=(t.student_user_id,t.semester_id,'final')
  WHERE t.student_user_id=student AND public.d2b_claim('owned_score',student) AND public.phase_d_scoring_claims()->>'actor'=student
$$;

REVOKE ALL ON FUNCTION public.d2b_due_subjects(text,integer,integer),public.d2b_request_inventory(text,integer),
  public.d2b_publish_preliminary(text,integer,text,jsonb,jsonb,jsonb),public.d2b_owned_result(text,integer),
  public.d2b_feedback(text,integer,text),public.d2b_owned_aggregate(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.d2b_due_subjects(text,integer,integer),public.d2b_request_inventory(text,integer),
  public.d2b_publish_preliminary(text,integer,text,jsonb,jsonb,jsonb),public.d2b_owned_result(text,integer),
  public.d2b_feedback(text,integer,text),public.d2b_owned_aggregate(text) TO app_runtime;
-- Supabase 046 adds restrictive read policies in addition to its permissive policies.
ALTER POLICY shared_requests_private_read_guard ON public."TrainingPolicyEvidence" USING (
  CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation') IN ('staff_scoring','staff_report','lifecycle_subject')
    THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
    ELSE student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student') END);
ALTER POLICY shared_requests_private_read_guard ON public."TrainingAssessmentContext" USING (
 CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='staff_report'
  THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='assessment'
  THEN student_user_id=(SELECT public.phase_d_scoring_claims()->>'student')
   AND semester_id::text=(SELECT public.phase_d_scoring_claims()->>'semester')
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='owned_score'
  THEN student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 ELSE public.d2b_claim('lifecycle_subject',student_user_id,semester_id) END);

REVOKE ALL ON public."TermSemesterMapping",public."TrainingScoreStudentTerm",public."TrainingScoreResult",
  public."TrainingScoreActivityPublication",public.d2b_mapping_candidates,public.d2b_valid_student_term
  FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.d2b_reconcile_mapping(integer),public.d2b_immutable(),public.d2b_record_activity_publication(),
  public.d2b_due(date),public.d2b_claim(text,text,integer),public.d2b_writer_barrier(),
  public.d2b_assert_mutable(text,integer),public.d2b_direct_writer(),public.d2b_linked_writer(),public.d2b_activity_writer(),public.d2b_final_lineage(),public.d2b_material_activity(text,integer,text,text),
  public.d2b_due_subjects(text,integer,integer),public.d2b_request_inventory(text,integer),
  public.d2b_publish_preliminary(text,integer,text,jsonb,jsonb,jsonb),public.d2b_owned_result(text,integer),
  public.d2b_feedback(text,integer,text),public.d2b_owned_aggregate(text) FROM anon, authenticated, service_role;

INSERT INTO public.schema_migrations(name) VALUES ('052_training_score_lifecycle');
COMMIT;
