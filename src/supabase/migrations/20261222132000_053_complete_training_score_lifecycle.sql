BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE TABLE public."TrainingScoreActivityClosure" (
  activity_id text PRIMARY KEY REFERENCES public."Activity"(activity_id),
  semester_id integer NOT NULL REFERENCES public."Semester"(semester_id),
  official_version integer NOT NULL,
  closed_by text NOT NULL REFERENCES public."Manager"(user_id),
  closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_id bigint NOT NULL UNIQUE REFERENCES public."AuditLog"(audit_id),
  review_token text NOT NULL CHECK (review_token ~ '^[A-Za-z0-9_-]{43}$'),
  inventory jsonb NOT NULL CHECK (jsonb_typeof(inventory)='object'),
  no_award_students text[] NOT NULL,
  FOREIGN KEY (activity_id,official_version) REFERENCES public."ParticipationListVersion"(activity_id,version)
);
ALTER TABLE public."TrainingScoreActivityClosure" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."TrainingScoreActivityClosure" FROM PUBLIC,app_runtime,ai_gateway,phase_c_requests;
CREATE TRIGGER p1_closure_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public."TrainingScoreActivityClosure"
  FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_immutable();

-- Use the same pinned calendar, faculty contexts, and first-publication rule as filing.
-- A missing ordinary publication means that its future opportunity cannot be ruled out.
CREATE FUNCTION public.p1_feedback_deadline(student text, semester integer, activity text DEFAULT NULL)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT greatest(p.feedback_until, (
    SELECT max(w.closes_at) FROM public."FacultyAppealWindow" w
    WHERE w.scoring_semester_id=semester AND w.faculty_id IN (
      t.faculty_id, (SELECT s.faculty_id FROM public."Student" s WHERE s.user_id=student),
      (SELECT r.faculty_id FROM public."StudentSemesterFaculty" r
        WHERE (r.student_user_id,r.semester_id)=(student,semester))
    )
  ), (
    SELECT receipt.published_at+interval '360 hours' FROM public."TrainingScoreActivityPublication" receipt
    JOIN public."ParticipationListVersion" v USING (activity_id,version)
    JOIN public."ActivityTrainingPolicy" b USING (activity_id)
    JOIN public."Registration" r USING (activity_id)
    WHERE receipt.activity_id=activity AND v.scoring_semester_id=semester AND b.semester_id=semester
      AND b.mode='required_numeric_base' AND b.published_at<=v.confirmed_at
      AND r.user_id=student AND r.status='confirmed' AND receipt.published_at>=public.d2b_due(t.end_date)
    LIMIT 1
  ))
  FROM public.d2b_valid_student_term t
  JOIN public."TrainingScoreResult" p USING (student_user_id,semester_id,term_id)
  JOIN public."StudentSemesterFaculty" roster USING (student_user_id,semester_id)
  WHERE (t.student_user_id,t.semester_id,p.stage)=(student,semester,'preliminary') AND roster.faculty_id IS NOT NULL
$$;

-- Legacy targets are accepted only when the independent references agree.
CREATE FUNCTION public.p1_legacy_appeal_targets(student text)
RETURNS TABLE(id bigint,status text,activity text,semester integer,score bigint,kind text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT ap.appeal_id,ap.status,
    CASE WHEN num_nonnulls(ap.activity_id,r.activity_id)=2 AND ap.activity_id<>r.activity_id THEN NULL
      ELSE coalesce(r.activity_id,ap.activity_id,sr.activity_id) END,
    CASE WHEN (ap.score_id IS NOT NULL AND student IS DISTINCT FROM coalesce(sr.user_id,n.student_user_id))
      OR (ap.registration_id IS NOT NULL AND r.user_id IS DISTINCT FROM student)
      OR (ap.activity_id IS NOT NULL AND r.activity_id IS NOT NULL AND ap.activity_id<>r.activity_id)
      OR (ap.activity_id IS NOT NULL AND sr.activity_id IS NOT NULL AND ap.activity_id<>sr.activity_id)
      OR (ac.scoring_semester_id IS NOT NULL AND t.semester_id IS NOT NULL AND ac.scoring_semester_id<>t.semester_id)
      OR (d.target_semester_id IS NOT NULL AND t.semester_id IS NOT NULL AND d.target_semester_id<>t.semester_id)
      THEN NULL ELSE coalesce(t.semester_id,d.target_semester_id,ac.scoring_semester_id) END,
    ap.score_id,ap.type
  FROM public."Appeal" ap
  LEFT JOIN public."Registration" r ON r.registration_id=ap.registration_id
  LEFT JOIN public."TrainingScore" t ON t.score_id=ap.score_id
  LEFT JOIN public."Recognition" n ON n.recognition_id=t.recognition_id
  LEFT JOIN public."Participation" p ON p.participation_id=t.participation_id
  LEFT JOIN public."Registration" sr ON sr.registration_id=p.registration_id
  LEFT JOIN public."Activity" ac ON ac.activity_id=coalesce(r.activity_id,ap.activity_id,sr.activity_id)
  LEFT JOIN public."RecognitionRequestDetail" d ON d.appeal_id=ap.appeal_id
  WHERE ap.submitted_by_user_id=student
    AND NOT EXISTS (SELECT FROM public."ManagedRequest" h LEFT JOIN public."ManagedRequestDecision" d USING (request_id)
      WHERE h.owner_id=student AND (h.appeal_id=ap.appeal_id OR d.basis->>'appealId'=ap.appeal_id::text
        AND h.status='approved'))
$$;

-- Check persisted effect identities, including superseded evidence revisions. The
-- evaluator still validates policy proof, entitlement consistency and amounts.
CREATE FUNCTION public.p1_request_effect(request bigint) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT coalesce((
    SELECT d.outcome='approved' AND d.revision=h.current_revision AND d.disposition='approved'
      AND a.ended_at IS NOT NULL AND a.end_reason='decision'
      AND NOT EXISTS (SELECT FROM public."ManagedRequestDecision" x WHERE x.effect_ref=d.effect_ref AND x.request_id<>request)
      AND EXISTS (SELECT FROM public."AuditLog" log WHERE log.entity_type='ManagedRequest' AND log.entity_id=request::text
        AND log.action='request.approve' AND log.actor_user_id=d.reviewer_id AND log.after_values->>'effectRef'=d.effect_ref)
      AND CASE WHEN jsonb_typeof(d.basis->'evidenceIds')='array' THEN
        jsonb_array_length(d.basis->'evidenceIds')>0 AND NOT EXISTS (
          SELECT FROM jsonb_array_elements_text(d.basis->'evidenceIds') id
          WHERE NOT EXISTS (SELECT FROM public."ManagedRequestRevisionEvidence" link
            JOIN public."ManagedRequestEvidence" e USING (request_id,evidence_id)
            JOIN public."ManagedRequestEvidencePayload" payload USING (evidence_id)
            WHERE (link.request_id,link.revision,e.owner_id)=(request,d.revision,h.owner_id) AND e.evidence_id::text=id.value)
        ) ELSE false END
      AND CASE
        WHEN h.kind='activity_score_appeal' THEN EXISTS (
          SELECT FROM public."ActivityScoreAwardClaim" c JOIN public."TrainingScore" t USING (score_id)
          JOIN public."Participation" p USING (participation_id) JOIN public."Registration" r USING (registration_id)
          JOIN public."Appeal" ap ON ap.appeal_id=c.appeal_id
          JOIN public."TrainingScoreRuleLink" link ON link.score_id=t.score_id
          JOIN public."ActivityTrainingPolicy" b ON b.activity_id=c.activity_id
          JOIN public."ParticipationListVersion" v ON v.activity_id=c.activity_id
            AND v.version::text=d.basis->>'officialVersion' AND v.audit_id::text=d.basis->>'officialAuditId'
          WHERE (c.student_id,c.activity_id,c.semester_id)=(h.owner_id,h.activity_id,h.semester_id)
            AND c.state='claimed' AND c.origin='internal_appeal' AND ap.status='approved'
            AND ap.submitted_by_user_id=h.owner_id AND ap.activity_id=h.activity_id
            AND ap.reviewed_by_user_id=d.reviewer_id AND t.awarded_by_user_id=d.reviewer_id
            AND r.registration_id=h.registration_id AND r.user_id=h.owner_id AND r.activity_id=h.activity_id
            AND t.semester_id=h.semester_id AND v.scoring_semester_id=h.semester_id
            AND (link.activity_id,link.semester_id,link.policy_key,link.interpretation_revision,link.rule_key)=
              (c.activity_id,b.semester_id,b.policy_key,b.interpretation_revision,b.base_rule_key)
            AND d.effect_ref='activity-base:'||c.score_id AND d.basis->>'scoreId'=c.score_id::text
            AND d.basis->>'appealId'=c.appeal_id::text AND d.basis->>'participationId'=p.participation_id::text)
        WHEN h.kind='external_recognition' THEN EXISTS (
          SELECT FROM public."Recognition" n JOIN public."TrainingScore" t USING (recognition_id)
          JOIN public."RecognitionEntitlement" m USING (score_id)
          JOIN public."Appeal" ap ON ap.appeal_id=n.appeal_id
          JOIN public."RecognitionRequestDetail" detail ON detail.appeal_id=ap.appeal_id
          WHERE n.appeal_id::text=d.basis->>'appealId' AND ap.status='approved' AND ap.submitted_by_user_id=h.owner_id
            AND (n.student_user_id,n.semester_id)=(h.owner_id,h.semester_id)
            AND (m.student_id,t.semester_id)=(h.owner_id,h.semester_id)
            AND detail.target_semester_id=h.semester_id AND NOT detail.is_internal
            AND n.verified_by_user_id=d.reviewer_id AND t.awarded_by_user_id=d.reviewer_id
            AND d.effect_ref='recognition:'||n.recognition_id AND d.basis->>'scoreId'=t.score_id::text
            AND d.basis->>'entitlementRef'=m.entitlement_ref AND d.basis->>'occurrenceRef'=m.occurrence_ref)
        WHEN h.kind='non_activity_score_appeal' AND h.policy_subject='assessment-context' THEN EXISTS (
          SELECT FROM public."AuditLog" log JOIN public."TrainingAssessmentContext" ctx
            ON (ctx.student_user_id,ctx.semester_id)=(h.owner_id,h.semester_id)
          WHERE log.entity_type='TrainingAssessmentContext' AND log.action='training.context.correct'
            AND log.entity_id='['||to_json(h.owner_id)::text||','||to_json(h.semester_id::text)::text||']'
            AND log.actor_user_id=d.reviewer_id AND log.before_values=d.basis->'before'
            AND log.after_values @> (d.basis->'after')
            AND d.effect_ref='assessment-context:'||(log.after_values->>'sourceRef')
            AND ctx.verified_at >= (log.after_values->>'verifiedAt')::timestamptz)
        WHEN h.kind='non_activity_score_appeal' THEN EXISTS (
          SELECT FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceEvent" e USING (record_id)
          JOIN public."TrainingEvidenceReview" r USING (review_id)
          WHERE (s.student_user_id,s.semester_id)=(h.owner_id,h.semester_id) AND s.activity_id IS NULL
            AND r.activity_id IS NULL AND r.semester_id=s.semester_id AND r.faculty_id=a.faculty_id
            AND r.policy_key=s.policy_key AND r.interpretation_revision=s.interpretation_revision
            AND e.revision<=s.current_revision AND e.actor_user_id=d.reviewer_id
            AND d.effect_ref='training-evidence:'||s.record_id||':'||e.revision
            AND e.audit_id::text=d.basis#>>'{afterProof,auditId}' AND e.review_id::text=d.basis#>>'{afterProof,reviewId}'
            AND to_jsonb(e.entry) IS NOT DISTINCT FROM nullif(d.basis#>'{after,entry}','null'::jsonb)
            AND e.effect_status=d.basis#>>'{after,status}'
            AND r.receipt->'rows' @> jsonb_build_array(jsonb_build_object('recordId',s.record_id::text,'revision',e.revision,'changed',true)))
        ELSE false END
    FROM public."ManagedRequest" h JOIN public."ManagedRequestDecision" d USING (request_id)
    JOIN public."ManagedRequestAssignment" a USING (request_id,assignment_id)
    WHERE h.request_id=request AND a.manager_id=d.reviewer_id
  ),false)
$$;

CREATE FUNCTION public.p1_requests(student text, semester integer, activity text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY source,id),'[]'::jsonb) FROM (
    SELECT 'managed' AS source,h.request_id::text AS id,h.status,h.version,d.effect_ref AS effect,
      CASE WHEN h.status='approved' THEN public.p1_request_effect(h.request_id)
        ELSE h.status IN ('rejected','withdrawn') END AS ready
    FROM public."ManagedRequest" h LEFT JOIN public."ManagedRequestDecision" d USING (request_id)
    WHERE (h.owner_id,h.semester_id)=(student,semester) AND (activity IS NULL OR h.activity_id=activity)
    UNION ALL
    SELECT 'legacy',l.id::text,l.status,NULL,NULL,
      l.status IN ('rejected','withdrawn') OR coalesce(l.semester=semester AND l.status='approved'
        AND EXISTS (SELECT FROM public."Appeal" a
          LEFT JOIN public."ActivityScoreAwardClaim" c ON c.appeal_id=a.appeal_id
          LEFT JOIN public."ScoreAdjustment" adj ON adj.appeal_id=a.appeal_id
          WHERE a.appeal_id=l.id AND (c.state='claimed' AND c.student_id=student AND c.semester_id=semester
            AND c.activity_id=l.activity AND c.score_id IS NOT NULL
            OR l.score IS NOT NULL AND adj.score_id=l.score AND adj.approved_by_user_id=a.reviewed_by_user_id)),false)
    FROM public.p1_legacy_appeal_targets(student) l
    WHERE (l.semester=semester OR l.semester IS NULL) AND (
      activity IS NULL OR l.activity=activity OR l.activity IS NULL AND l.semester IS NULL)
  ) r
$$;

CREATE FUNCTION public.p1_activity_students(activity text, semester integer)
RETURNS TABLE(student text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT r.user_id FROM public."Registration" r WHERE r.activity_id=activity AND r.status='confirmed'
  UNION SELECT c.student_id FROM public."ActivityScoreAwardClaim" c WHERE c.activity_id=activity AND c.semester_id=semester
  UNION SELECT e.student_user_id FROM public."TrainingEvidenceState" e WHERE e.activity_id=activity AND e.semester_id=semester
  UNION SELECT e.student_user_id FROM public."TrainingPolicyEvidence" e WHERE e.activity_id=activity AND e.semester_id=semester
  UNION SELECT x.student_id FROM public."ActivityAwardCandidate" x JOIN public."TrainingScore" t USING (score_id)
    WHERE x.activity_id=activity AND t.semester_id=semester
  UNION SELECT h.owner_id FROM public."ManagedRequest" h WHERE h.activity_id=activity AND h.semester_id=semester
  UNION SELECT p->'student'->>'studentNumber' FROM (
    SELECT v.snapshot FROM public."ParticipationListVersion" v WHERE v.activity_id=activity AND v.scoring_semester_id=semester
    ORDER BY v.version DESC LIMIT 1
  ) latest CROSS JOIN LATERAL jsonb_array_elements(latest.snapshot->'participants') p
$$;

CREATE FUNCTION public.p1_activity_inventory(activity text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('officialVersion',v.version,'officialAuditId',v.audit_id::text,
    'semesterId',b.semester_id,'binding',to_jsonb(b),'source',jsonb_build_object(
      'officialEvidenceKey',v.evidence_key,
      'schedules',(SELECT jsonb_agg(jsonb_build_array(s.schedule_id::text,s.starts_at,s.ends_at,s.is_mandatory) ORDER BY s.schedule_id)
        FROM public."ActivitySchedule" s WHERE s.activity_id=activity),
      'scores',(SELECT jsonb_agg(jsonb_build_array(t.score_id::text,t.base_points,t.points_awarded,p.invalidated_at) ORDER BY t.score_id)
        FROM public."ActivityAwardCandidate" x JOIN public."TrainingScore" t USING (score_id)
        LEFT JOIN public."Participation" p USING (participation_id) WHERE x.activity_id=activity)
    ),'subjects',(
      SELECT coalesce(jsonb_agg(jsonb_build_object('studentId',s.student,'deadline',public.p1_feedback_deadline(s.student,b.semester_id,activity),
        'requests',public.p1_requests(s.student,b.semester_id,activity),
        'participant',(SELECT p->'student'->>'registrationId' FROM jsonb_array_elements(v.snapshot->'participants') p
          WHERE p->'student'->>'studentNumber'=s.student LIMIT 1),
        'base',(SELECT p FROM jsonb_array_elements(v.snapshot->'confirmation'->'baseScores') p WHERE p->>'studentId'=s.student LIMIT 1),
        'claims',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.score_id),'[]') FROM public."ActivityScoreAwardClaim" c
          WHERE (c.activity_id,c.student_id)=(activity,s.student)),
        'evidence',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.record_id,'revision',e.current_revision,'status',x.effect_status,
          'review',x.review_id,'audit',x.audit_id::text,'reviewed',r.receipt IS NOT NULL,
          'lane',x.entry->'policyProof'->>'lane','points',x.points) ORDER BY e.record_id),'[]')
          FROM public."TrainingEvidenceState" e
          LEFT JOIN public."TrainingEvidenceEvent" x ON (x.record_id,x.revision)=(e.record_id,e.current_revision)
          LEFT JOIN public."TrainingEvidenceReview" r ON r.review_id=x.review_id
          WHERE (e.activity_id,e.student_user_id)=(activity,s.student)),
        'conflict',EXISTS (SELECT FROM public."TrainingPolicyEvidence" e
          WHERE (e.activity_id,e.student_user_id,e.semester_id)=(activity,s.student,b.semester_id)
            AND NOT EXISTS (SELECT FROM public."TrainingEvidenceEvent" x WHERE x.evidence_id=e.evidence_id))
          OR EXISTS (SELECT FROM public."ActivityAwardCandidate" x LEFT JOIN public."ActivityScoreAwardClaim" c USING (score_id)
          WHERE (x.activity_id,x.student_id)=(activity,s.student)
            AND (c.score_id IS NULL OR c.state<>'claimed' OR c.semester_id<>b.semester_id))
      ) ORDER BY s.student),'[]'::jsonb)
      FROM public.p1_activity_students(activity,b.semester_id) s
      WHERE public.d2b_material_activity(activity,b.semester_id,s.student,b.mode)
        OR EXISTS (SELECT FROM public."TrainingPolicyEvidence" e WHERE (e.activity_id,e.student_user_id,e.semester_id)=(activity,s.student,b.semester_id))
        OR EXISTS (SELECT FROM public."ActivityAwardCandidate" x WHERE (x.activity_id,x.student_id)=(activity,s.student))
        OR EXISTS (SELECT FROM public."ManagedRequest" h WHERE (h.activity_id,h.semester_id,h.owner_id)=(activity,b.semester_id,s.student))
    ))
  FROM public."Activity" a JOIN public."ActivityTrainingPolicy" b
    ON (b.activity_id,b.semester_id)=(a.activity_id,a.scoring_semester_id)
  JOIN LATERAL (SELECT * FROM public."ParticipationListVersion" v WHERE v.activity_id=a.activity_id ORDER BY version DESC LIMIT 1) v ON true
  WHERE a.activity_id=activity AND a.status='completed' AND v.scoring_semester_id=b.semester_id
    AND v.completed_at<=statement_timestamp() AND jsonb_typeof(v.snapshot->'confirmation')='object'
    AND jsonb_typeof(v.snapshot->'participants')='array'
    AND b.published_at<=v.confirmed_at
    AND EXISTS (SELECT FROM public."ActivitySchedule" s WHERE s.activity_id=activity)
    AND NOT EXISTS (
      (SELECT jsonb_build_array(s.schedule_id::text,date_trunc('milliseconds',s.starts_at),date_trunc('milliseconds',s.ends_at))
        FROM public."ActivitySchedule" s WHERE s.activity_id=activity AND isfinite(s.starts_at) AND isfinite(s.ends_at)
       EXCEPT SELECT jsonb_build_array(x->>'sessionId',(x->>'startsAt')::timestamptz,(x->>'endsAt')::timestamptz)
        FROM jsonb_array_elements(v.snapshot->'sessions') x)
      UNION ALL
      (SELECT jsonb_build_array(x->>'sessionId',(x->>'startsAt')::timestamptz,(x->>'endsAt')::timestamptz)
        FROM jsonb_array_elements(v.snapshot->'sessions') x
       EXCEPT SELECT jsonb_build_array(s.schedule_id::text,date_trunc('milliseconds',s.starts_at),date_trunc('milliseconds',s.ends_at))
        FROM public."ActivitySchedule" s WHERE s.activity_id=activity AND isfinite(s.starts_at) AND isfinite(s.ends_at))
    )
$$;

CREATE FUNCTION public.p1_activity_actor(activity text) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT c->>'actor' FROM (SELECT public.phase_d_scoring_claims() c) claim
  WHERE session_user='app_runtime' AND c->>'operation'='activity_closure' AND c->>'activity'=activity
    AND public.phase_d_live_manager(c->>'actor','score.submit') AND EXISTS (
      SELECT FROM public."ActivityManage" m WHERE (m.activity_id,m.user_id)=(activity,c->>'actor'))
$$;

CREATE FUNCTION public.p1_activity_review(activity text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
  SELECT CASE WHEN public.p1_activity_actor(activity) IS NOT NULL THEN coalesce(
    (SELECT jsonb_build_object('closedAt',closed_at,'officialVersion',official_version,'semesterId',semester_id)
      FROM public."TrainingScoreActivityClosure" WHERE activity_id=activity),
    public.p1_activity_inventory(activity)) END
$$;

CREATE FUNCTION public.p1_close_activity(activity text, token text, reviewed jsonb, no_awards text[])
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE actor text; current_inventory jsonb; old public."TrainingScoreActivityClosure"%ROWTYPE;
  audit bigint; tick timestamptz; expected_no_awards text[];
BEGIN
  actor:=public.p1_activity_actor(activity);
  IF actor IS NULL OR public.phase_d_scoring_claims()->>'reviewToken' IS DISTINCT FROM token THEN
    RAISE EXCEPTION 'Activity scoring authority is unavailable' USING ERRCODE='42501';
  END IF;
  -- Match the application lock order even if the scoped function is called directly.
  PERFORM FROM public."Activity" WHERE activity_id=activity FOR UPDATE;
  IF NOT pg_try_advisory_xact_lock(20261222,20) THEN
    RAISE EXCEPTION 'Concurrent scoring change' USING ERRCODE='40001';
  END IF;
  SELECT * INTO old FROM public."TrainingScoreActivityClosure" WHERE activity_id=activity;
  IF FOUND THEN
    IF old.review_token=token AND old.closed_by=actor AND old.no_award_students=no_awards THEN RETURN old.closed_at; END IF;
    RAISE EXCEPTION 'Activity scoring is already closed' USING ERRCODE='23514',CONSTRAINT='p1_activity_closed';
  END IF;
  current_inventory:=public.p1_activity_inventory(activity);
  IF current_inventory IS NULL OR current_inventory IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'Review the current official scoring revision' USING ERRCODE='23514',CONSTRAINT='p1_closure_stale';
  END IF;
  tick:=clock_timestamp();
  SELECT coalesce(array_agg(s->>'studentId' ORDER BY (s->>'studentId') COLLATE "C"),ARRAY[]::text[])
    INTO expected_no_awards FROM jsonb_array_elements(current_inventory->'subjects') s
    WHERE coalesce(s#>>'{base,state}','')<>'effective' AND jsonb_array_length(s->'claims')=0
      AND NOT EXISTS (SELECT FROM jsonb_array_elements(s->'evidence') e
        WHERE e->>'status'='confirmed' AND e->>'lane'='reviewed_activity' AND e->>'points' IS NOT NULL);
  IF jsonb_array_length(current_inventory->'subjects')=0 OR expected_no_awards IS DISTINCT FROM no_awards
    OR EXISTS (SELECT FROM jsonb_array_elements(current_inventory->'subjects') s
      WHERE s->>'deadline' IS NULL OR (s->>'deadline')::timestamptz>tick OR (s->>'conflict')::boolean
        OR s#>>'{base,state}'='held'
        OR (current_inventory#>>'{binding,mode}'='required_numeric_base' AND s->>'participant' IS NOT NULL
          AND s->'base'='null'::jsonb AND jsonb_array_length(s->'claims')=0)
        OR EXISTS (SELECT FROM jsonb_array_elements(s->'requests') r WHERE (r->>'ready')::boolean IS NOT TRUE)
        OR EXISTS (SELECT FROM jsonb_array_elements(s->'evidence') e
          WHERE e->>'status' IS NULL OR e->>'status'='unknown' OR (e->>'reviewed')::boolean IS NOT TRUE)
    ) THEN RAISE EXCEPTION 'Activity scoring or feedback remains unresolved' USING ERRCODE='23514',CONSTRAINT='p1_closure_pending'; END IF;
  INSERT INTO public."AuditLog"(actor_user_id,entity_type,entity_id,action,reason,after_values)
  VALUES (actor,'TrainingScoreActivityClosure',activity,'training.activity.close','Manager confirmed all material outcomes',
    jsonb_build_object('officialVersion',current_inventory->'officialVersion','reviewToken',token,
      'semesterId',current_inventory->'semesterId','noAwardStudents',no_awards))
  RETURNING audit_id INTO audit;
  INSERT INTO public."TrainingScoreActivityClosure"(activity_id,semester_id,official_version,closed_by,closed_at,audit_id,review_token,inventory,no_award_students)
  VALUES (activity,(current_inventory->>'semesterId')::integer,(current_inventory->>'officialVersion')::integer,
    actor,tick,audit,token,current_inventory,no_awards);
  RETURN tick;
END
$$;

REVOKE ALL ON FUNCTION public.p1_feedback_deadline(text,integer,text),public.p1_legacy_appeal_targets(text),
  public.p1_request_effect(bigint),public.p1_requests(text,integer,text),public.p1_activity_students(text,integer),
  public.p1_activity_inventory(text),public.p1_activity_actor(text),public.p1_activity_review(text),
  public.p1_close_activity(text,text,jsonb,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.p1_activity_review(text),public.p1_close_activity(text,text,jsonb,text[]) TO app_runtime;

-- These two tables have no runtime DML grants. The single scoped pin routine
-- performs its own admission checks under the same exclusive barrier.
DROP TRIGGER d2b_writer_barrier ON public."TrainingScoreStudentTerm";
DROP TRIGGER d2b_writer_barrier ON public."TermSemesterMapping";

CREATE FUNCTION public.p1_candidates(after_student text, after_semester integer, batch integer, include_finalization boolean)
RETURNS TABLE(student text,semester integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
  SELECT r.student_user_id,r.semester_id FROM public."StudentSemesterFaculty" r
  JOIN public."Semester" s USING (semester_id)
  JOIN public."Student" st ON st.user_id=r.student_user_id
  LEFT JOIN public."TrainingScoreStudentTerm" t USING (student_user_id,semester_id)
  WHERE public.d2b_claim('lifecycle_scan') AND r.faculty_id IS NOT NULL
    AND (after_student IS NULL OR (r.student_user_id,r.semester_id)>(after_student,after_semester))
    AND (public.d2b_due(t.end_date)<=statement_timestamp() OR t.term_id IS NULL
      AND st.program_id IS NOT NULL AND st.faculty_id=r.faculty_id AND EXISTS (
        SELECT FROM public.d2b_mapping_candidates m JOIN public."Term" term USING (term_id)
        WHERE m.semester_id=r.semester_id AND term.end_date_confirmed
          AND term.start_date<=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          AND r.certified_at<(term.end_date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
    AND NOT EXISTS (SELECT FROM public."TrainingScoreResult" result
      WHERE (result.student_user_id,result.semester_id)=(r.student_user_id,r.semester_id)
        AND result.stage=CASE WHEN include_finalization THEN 'final' ELSE 'preliminary' END)
    AND (t.term_id IS NULL OR NOT EXISTS (SELECT FROM public."TrainingScoreResult" p
      WHERE (p.student_user_id,p.semester_id,p.stage)=(r.student_user_id,r.semester_id,'preliminary')
        AND p.feedback_until>statement_timestamp()))
  ORDER BY r.student_user_id,r.semester_id LIMIT least(greatest(coalesce(batch,0),0),50)
$$;

CREATE FUNCTION public.p1_term_context(student text, semester integer)
RETURNS TABLE(term integer,program text,faculty text,code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
  SELECT pinned.term_id,st.program_id::text,r.faculty_id,btrim(s.quarter_academic_year)
  FROM public."Student" st JOIN public."StudentSemesterFaculty" r ON r.student_user_id=st.user_id
  JOIN public."Semester" s USING (semester_id)
  LEFT JOIN public."TrainingScoreStudentTerm" pinned USING (student_user_id,semester_id)
  WHERE public.d2b_claim('lifecycle_subject',student,semester)
    AND (r.student_user_id,r.semester_id)=(student,semester) AND r.faculty_id IS NOT NULL
    AND (pinned.term_id IS NOT NULL OR r.faculty_id=st.faculty_id AND st.program_id IS NOT NULL)
$$;

CREATE FUNCTION public.p1_pin_term(student text, semester integer, target integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE resolved integer;
BEGIN
  IF NOT public.d2b_claim('lifecycle_subject',student,semester) OR NOT pg_try_advisory_xact_lock(20261222,20)
    THEN RETURN NULL; END IF;
  SELECT term INTO resolved FROM public.p1_term_context(student,semester);
  IF resolved IS NOT NULL THEN RETURN resolved; END IF;
  IF NOT EXISTS (SELECT FROM public."Term" t JOIN public.d2b_mapping_candidates m USING (term_id)
    WHERE (m.term_id,m.semester_id)=(target,semester) AND t.end_date_confirmed)
    OR public.d2b_reconcile_mapping(target)<>'mapped' THEN RETURN NULL; END IF;
  INSERT INTO public."TrainingScoreStudentTerm"
    (student_user_id,semester_id,term_id,faculty_id,academic_year,term_code,end_date,source)
  SELECT student,semester,t.term_id,r.faculty_id,y.code,t.code,t.end_date,
    jsonb_build_object('program',pc.program_id,'faculty',r.faculty_id,'programCalendar',pc.program_calendar_id,
      'programCalendarRevision',pc.version,'calendar',c.calendar_id,'calendarRevision',c.version,'yearRevision',y.version,
      'termRevision',t.version,'rosterRevision',r.revision,'rosterSource',r.source_ref)
  FROM public.p1_term_context(student,semester) ctx JOIN public."Term" t ON t.term_id=target
  JOIN public."TermSemesterMapping" m ON (m.term_id,m.semester_id)=(t.term_id,semester)
  JOIN public."TermCalendar" c USING (calendar_id) JOIN public."AcademicYear" y USING (academic_year_id)
  JOIN public."StudentSemesterFaculty" r ON (r.student_user_id,r.semester_id)=(student,semester)
  JOIN LATERAL (
    SELECT * FROM public."ProgramCalendar" pc WHERE pc.program_id::text=ctx.program AND pc.academic_year_id=c.academic_year_id
      AND (pc.faculty_id=ctx.faculty OR pc.faculty_id IS NULL) ORDER BY pc.faculty_id IS NULL LIMIT 1
  ) pc ON pc.calendar_id=c.calendar_id
  WHERE c.is_active AND t.end_date_confirmed
    AND t.start_date<=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND r.certified_at<(t.end_date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
  ON CONFLICT DO NOTHING RETURNING term_id INTO resolved;
  RETURN resolved;
END
$$;

CREATE FUNCTION public.p1_final_inventory(student text, semester integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH relevant AS (
    SELECT a.activity_id,c.official_version,c.audit_id,c.closed_at,c.inventory,a.status,b.mode,
      public.p1_feedback_deadline(student,semester,a.activity_id) AS deadline
    FROM public."Activity" a LEFT JOIN public."ActivityTrainingPolicy" b
      ON (b.activity_id,b.semester_id)=(a.activity_id,semester)
    LEFT JOIN public."TrainingScoreActivityClosure" c ON (c.activity_id,c.semester_id)=(a.activity_id,semester)
    WHERE a.scoring_semester_id=semester AND (
      a.status NOT IN ('draft','cancelled') AND EXISTS (
        SELECT FROM public."Registration" r WHERE r.activity_id=a.activity_id AND r.user_id=student AND r.status='confirmed')
          AND public.d2b_material_activity(a.activity_id,semester,student,b.mode)
      OR EXISTS (SELECT FROM public."TrainingEvidenceState" e WHERE (e.activity_id,e.semester_id,e.student_user_id)=(a.activity_id,semester,student))
      OR EXISTS (SELECT FROM public."TrainingPolicyEvidence" e WHERE (e.activity_id,e.semester_id,e.student_user_id)=(a.activity_id,semester,student))
      OR EXISTS (SELECT FROM public."ActivityScoreAwardClaim" c WHERE (c.activity_id,c.semester_id,c.student_id)=(a.activity_id,semester,student))
      OR EXISTS (SELECT FROM public."ActivityAwardCandidate" x JOIN public."TrainingScore" t USING (score_id)
        WHERE (x.activity_id,x.student_id,t.semester_id)=(a.activity_id,student,semester))
      OR EXISTS (SELECT FROM public."ManagedRequest" h WHERE (h.activity_id,h.owner_id,h.semester_id)=(a.activity_id,student,semester)
        AND h.status NOT IN ('rejected','withdrawn'))
    )
  )
  SELECT jsonb_build_object(
    'deadline',greatest(public.p1_feedback_deadline(student,semester),(SELECT max(deadline) FROM relevant)),
    'assessment',(SELECT to_jsonb(a) FROM public."TrainingAssessmentContext" a
      WHERE (a.student_user_id,a.semester_id)=(student,semester) AND isfinite(a.verified_at)),
    'requests',public.p1_requests(student,semester),
    'activities',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.activity_id,'officialVersion',r.official_version,
      'auditId',r.audit_id::text,'closedAt',r.closed_at,'ready',r.status='completed' AND r.deadline IS NOT NULL
        AND coalesce(r.inventory->'subjects' @> jsonb_build_array(jsonb_build_object('studentId',student)),false))
      ORDER BY r.activity_id),'[]') FROM relevant r)
  )
$$;

CREATE FUNCTION public.p1_ready_subject(student text, semester integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
  SELECT CASE WHEN public.d2b_claim('lifecycle_subject',student,semester)
    THEN CASE WHEN EXISTS (SELECT FROM public."TrainingScoreResult" result
      WHERE (result.student_user_id,result.semester_id,result.stage)=(student,semester,'final'))
      THEN '{"alreadyFinalized":true}'::jsonb
      ELSE public.p1_final_inventory(student,semester) END END
$$;

CREATE OR REPLACE FUNCTION public.d2b_final_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE inventory jsonb; tick timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(20261222,20);
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(NEW.student_user_id,NEW.semester_id)::text,20261222));
  tick:=clock_timestamp();
  inventory:=public.p1_final_inventory(NEW.student_user_id,NEW.semester_id);
  IF inventory->>'deadline' IS NULL OR (inventory->>'deadline')::timestamptz>tick
    OR NEW.feedback_until IS DISTINCT FROM (inventory->>'deadline')::timestamptz OR NEW.published_at>tick
    OR inventory->'assessment'='null'::jsonb
    OR EXISTS (SELECT FROM jsonb_array_elements(inventory->'requests') r WHERE (r->>'ready')::boolean IS NOT TRUE)
    OR EXISTS (SELECT FROM jsonb_array_elements(inventory->'activities') a WHERE (a->>'ready')::boolean IS NOT TRUE)
    OR NOT EXISTS (
      SELECT FROM public.d2b_valid_student_term context JOIN public."TrainingScoreResult" p USING (student_user_id,semester_id,term_id)
      JOIN public."SemesterTrainingPolicy" b USING (semester_id) JOIN public."TrainingPolicy" policy ON policy.policy_key=b.policy_key
      WHERE (context.student_user_id,context.semester_id,context.term_id,p.stage)=
        (NEW.student_user_id,NEW.semester_id,NEW.term_id,'preliminary')
        AND public.d2b_due(context.end_date)<=tick
        AND (p.policy_key,p.policy_revision,p.policy_digest)=(NEW.policy_key,NEW.policy_revision,NEW.policy_digest)
        AND (b.policy_key,b.interpretation_revision,policy.publication_receipt->>'packageDigest')=
          (NEW.policy_key,NEW.policy_revision,NEW.policy_digest)
    ) THEN RAISE EXCEPTION 'Training score outcomes or feedback remain unresolved'
      USING ERRCODE='23514',CONSTRAINT='d2b_final_unresolved'; END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.p1_publish_final(student text, semester integer, digest text,
  score jsonb, items jsonb, reviewed jsonb, evaluation text, sources jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE inventory jsonb; tick timestamptz; notice bigint;
BEGIN
  IF NOT public.d2b_claim('lifecycle_finalize',student,semester) THEN
    RAISE EXCEPTION 'Missing training lifecycle subject scope' USING ERRCODE='42501';
  END IF;
  IF NOT pg_try_advisory_xact_lock(20261222,20) OR evaluation IS NULL OR jsonb_typeof(sources) IS DISTINCT FROM 'array'
    THEN RETURN false; END IF;
  IF EXISTS (SELECT FROM public."TrainingScoreResult" p WHERE (p.student_user_id,p.semester_id,p.stage)=(student,semester,'final'))
    THEN RETURN false; END IF;
  inventory:=public.p1_final_inventory(student,semester);
  tick:=clock_timestamp();
  IF inventory IS DISTINCT FROM reviewed OR inventory->>'deadline' IS NULL OR (inventory->>'deadline')::timestamptz>tick
    OR score->>'status' NOT IN ('available','not_assessed') THEN RETURN false; END IF;
  INSERT INTO public."TrainingScoreResult"(student_user_id,semester_id,term_id,stage,policy_key,policy_revision,policy_digest,
    published_at,feedback_until,summary,contributions,provenance)
  SELECT student,semester,p.term_id,'final',p.policy_key,p.policy_revision,digest,
    tick,(inventory->>'deadline')::timestamptz,score,items,
    inventory||jsonb_build_object('producer','training_score_lifecycle','preliminaryPublishedAt',p.published_at,
      'ordinaryFeedbackUntil',p.feedback_until,'calendar',context.source,'evaluationRevision',evaluation,'sources',sources)
  FROM public."TrainingScoreResult" p JOIN public."TrainingScoreStudentTerm" context USING (student_user_id,semester_id,term_id)
  WHERE (p.student_user_id,p.semester_id,p.stage,p.policy_digest)=(student,semester,'preliminary',digest);
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public."Notification"(recipient_user_id,event_key,type,message,created_at)
  VALUES (student,'training-score-final:'||semester,'training_score_final','Điểm rèn luyện chính thức đã được công bố.',tick)
  RETURNING notification_id INTO notice;
  INSERT INTO public."NotificationDelivery"(notification_id,channel) VALUES (notice,'email');
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION public.p1_candidates(text,integer,integer,boolean),public.p1_term_context(text,integer),
  public.p1_pin_term(text,integer,integer),public.p1_final_inventory(text,integer),public.p1_ready_subject(text,integer),
  public.p1_publish_final(text,integer,text,jsonb,jsonb,jsonb,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.p1_candidates(text,integer,integer,boolean),public.p1_term_context(text,integer),
  public.p1_pin_term(text,integer,integer),public.p1_ready_subject(text,integer),
  public.p1_publish_final(text,integer,text,jsonb,jsonb,jsonb,text,jsonb) TO app_runtime;

CREATE OR REPLACE FUNCTION public.d2b_writer_barrier() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF session_user='app_runtime' THEN
    IF public.phase_d_scoring_claims()->>'operation'
      IN ('lifecycle_scan','lifecycle_subject','lifecycle_finalize','activity_closure') THEN
      RAISE EXCEPTION 'Lifecycle scope cannot modify scoring sources' USING ERRCODE='42501';
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(20261222,20);
  RETURN NULL;
END
$$;

CREATE FUNCTION public.p1_assert_activity_mutable(activity text, student text DEFAULT NULL, material boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT FROM public."TrainingScoreActivityClosure" c WHERE c.activity_id=activity
    AND (material OR c.inventory->'subjects' @> jsonb_build_array(jsonb_build_object('studentId',student)))) THEN
    RAISE EXCEPTION 'Activity scoring is closed' USING ERRCODE='23514',CONSTRAINT='p1_activity_closed';
  END IF;
END
$$;

CREATE FUNCTION public.p1_assert_cross_term(student text, semester integer, activity text, rule text, ref text, proof jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE prior integer; occurrence text; kind text; achievement text;
BEGIN
  occurrence:=coalesce(proof#>>'{unit,occurrenceRef}',ref);
  kind:=proof#>>'{unit,occurrenceKind}';
  achievement:=proof->>'achievementRef';
  IF student IS NULL OR semester IS NULL OR num_nonnulls(activity,occurrence,achievement)=0 THEN RETURN; END IF;
  FOR prior IN SELECT DISTINCT p.semester_id FROM public."TrainingScoreResult" p
    JOIN public."TrainingPolicy" policy USING (policy_key)
    LEFT JOIN public."TrainingPolicyRule" cap ON cap.policy_key=p.policy_key AND cap.rule_key=rule
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(p.provenance->'sources','[]')) source
    WHERE p.student_user_id=student AND p.semester_id<>semester AND p.stage='final' AND (
      activity=source->>'activityId' AND source->>'lane'='base_activity' AND proof->>'lane'='base_activity'
      OR ((occurrence=source->>'occurrenceRef' AND (kind IS NULL OR kind=source->>'occurrenceKind')
          OR achievement=source->>'achievementRef') AND (
        cap.rule_key IS NULL OR source->>'groupKey'=cap.metadata#>>'{scoring,group}'
        OR EXISTS (SELECT FROM jsonb_array_elements(coalesce(policy.definition->'relationships','[]')) relation
          WHERE (relation->>'sourceGroup',relation->>'targetGroup') IN (
            (source->>'groupKey',cap.metadata#>>'{scoring,group}'),(cap.metadata#>>'{scoring,group}',source->>'groupKey')))
      ))
    ) ORDER BY p.semester_id LOOP
    PERFORM public.d2b_assert_mutable(student,prior);
  END LOOP;
END
$$;

-- Follow the same committed identities used by the declarative score reader.
-- Native and Recognition writers attach these after inserting TrainingScore.
CREATE FUNCTION public.p1_assert_legacy_score_mutable(score bigint)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE source record;
BEGIN
  SELECT t.semester_id AS semester,coalesce(r.user_id,n.student_user_id) AS student,r.activity_id AS activity,
    coalesce(m.rule_key,ent.rule_key) AS rule,ent.occurrence_ref AS occurrence_ref,
    CASE WHEN h.kind IS NOT NULL AND (c.origin='internal_appeal'
        OR (ent.student_id,ent.occurrence_ref,ent.entitlement_ref)=
          (n.student_user_id,d.basis->>'occurrenceRef',d.basis->>'entitlementRef'))
      THEN d.basis->'policyProof'
      WHEN c.origin='participation' AND m.score_id IS NOT NULL THEN e.entry->'policyProof' END AS proof
  INTO source
  FROM public."TrainingScore" t
  LEFT JOIN public."Participation" p USING (participation_id)
  LEFT JOIN public."Registration" r USING (registration_id)
  LEFT JOIN public."Recognition" n ON n.recognition_id=t.recognition_id
  LEFT JOIN public."ActivityScoreAwardClaim" c ON c.score_id=t.score_id AND c.state='claimed'
    AND (c.student_id,c.activity_id,c.semester_id)=(r.user_id,r.activity_id,t.semester_id)
  LEFT JOIN public."TrainingScoreRuleLink" m ON m.score_id=t.score_id AND (m.activity_id,m.semester_id)=(c.activity_id,c.semester_id)
  LEFT JOIN public."RecognitionEntitlement" ent ON ent.score_id=t.score_id
  LEFT JOIN public."ManagedRequestDecision" d ON d.effect_ref=CASE WHEN n.recognition_id IS NOT NULL
    THEN 'recognition:'||n.recognition_id::text ELSE 'activity-base:'||t.score_id::text END
    AND d.outcome='approved' AND d.reviewer_id=t.awarded_by_user_id AND d.basis->>'scoreId'=t.score_id::text
  LEFT JOIN public."ManagedRequest" h ON h.request_id=d.request_id AND h.status='approved'
    AND h.current_revision=d.revision AND (h.owner_id,h.semester_id)=(coalesce(r.user_id,n.student_user_id),t.semester_id)
    AND h.activity_id IS NOT DISTINCT FROM c.activity_id
  LEFT JOIN public."ParticipationListVersion" v ON (v.activity_id,v.scoring_semester_id,v.confirmed_at)=
    (c.activity_id,c.semester_id,t.awarded_at)
  LEFT JOIN LATERAL (
    SELECT entry FROM jsonb_array_elements(v.snapshot->'confirmation'->'baseScores') entry
    WHERE entry->>'studentId'=r.user_id AND entry->>'ruleKey'=m.rule_key AND entry->>'state'='effective'
    LIMIT 1
  ) base ON true
  LEFT JOIN public."TrainingEvidenceState" s ON s.record_id::text=base.entry->>'recordId'
    AND (s.student_user_id,s.semester_id,s.activity_id)=(r.user_id,t.semester_id,r.activity_id)
  LEFT JOIN public."TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision::text=base.entry->>'eventRevision'
    AND e.effect_status='confirmed'
  WHERE t.score_id=score;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM public."TrainingScoreResult" result
    WHERE result.student_user_id=source.student AND result.semester_id<>source.semester AND result.stage='final') THEN RETURN; END IF;
  -- Do not guess historical identity from dates, display names, or criterion IDs.
  IF (source.proof->>'studentId',source.proof->>'semesterId',source.proof->>'ruleKey') IS DISTINCT FROM
    (source.student,source.semester::text,source.rule)
    OR (source.proof->>'activityId') IS DISTINCT FROM source.activity
    OR (source.proof->'unit'->>'kind' IN ('semester','occurrence')) IS NOT TRUE THEN
    RAISE EXCEPTION 'Legacy score requires verified identity across finalized semesters'
      USING ERRCODE='23514',CONSTRAINT='d2b_score_final';
  END IF;
  PERFORM public.p1_assert_cross_term(source.student,source.semester,source.activity,source.rule,source.occurrence_ref,source.proof);
END
$$;

CREATE FUNCTION public.p1_legacy_score_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(NEW)=to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF TG_OP<>'INSERT' AND TG_WHEN='BEFORE' THEN PERFORM public.p1_assert_legacy_score_mutable(OLD.score_id); END IF;
  IF TG_OP<>'DELETE' AND (TG_WHEN='AFTER' OR TG_TABLE_NAME<>'TrainingScore') THEN
    PERFORM public.p1_assert_legacy_score_mutable(NEW.score_id);
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER p1_legacy_score_previous BEFORE UPDATE OR DELETE ON public."TrainingScore"
  FOR EACH ROW EXECUTE FUNCTION public.p1_legacy_score_guard();
CREATE CONSTRAINT TRIGGER p1_legacy_score_effect AFTER INSERT OR UPDATE ON public."TrainingScore"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.p1_legacy_score_guard();
CREATE TRIGGER p1_legacy_score_identity BEFORE INSERT OR UPDATE OR DELETE ON public."ScoreChange"
  FOR EACH ROW EXECUTE FUNCTION public.p1_legacy_score_guard();
CREATE TRIGGER p1_legacy_score_identity BEFORE INSERT OR UPDATE OR DELETE ON public."ScoreAdjustment"
  FOR EACH ROW EXECUTE FUNCTION public.p1_legacy_score_guard();

-- Additional linked writes use the same statement barrier and subject lock
-- as v20. Examining both row identities protects moves as well as inserts.
CREATE FUNCTION public.p1_linked_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE item jsonb; activity text; student text; semester integer; material boolean; aid bigint; ref text; rule text; proof jsonb;
BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(NEW)=to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='Registration' AND TG_OP='UPDATE' THEN
    IF (NEW.activity_id,NEW.user_id,NEW.status,NEW.confirmed_at) IS NOT DISTINCT FROM
      (OLD.activity_id,OLD.user_id,OLD.status,OLD.confirmed_at) THEN RETURN NEW; END IF;
  END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(jsonb_build_array(
    CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END))
    WHERE value<>'null'::jsonb ORDER BY value LOOP
    activity:=item->>'activity_id'; student:=NULL; semester:=NULL; material:=true;
    ref:=NULL; rule:=NULL; proof:=NULL;
    IF TG_TABLE_NAME IN ('TrainingPolicyEvidence','TrainingEvidenceState','ActivityScoreAwardClaim') THEN
      student:=coalesce(item->>'student_user_id',item->>'student_id'); semester:=(item->>'semester_id')::integer;
      IF TG_TABLE_NAME='TrainingPolicyEvidence' THEN
        ref:=item->>'occurrence_key'; rule:=item->>'rule_key';
      END IF;
    ELSIF TG_TABLE_NAME IN ('TrainingEvidenceEvent','TrainingEvidenceReview') THEN
      -- Draft/replay bookkeeping has no effective award. Committed review lineage does.
      IF TG_TABLE_NAME='TrainingEvidenceReview' THEN
        IF item->'receipt'='null'::jsonb THEN CONTINUE; END IF;
        FOR student,semester IN SELECT DISTINCT s.student_user_id,s.semester_id FROM public."TrainingEvidenceState" s
          JOIN public."TrainingEvidenceEvent" e USING (record_id)
          WHERE e.review_id=(item->>'review_id')::uuid ORDER BY 1,2 LOOP
          PERFORM public.d2b_assert_mutable(student,semester);
        END LOOP;
      ELSE
        SELECT e.activity_id,e.student_user_id,e.semester_id,e.occurrence_ref INTO activity,student,semester,ref
        FROM public."TrainingEvidenceState" e WHERE e.record_id=(item->>'record_id')::uuid;
        proof:=item#>'{entry,policyProof}';
        rule:=coalesce(proof->>'ruleKey',item->>'rule_key');
      END IF;
    ELSIF TG_TABLE_NAME IN ('ManagedRequest','ManagedRequestRevision','ManagedRequestDecision','ManagedRequestAssignment',
      'ManagedRequestEvidence','ManagedRequestEvidencePayload','ManagedRequestRevisionEvidence','RequestInformationPrompt') THEN
      IF TG_TABLE_NAME='ManagedRequest' THEN
        student:=item->>'owner_id'; semester:=(item->>'semester_id')::integer;
      ELSE
        SELECT h.owner_id,h.semester_id,h.activity_id INTO student,semester,activity FROM public."ManagedRequest" h
        WHERE h.request_id=coalesce((item->>'request_id')::bigint,(SELECT e.request_id FROM public."ManagedRequestEvidence" e
          WHERE e.evidence_id=(item->>'evidence_id')::bigint));
      END IF;
    ELSIF TG_TABLE_NAME IN ('Registration','Participation','RegistrationSession','Attendance','AttendanceListMember') THEN
      IF TG_TABLE_NAME='Registration' THEN
        IF item->>'status'<>'confirmed' THEN CONTINUE; END IF;
        student:=item->>'user_id';
      ELSE
        SELECT r.user_id,r.activity_id INTO student,activity FROM public."Registration" r
        WHERE r.registration_id=(item->>'registration_id')::bigint AND r.status='confirmed';
      END IF;
      SELECT a.scoring_semester_id,public.d2b_material_activity(a.activity_id,a.scoring_semester_id,student,b.mode)
        INTO semester,material FROM public."Activity" a LEFT JOIN public."ActivityTrainingPolicy" b
        ON (a.activity_id,a.scoring_semester_id)=(b.activity_id,b.semester_id) WHERE a.activity_id=activity;
      IF NOT coalesce(material,false) AND NOT EXISTS (
        SELECT FROM public."TrainingScoreActivityClosure" c WHERE c.activity_id=activity
          AND c.inventory->'subjects' @> jsonb_build_array(jsonb_build_object('studentId',student))) THEN CONTINUE; END IF;
    ELSIF TG_TABLE_NAME IN ('Appeal','AppealEvidence','RecognitionRequestDetail','Recognition') THEN
      aid:=(item->>'appeal_id')::bigint;
      IF TG_TABLE_NAME='Appeal' THEN
        student:=item->>'submitted_by_user_id';
        SELECT coalesce(item->>'activity_id',r.activity_id,sr.activity_id),coalesce(t.semester_id,a.scoring_semester_id)
          INTO activity,semester FROM (SELECT 1) anchor
          LEFT JOIN public."Registration" r ON r.registration_id=(item->>'registration_id')::bigint
          LEFT JOIN public."TrainingScore" t ON t.score_id=(item->>'score_id')::bigint
          LEFT JOIN public."Participation" p USING (participation_id)
          LEFT JOIN public."Registration" sr ON sr.registration_id=p.registration_id
          LEFT JOIN public."Activity" a ON a.activity_id=coalesce(item->>'activity_id',r.activity_id,sr.activity_id);
      ELSE
        SELECT ap.submitted_by_user_id,l.activity,l.semester INTO student,activity,semester
        FROM public."Appeal" ap LEFT JOIN LATERAL public.p1_legacy_appeal_targets(ap.submitted_by_user_id) l ON l.id=ap.appeal_id
        WHERE ap.appeal_id=aid;
      END IF;
      IF semester IS NULL THEN
        SELECT l.activity,l.semester INTO activity,semester FROM public.p1_legacy_appeal_targets(student) l WHERE l.id=aid;
      END IF;
      semester:=coalesce(semester,(item->>'target_semester_id')::integer,(item->>'semester_id')::integer);
    ELSE
      IF TG_TABLE_NAME='TrainingScore' THEN
        SELECT r.user_id,r.activity_id INTO student,activity FROM public."Participation" p
          JOIN public."Registration" r USING (registration_id) WHERE p.participation_id=(item->>'participation_id')::bigint;
        semester:=(item->>'semester_id')::integer;
      ELSE
        SELECT coalesce(r.user_id,n.student_user_id),r.activity_id,t.semester_id INTO student,activity,semester
        FROM public."TrainingScore" t LEFT JOIN public."Participation" p USING (participation_id)
        LEFT JOIN public."Registration" r USING (registration_id) LEFT JOIN public."Recognition" n USING (recognition_id)
        WHERE t.score_id=(item->>'score_id')::bigint;
        IF TG_TABLE_NAME='RecognitionEntitlement' THEN
          ref:=item->>'occurrence_ref'; rule:=item->>'rule_key';
        END IF;
      END IF;
    END IF;
    PERFORM public.p1_assert_cross_term(student,semester,activity,rule,ref,proof);
    PERFORM public.p1_assert_activity_mutable(activity,student,coalesce(material,false));
    -- Existing guards cover the direct and legacy targets as well. This
    -- catches the extra linked Request and evidence lanes under the same key.
    PERFORM public.d2b_assert_mutable(student,semester);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

DO $link_guards$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['Registration','Participation','RegistrationSession','Attendance','AttendanceListMember',
    'ManagedRequest','ManagedRequestAssignment','ManagedRequestDecision','ManagedRequestRevision','ManagedRequestEvidence',
    'ManagedRequestEvidencePayload','ManagedRequestRevisionEvidence','RequestInformationPrompt','TrainingEvidenceReview',
    'TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence','ActivityScoreAwardClaim','Appeal','AppealEvidence',
    'Recognition','RecognitionRequestDetail','RecognitionEntitlement','TrainingScore','TrainingScoreRuleLink','ScoreChange','ScoreAdjustment'] LOOP
    EXECUTE format('CREATE TRIGGER p1_linked_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.p1_linked_guard()',relation);
  END LOOP;
END
$link_guards$;
CREATE TRIGGER d2b_writer_barrier BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."AppealEvidence"
  FOR EACH STATEMENT EXECUTE FUNCTION public.d2b_writer_barrier();

CREATE FUNCTION public.p1_legacy_target_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE target record;
BEGIN
  SELECT * INTO target FROM public.p1_legacy_appeal_targets(NEW.submitted_by_user_id) l WHERE l.id=NEW.appeal_id;
  IF FOUND AND target.semester IS NULL AND target.status NOT IN ('rejected','withdrawn') THEN
    IF EXISTS (SELECT FROM public."TrainingScoreResult" r WHERE r.student_user_id=NEW.submitted_by_user_id AND r.stage='final')
      OR EXISTS (SELECT FROM public."TrainingScoreActivityClosure" c WHERE c.inventory->'subjects' @>
        jsonb_build_array(jsonb_build_object('studentId',NEW.submitted_by_user_id))) THEN
      RAISE EXCEPTION 'Legacy Appeal requires a verified scoring target' USING ERRCODE='23514',CONSTRAINT='d2b_score_final';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER p1_legacy_target_guard AFTER INSERT OR UPDATE ON public."Appeal"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.p1_legacy_target_guard();

-- Replace the v20 Activity guard so the official result comparison ignores
-- names and display metadata, and checks affected historical award recipients.
CREATE OR REPLACE FUNCTION public.d2b_activity_writer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE item jsonb; affected record; previous jsonb; target text; term integer; mode text;
BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(NEW)=to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='Activity' AND TG_OP='UPDATE' AND
    (to_jsonb(NEW)-ARRAY['title','description','eligibility_notes','capacity','version','updated_at','updated_by']) =
    (to_jsonb(OLD)-ARRAY['title','description','eligibility_notes','capacity','version','updated_at','updated_by']) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='ActivitySchedule' AND TG_OP='UPDATE' AND
    (to_jsonb(NEW)-ARRAY['location','access_link','access_mode','capacity']) =
    (to_jsonb(OLD)-ARRAY['location','access_link','access_mode','capacity']) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='AttendanceList' AND TG_OP='UPDATE' THEN
    IF (NEW.schedule_id,NEW.activity_id,NEW.is_saved) IS NOT DISTINCT FROM (OLD.schedule_id,OLD.activity_id,OLD.is_saved)
      THEN RETURN NEW; END IF;
  END IF;
  IF TG_TABLE_NAME='ParticipationListVersion' AND TG_OP='INSERT' THEN
    SELECT snapshot INTO previous FROM public."ParticipationListVersion"
    WHERE (activity_id,version)=(NEW.activity_id,NEW.version-1);
  END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(jsonb_build_array(
    CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END))
    WHERE value<>'null'::jsonb ORDER BY value LOOP
    target:=item->>'activity_id';
    SELECT coalesce((item->>'scoring_semester_id')::integer,
        CASE WHEN TG_TABLE_NAME='ActivityTrainingPolicy' THEN (item->>'semester_id')::integer END,a.scoring_semester_id)
      INTO term FROM public."Activity" a WHERE a.activity_id=target;
    SELECT coalesce(item->>'mode',b.mode) INTO mode FROM (SELECT 1) x
      LEFT JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id)=(target,term);
    IF TG_TABLE_NAME<>'ParticipationListVersion' THEN
      PERFORM public.p1_assert_activity_mutable(target);
    END IF;
    FOR affected IN SELECT s.student FROM public.p1_activity_students(target,term) s
      WHERE public.d2b_material_activity(target,term,s.student,mode)
        OR EXISTS (SELECT FROM public."ActivityAwardCandidate" x WHERE (x.activity_id,x.student_id)=(target,s.student))
        OR EXISTS (SELECT FROM public."TrainingScoreActivityClosure" c WHERE c.activity_id=target
          AND c.inventory->'subjects' @> jsonb_build_array(jsonb_build_object('studentId',s.student)))
      ORDER BY s.student LOOP
      IF TG_TABLE_NAME='ParticipationListVersion' AND previous IS NOT NULL
        AND (SELECT jsonb_agg(jsonb_build_array(p->'sessionId',p->'startsAt',p->'endsAt') ORDER BY p->>'sessionId')
          FROM jsonb_array_elements(item->'snapshot'->'sessions') p) IS NOT DISTINCT FROM
        (SELECT jsonb_agg(jsonb_build_array(p->'sessionId',p->'startsAt',p->'endsAt') ORDER BY p->>'sessionId')
          FROM jsonb_array_elements(previous->'sessions') p)
        AND (SELECT p #- '{student,studentName}' FROM jsonb_array_elements(item->'snapshot'->'participants') p
          WHERE p->'student'->>'studentNumber'=affected.student LIMIT 1) IS NOT DISTINCT FROM
        (SELECT p #- '{student,studentName}' FROM jsonb_array_elements(previous->'participants') p
          WHERE p->'student'->>'studentNumber'=affected.student LIMIT 1)
        AND (SELECT p FROM jsonb_array_elements(item->'snapshot'->'confirmation'->'baseScores') p
          WHERE p->>'studentId'=affected.student LIMIT 1) IS NOT DISTINCT FROM
        (SELECT p FROM jsonb_array_elements(previous->'confirmation'->'baseScores') p
          WHERE p->>'studentId'=affected.student LIMIT 1) THEN CONTINUE; END IF;
      PERFORM public.p1_assert_activity_mutable(target,affected.student,mode IS DISTINCT FROM 'participation_only');
      PERFORM public.d2b_assert_mutable(affected.student,term);
    END LOOP;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.p1_authority_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
DECLARE item jsonb; affected record; keys text[];
BEGIN
  keys:=CASE TG_TABLE_NAME
    WHEN 'Semester' THEN ARRAY['semester_id','quarter_academic_year','starts_at','ends_at']
    WHEN 'Term' THEN ARRAY['term_id','calendar_id','code','type','start_date','end_date','end_date_confirmed','conduct_evaluated']
    WHEN 'TermCalendar' THEN ARRAY['calendar_id','academic_year_id','is_active']
    WHEN 'AcademicYear' THEN ARRAY['academic_year_id','code','start_date','end_date']
    WHEN 'ScoreCriterion' THEN ARRAY['criterion_id','is_active','min_points','max_points']
    ELSE ARRAY[]::text[] END;
  IF TG_OP='UPDATE' AND cardinality(keys)>0 AND NOT EXISTS (
    SELECT FROM unnest(keys) key WHERE to_jsonb(NEW)->key IS DISTINCT FROM to_jsonb(OLD)->key) THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND to_jsonb(NEW)=to_jsonb(OLD) THEN RETURN NEW; END IF;
  FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(jsonb_build_array(
    CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END))
    WHERE value<>'null'::jsonb ORDER BY value LOOP
    FOR affected IN
      SELECT p.student_user_id,p.semester_id FROM public."TrainingScoreResult" p
      JOIN public."TrainingScoreStudentTerm" x USING (student_user_id,semester_id,term_id)
      JOIN public."Term" t USING (term_id) JOIN public."TermCalendar" c USING (calendar_id)
      WHERE p.stage='final' AND CASE TG_TABLE_NAME
        WHEN 'Semester' THEN p.semester_id=(item->>'semester_id')::integer
          OR btrim(item->>'quarter_academic_year')=right(x.term_code,1)||left(x.academic_year,4)
        WHEN 'Term' THEN t.term_id=(item->>'term_id')::integer
        WHEN 'TermCalendar' THEN c.calendar_id=(item->>'calendar_id')::integer
        WHEN 'AcademicYear' THEN c.academic_year_id=(item->>'academic_year_id')::integer
        WHEN 'SemesterTrainingPolicy' THEN p.semester_id=(item->>'semester_id')::integer
        WHEN 'ScoringPolicyVersion' THEN EXISTS (SELECT FROM public."TrainingScore" s
          LEFT JOIN public."Participation" pp USING (participation_id) LEFT JOIN public."Registration" r USING (registration_id)
          LEFT JOIN public."Recognition" n USING (recognition_id)
          WHERE s.semester_id=p.semester_id AND coalesce(r.user_id,n.student_user_id)=p.student_user_id
            AND s.policy_version_id=(item->>'policy_version_id')::bigint)
        WHEN 'ScoreCriterion' THEN EXISTS (SELECT FROM public."TrainingScore" s
          LEFT JOIN public."Participation" pp USING (participation_id) LEFT JOIN public."Registration" r USING (registration_id)
          LEFT JOIN public."Recognition" n USING (recognition_id)
          WHERE s.semester_id=p.semester_id AND coalesce(r.user_id,n.student_user_id)=p.student_user_id
            AND s.criterion_id=(item->>'criterion_id')::bigint)
        ELSE false END
      ORDER BY p.student_user_id,p.semester_id LOOP
      PERFORM public.d2b_assert_mutable(affected.student_user_id,affected.semester_id);
    END LOOP;
    FOR affected IN SELECT b.activity_id FROM public."ActivityTrainingPolicy" b
      JOIN public."TrainingScoreActivityClosure" c USING (activity_id)
      WHERE CASE TG_TABLE_NAME
        WHEN 'Semester' THEN c.semester_id=(item->>'semester_id')::integer
        WHEN 'SemesterTrainingPolicy' THEN c.semester_id=(item->>'semester_id')::integer
        WHEN 'ScoreCriterion' THEN b.criterion_id=(item->>'criterion_id')::bigint
        WHEN 'ScoringPolicyVersion' THEN b.policy_version_id=(item->>'policy_version_id')::bigint ELSE false END
      ORDER BY b.activity_id LOOP
      PERFORM public.p1_assert_activity_mutable(affected.activity_id);
    END LOOP;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
DO $authority_guards$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['Semester','Term','TermCalendar','AcademicYear','SemesterTrainingPolicy','ScoreCriterion','ScoringPolicyVersion'] LOOP
    EXECUTE format('CREATE TRIGGER p1_authority_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.p1_authority_guard()',relation);
  END LOOP;
END
$authority_guards$;

CREATE FUNCTION public.p1_truncate_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
BEGIN
  IF EXISTS (SELECT FROM public."TrainingScoreActivityClosure") OR EXISTS (SELECT FROM public."TrainingScoreResult" WHERE stage='final') THEN
    RAISE EXCEPTION 'Scoring source history cannot be truncated' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END
$$;
DO $truncate_guards$
DECLARE source record;
BEGIN
  FOR source IN SELECT tgrelid::regclass AS relation FROM pg_trigger WHERE tgname='d2b_writer_barrier' LOOP
    EXECUTE format('CREATE TRIGGER p1_truncate_guard BEFORE TRUNCATE ON %s
      FOR EACH STATEMENT EXECUTE FUNCTION public.p1_truncate_guard()',source.relation);
  END LOOP;
END
$truncate_guards$;

REVOKE ALL ON FUNCTION public.p1_assert_activity_mutable(text,text,boolean),
  public.p1_assert_cross_term(text,integer,text,text,text,jsonb),public.p1_assert_legacy_score_mutable(bigint),
  public.p1_legacy_score_guard(),public.p1_linked_guard(),
  public.p1_legacy_target_guard(),public.p1_authority_guard(),public.p1_truncate_guard() FROM PUBLIC;
REVOKE ALL ON public."TrainingScoreActivityClosure" FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.p1_feedback_deadline(text,integer,text),public.p1_legacy_appeal_targets(text),
  public.p1_request_effect(bigint),public.p1_requests(text,integer,text),public.p1_activity_students(text,integer),
  public.p1_activity_inventory(text),public.p1_activity_actor(text),public.p1_activity_review(text),
  public.p1_close_activity(text,text,jsonb,text[]) FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.p1_candidates(text,integer,integer,boolean),public.p1_term_context(text,integer),
  public.p1_pin_term(text,integer,integer),public.p1_final_inventory(text,integer),public.p1_ready_subject(text,integer),
  public.p1_publish_final(text,integer,text,jsonb,jsonb,jsonb,text,jsonb) FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.p1_assert_activity_mutable(text,text,boolean),
  public.p1_assert_cross_term(text,integer,text,text,text,jsonb),public.p1_assert_legacy_score_mutable(bigint),
  public.p1_legacy_score_guard(),public.p1_linked_guard(),
  public.p1_legacy_target_guard(),public.p1_authority_guard(),public.p1_truncate_guard() FROM anon, authenticated, service_role;

INSERT INTO public.schema_migrations(name) VALUES ('053_complete_training_score_lifecycle');
COMMIT;
