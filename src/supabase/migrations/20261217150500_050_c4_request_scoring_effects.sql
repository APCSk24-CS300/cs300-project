BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- The published 2.2 Activity is the sole carrier of the semester entitlement.
CREATE UNIQUE INDEX activity_course_feedback_semester ON public."ActivityTrainingPolicy" (semester_id)
  WHERE mode='required_numeric_base' AND base_rule_key='2.2.course-feedback'
    AND interpretation_revision='training-policy-declarative-1';

CREATE POLICY declarative_assessment_context_read ON public."TrainingAssessmentContext" FOR SELECT TO app_runtime USING (
  public.phase_d_assessment_write_scope(student_user_id,semester_id,NULL) OR EXISTS (
    SELECT FROM (SELECT public.phase_d_scoring_claims() AS claim) signed
    WHERE signed.claim->>'student'="TrainingAssessmentContext".student_user_id
      AND signed.claim->>'semester'="TrainingAssessmentContext".semester_id::text
      AND (signed.claim->>'operation'='student_subject' AND signed.claim->>'actor'=signed.claim->>'student'
        OR signed.claim->>'operation' IN ('request_read','request_approve') AND EXISTS (
          SELECT FROM public."ManagedRequest" h JOIN public."ManagedRequestAssignment" a USING (request_id)
          WHERE h.request_id::text=signed.claim->>'request' AND h.kind='non_activity_score_appeal' AND h.policy_subject='assessment-context'
            AND h.owner_id=signed.claim->>'student' AND h.semester_id::text=signed.claim->>'semester' AND h.current_revision::text=signed.claim->>'revision'
            AND a.assignment_id::text=signed.claim->>'assignment' AND a.manager_id=signed.claim->>'actor'
            AND public.phase_d_live_manager(a.manager_id,'appeal.review') AND public.phase_d_live_manager(a.manager_id,'score.submit')
            AND (a.ended_at IS NULL AND h.version::text=signed.claim->>'version'
              OR signed.claim->>'operation'='request_approve' AND a.end_reason='decision' AND (h.version-1)::text=signed.claim->>'version')
        ))
  )
);

-- A direct UC-22 occurrence uses the existing review and certified faculty authority.
-- Request-origin writes continue to use the exact signed Request policies.
CREATE FUNCTION public.declarative_faculty_occurrence_review(
  student text, semester integer, policy text, evaluator text, group_key text, occurrence text,
  expected_review uuid DEFAULT NULL, reviewer text DEFAULT NULL, initial boolean DEFAULT false
) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM (SELECT public.phase_d_scoring_claims() AS claim) signed
    JOIN LATERAL public.certified_faculty_for(ARRAY[student],semester) fact ON true
    JOIN LATERAL public.manager_faculty_for(claim->>'actor') authority
      ON authority.active AND authority.faculty_id=fact.faculty_id
    JOIN public."TrainingEvidenceReview" r ON r.actor_user_id=claim->>'actor' AND r.faculty_id=fact.faculty_id
    JOIN public."SemesterTrainingPolicy" b ON (b.semester_id,b.policy_key,b.interpretation_revision)=
      (r.semester_id,r.policy_key,r.interpretation_revision)
    CROSS JOIN LATERAL jsonb_array_elements(r.reviewed_rows) selected
    WHERE occurrence IS NOT NULL AND claim->>'operation'='staff_scoring' AND claim->'students' ? student
      AND public.phase_d_live_manager(r.actor_user_id,'score.submit')
      AND (r.semester_id,r.policy_key,r.interpretation_revision)=(semester,policy,evaluator)
      AND r.activity_id IS NULL AND r.receipt IS NULL AND r.expires_at>statement_timestamp()
      AND NOT coalesce((r.reviewed_rows->0->>'cancelled')::boolean,false)
      AND (expected_review IS NULL OR (r.review_id,r.actor_user_id)=(expected_review,reviewer))
      AND selected->'policyProof'->>'lane'='non_activity'
      AND selected->'policyProof'->'review'->>'authority'='manager_review'
      AND selected->'row'->>'studentId'=student AND selected->'row'->>'group'=group_key
      AND selected->'row'->>'occurrenceRef'=occurrence
      AND (NOT initial OR (selected->'row'->>'operation'='confirm' AND selected->'row'->>'expectedRevision'='0'))
  )
$$;
REVOKE ALL ON FUNCTION public.declarative_faculty_occurrence_review(text,integer,text,text,text,text,uuid,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declarative_faculty_occurrence_review(text,integer,text,text,text,text,uuid,text,boolean) TO app_runtime;

CREATE POLICY declarative_faculty_occurrence_insert ON public."TrainingEvidenceState" FOR INSERT TO app_runtime
  WITH CHECK (activity_id IS NULL AND current_revision=1 AND public.declarative_faculty_occurrence_review(
    student_user_id,semester_id,policy_key,interpretation_revision,group_key,occurrence_ref,NULL,NULL,true));
CREATE POLICY declarative_faculty_occurrence_update ON public."TrainingEvidenceState" FOR UPDATE TO app_runtime
  USING (activity_id IS NULL AND public.declarative_faculty_occurrence_review(
    student_user_id,semester_id,policy_key,interpretation_revision,group_key,occurrence_ref))
  WITH CHECK (activity_id IS NULL AND EXISTS (
    SELECT FROM public."TrainingEvidenceEvent" e
    WHERE (e.record_id,e.revision)=("TrainingEvidenceState".record_id,"TrainingEvidenceState".current_revision)
      AND public.declarative_faculty_occurrence_review(student_user_id,semester_id,
        "TrainingEvidenceState".policy_key,interpretation_revision,group_key,occurrence_ref,e.review_id,e.actor_user_id)
  ));
CREATE POLICY declarative_faculty_occurrence_event ON public."TrainingEvidenceEvent" FOR INSERT TO app_runtime
  WITH CHECK (EXISTS (
    SELECT FROM public."TrainingEvidenceState" s WHERE s.record_id="TrainingEvidenceEvent".record_id
      AND s.activity_id IS NULL AND public.declarative_faculty_occurrence_review(
        s.student_user_id,s.semester_id,s.policy_key,s.interpretation_revision,s.group_key,s.occurrence_ref,
        "TrainingEvidenceEvent".review_id,"TrainingEvidenceEvent".actor_user_id)
  ));

DO $feedback_proof$
DECLARE ddl text;
BEGIN
  SELECT pg_get_functiondef('public.check_declarative_training_event()'::regprocedure) INTO STRICT ddl;
  IF strpos(ddl, $old$proof->>'lane' = 'base_activity' AND state.activity_id IS NULL AND state.occurrence_ref IS NULL$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected semester Base evidence guard';
  END IF;
  ddl := replace(ddl, $old$proof->>'lane' = 'base_activity' AND state.activity_id IS NULL AND state.occurrence_ref IS NULL$old$,
    $new$proof->>'lane' = 'base_activity' AND state.occurrence_ref IS NULL
          AND (state.activity_id IS NULL OR EXISTS (SELECT FROM public."ActivityTrainingPolicy" b
            WHERE b.activity_id=state.activity_id AND b.semester_id=state.semester_id AND b.policy_key=NEW.policy_key
              AND b.base_rule_key='2.2.course-feedback'))$new$);
  ddl := replace(ddl, $old$  proof := selected->'policyProof';$old$, $new$  proof := selected->'policyProof';
  IF state.group_key='2.2' AND state.activity_id IS NULL AND NEW.operation='confirm' THEN
    RAISE EXCEPTION 'New 2.2 evidence requires the designated survey Activity' USING ERRCODE='23514';
  END IF;
  IF state.group_key='2.2' AND state.activity_id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public."ActivityTrainingPolicy" b WHERE (b.activity_id,b.semester_id,b.policy_key)=
        (state.activity_id,state.semester_id,NEW.policy_key) AND b.base_rule_key='2.2.course-feedback'
        AND proof->>'lane'='base_activity' AND proof->'unit'->>'kind'='semester' AND NEW.evidence_id IS NULL
    ) THEN RAISE EXCEPTION 'Survey proof requires the exact semester Base binding' USING ERRCODE='23514'; END IF;$new$);
  EXECUTE ddl;
END $feedback_proof$;

-- The native link guard still checks every participation-origin write. An
-- Appeal-origin link must have its own approved decision and the checks below.
DO $appeal_link$
DECLARE ddl text;
BEGIN
  SELECT pg_get_functiondef('public.check_declarative_native_award()'::regprocedure) INTO STRICT ddl;
  IF strpos(ddl,'  IF NEW.evidence_id IS NOT NULL OR NOT EXISTS (')=0 THEN
    RAISE EXCEPTION 'Unexpected declarative native award guard';
  END IF;
  ddl := replace(ddl, $old$rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref IS NOT NULL$old$,
    $new$(rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref IS NOT NULL OR
      NEW.rule_key='2.2.course-feedback' AND t.base_points=5 AND state.occurrence_ref IS NULL AND EXISTS (
        SELECT FROM public."ActivityTrainingPolicy" b WHERE (b.activity_id,b.semester_id,b.policy_key,b.base_rule_key)=
          (NEW.activity_id,NEW.semester_id,NEW.policy_key,NEW.rule_key)))$new$);
  ddl := replace(ddl, $old$event.entry->'policyProof'->'unit'->>'kind'='occurrence'$old$,
    $new$event.entry->'policyProof'->'unit'->>'kind'=CASE WHEN NEW.rule_key='2.2.course-feedback' THEN 'semester' ELSE 'occurrence' END$new$);
  EXECUTE replace(ddl,'  IF NEW.evidence_id IS NOT NULL OR NOT EXISTS (',$branch$
  IF NEW.evidence_id IS NULL AND EXISTS (
    SELECT FROM public."ActivityScoreAwardClaim" c JOIN public."ManagedRequest" h
      ON h.activity_id=c.activity_id AND h.owner_id=c.student_id AND h.semester_id=c.semester_id
    JOIN public."ManagedRequestDecision" d ON d.request_id=h.request_id AND d.revision=h.current_revision
    WHERE c.score_id=NEW.score_id AND c.origin='internal_appeal' AND h.kind='activity_score_appeal'
      AND h.status='approved' AND d.outcome='approved' AND d.disposition='approved'
      AND d.effect_ref='activity-base:'||NEW.score_id::text
      AND d.basis->>'appealId'=c.appeal_id::text
      AND d.basis->'baseProof' IS NOT NULL
  ) THEN RETURN NULL; END IF;
  IF NEW.evidence_id IS NOT NULL OR NOT EXISTS ($branch$);
END
$appeal_link$;

CREATE FUNCTION public.check_declarative_request_effect() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  decision public."ManagedRequestDecision"%ROWTYPE;
  head public."ManagedRequest"%ROWTYPE;
  policy public."TrainingPolicy"%ROWTYPE;
  claim jsonb;
  proof jsonb;
  evidence jsonb;
  score_ref text;
  reflected boolean;
  assessment boolean;
BEGIN
  IF TG_TABLE_NAME='RecognitionEntitlement' THEN
    IF NOT EXISTS (SELECT FROM public."TrainingPolicy" WHERE policy_key=NEW.policy_key
      AND definition->>'evaluator'='training-policy-declarative-1') THEN RETURN NULL; END IF;
    SELECT d.* INTO STRICT decision FROM public."TrainingScore" t
    JOIN public."ManagedRequestDecision" d ON d.effect_ref='recognition:'||t.recognition_id::text
    WHERE t.score_id=NEW.score_id AND d.basis->>'scoreId'=t.score_id::text;
  ELSE
    decision := NEW;
    IF decision.effect_ref IS NULL AND decision.disposition IS DISTINCT FROM 'already_reflected' THEN RETURN NULL; END IF;
  END IF;

  SELECT * INTO STRICT head FROM public."ManagedRequest" WHERE request_id=decision.request_id;
  SELECT p.* INTO policy FROM public."SemesterTrainingPolicy" s JOIN public."TrainingPolicy" p USING (policy_key)
    WHERE s.semester_id=head.semester_id AND p.definition->>'evaluator'='training-policy-declarative-1';
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF head.kind NOT IN ('external_recognition','activity_score_appeal','non_activity_score_appeal') THEN
    RAISE EXCEPTION 'Declarative Request effect projection is unavailable' USING ERRCODE='23514';
  END IF;
  reflected := decision.disposition='already_reflected';
  assessment := head.kind='non_activity_score_appeal' AND head.policy_subject='assessment-context';
  proof := decision.basis->'policyProof';
  evidence := decision.basis->'evidenceIds';
  score_ref := CASE WHEN reflected THEN split_part(decision.basis->>'relatedResultRef',':',2)
    ELSE decision.basis->>'scoreId' END;
  IF (head.current_revision=decision.revision AND head.status::text=decision.outcome::text
    AND (reflected AND head.kind IN ('activity_score_appeal','non_activity_score_appeal') AND decision.outcome='rejected' AND decision.effect_ref IS NULL
      OR NOT reflected AND decision.outcome='approved' AND decision.disposition='approved' AND decision.effect_ref IS NOT NULL)
    AND NOT EXISTS (SELECT FROM public."ManagedRequestDecision" other WHERE other.effect_ref=decision.effect_ref
      AND other.request_id<>decision.request_id)
    AND policy.publication_receipt IS NOT NULL
    AND (assessment AND NOT reflected OR NOT assessment AND proof @> jsonb_build_object('version',1,'studentId',head.owner_id,'semesterId',head.semester_id::text,
      'activityId',head.activity_id,'packageDigest',policy.publication_receipt->>'packageDigest',
      'populationRef',policy.publication_receipt->>'populationRef','eligible',true)
    AND (proof->'unit'->>'kind'='occurrence' OR proof->'unit'->>'kind'='semester' AND (
      head.kind='non_activity_score_appeal' OR head.kind='activity_score_appeal' AND proof->>'ruleKey'='2.2.course-feedback')))
    AND jsonb_typeof(evidence)='array' AND jsonb_array_length(evidence)>0
    AND NOT EXISTS (SELECT FROM jsonb_array_elements_text(evidence) id WHERE NOT EXISTS (
      SELECT FROM public."ManagedRequestRevisionEvidence" link JOIN public."ManagedRequestEvidencePayload" p USING (evidence_id)
      WHERE link.request_id=head.request_id AND link.revision=decision.revision AND link.evidence_id::text=id.value))
    AND EXISTS (SELECT FROM public."ManagedRequestAssignment" a WHERE a.assignment_id=decision.assignment_id
      AND a.request_id=head.request_id AND a.manager_id=decision.reviewer_id AND a.ended_at IS NOT NULL AND a.end_reason='decision')
    AND EXISTS (SELECT FROM public."AuditLog" a WHERE a.entity_type='ManagedRequest' AND a.entity_id=head.request_id::text
      AND a.actor_user_id=decision.reviewer_id AND a.action=CASE WHEN reflected THEN 'request.already_reflected' ELSE 'request.approve' END
      AND a.after_values->>'version'=head.version::text AND a.after_values->>'disposition'=decision.disposition
      AND a.after_values->>'effectRef' IS NOT DISTINCT FROM decision.effect_ref)) IS NOT TRUE THEN
    RAISE EXCEPTION 'Declarative Request requires exact decision, evidence and audit lineage' USING ERRCODE='23514';
  END IF;
  IF session_user='app_runtime' THEN
    claim := public.phase_d_scoring_claims();
    IF (claim->>'operation'=CASE WHEN reflected AND head.kind='activity_score_appeal' THEN 'request_read' ELSE 'request_approve' END
      AND claim->>'assignment'=decision.assignment_id::text AND claim->>'request'=head.request_id::text
      AND claim->>'revision'=decision.revision::text AND claim->>'version'=(head.version-1)::text
      AND claim->>'actor'=decision.reviewer_id AND claim->>'student'=head.owner_id AND claim->>'semester'=head.semester_id::text
      AND public.phase_d_live_manager(decision.reviewer_id,'appeal.review')
      AND public.phase_d_live_manager(decision.reviewer_id,'score.submit')) IS NOT TRUE THEN
      RAISE EXCEPTION 'Declarative Request requires live signed scoring authority' USING ERRCODE='42501';
    END IF;
  END IF;

  IF assessment THEN
    IF NOT EXISTS (
      SELECT FROM public."TrainingAssessmentContext" ctx
      JOIN public."ManagedRequestAssignment" a ON a.assignment_id=decision.assignment_id
      JOIN public."AuditLog" log ON log.entity_type='TrainingAssessmentContext' AND log.action='training.context.correct'
        AND log.actor_user_id=decision.reviewer_id
        AND log.entity_id='['||to_json(head.owner_id)::text||','||to_json(head.semester_id::text)::text||']'
      WHERE head.claim='incorrect' AND a.faculty_id=decision.basis#>>'{scope,facultyId}'
        AND (ctx.student_user_id,ctx.semester_id,ctx.verified_by_user_id)=(head.owner_id,head.semester_id,decision.reviewer_id)
        AND ctx.evidence_ref LIKE 'manual-context:%' AND ctx.evidence_ref=decision.basis#>>'{after,sourceRef}'
        AND ctx.verified_at=(decision.basis#>>'{after,verifiedAt}')::timestamptz
        AND log.before_values=decision.basis->'before' AND log.before_values->>'sourceRef' LIKE 'manual-context:%'
        AND log.after_values=decision.basis->'after'||jsonb_build_object('facultyId',a.faculty_id,
          'interpretationRevision',decision.basis->>'interpretationRevision')
        AND head.disputed_result_ref='assessment-context:'||(log.before_values->>'verifiedAt')
        AND decision.effect_ref='assessment-context:'||ctx.evidence_ref
        AND decision.basis->>'policyKey'=policy.policy_key AND (decision.basis->>'comparison') ~ '^[a-f0-9]{64}$'
        AND evidence ? (decision.basis->>'assessmentEvidenceId')
    ) THEN RAISE EXCEPTION 'Assessment Appeal requires its scoped correction and audit' USING ERRCODE='23514'; END IF;
  ELSIF head.kind='external_recognition' THEN
    IF NOT EXISTS (
      SELECT FROM public."TrainingScore" t JOIN public."RecognitionEntitlement" m USING (score_id)
      JOIN public."Recognition" n USING (recognition_id)
      JOIN public."SemesterTrainingPolicy" s ON (s.semester_id,s.policy_key,s.interpretation_revision)=
        (t.semester_id,m.policy_key,m.interpretation_revision)
      JOIN public."TrainingPolicyRule" r ON (r.policy_key,r.rule_key)=(m.policy_key,m.rule_key)
      WHERE t.score_id::text=score_ref AND decision.effect_ref='recognition:'||n.recognition_id::text
        AND t.semester_id=head.semester_id AND m.student_id=head.owner_id AND n.student_user_id=head.owner_id
        AND (n.policy_version_id,n.criterion_id,n.semester_id)=(t.policy_version_id,t.criterion_id,t.semester_id)
        AND t.awarded_by_user_id=decision.reviewer_id AND n.verified_by_user_id=decision.reviewer_id
        AND t.points_awarded=t.weighted_points AND t.points_awarded=t.base_points AND t.base_points>0
        AND t.base_points=(r.metadata->>'points')::numeric AND r.metadata->'scoring'->>'calculation'='fixed_integer'
        AND r.metadata->'scoring'->>'eligibility'='reviewed' AND r.metadata->'scoring'->'allowedLanes' ? 'recognition'
        AND decision.basis->'rule' @> jsonb_build_object('policyKey',m.policy_key,'ruleKey',m.rule_key)
        AND decision.basis->>'appealId'=n.appeal_id::text AND decision.basis->>'recognitionId'=n.recognition_id::text
        AND decision.basis->>'entitlementRef'=m.entitlement_ref AND decision.basis->>'occurrenceRef'=m.occurrence_ref
        AND proof->>'lane'='recognition' AND proof->>'ruleKey'=m.rule_key
        AND proof->'unit'->>'occurrenceRef'=m.occurrence_ref AND (proof->>'occurredAt')::timestamptz=n.occurred_at
        AND (r.metadata->'scoring'->>'group'<>'3.1' OR proof->'facts'->'competition.firstRoundCompleted' @>
          '{"status":"verified","value":true}'::jsonb)
        AND proof->'source' @> jsonb_build_object('kind','request_evidence','requestId',head.request_id::text,'revision',decision.revision::text)
        AND evidence ? (proof->'source'->>'evidenceId')
        AND proof->'review' @> jsonb_build_object('id',head.request_id::text,'revision',decision.revision,
          'reviewer',decision.reviewer_id,'authority','request_review')
    ) THEN RAISE EXCEPTION 'Declarative Recognition requires exact proof and rule lineage' USING ERRCODE='23514'; END IF;
  ELSIF head.kind='non_activity_score_appeal' THEN
    IF NOT EXISTS (
      SELECT FROM public."TrainingEvidenceState" s
      JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
      JOIN public."TrainingEvidenceReview" r ON r.review_id=e.review_id AND r.actor_user_id=e.actor_user_id
      JOIN public."TrainingPolicyRule" rule ON (rule.policy_key,rule.rule_key)=(s.policy_key,proof->>'ruleKey')
      JOIN public."SemesterTrainingPolicy" term ON (term.semester_id,term.policy_key,term.interpretation_revision)=
        (s.semester_id,s.policy_key,s.interpretation_revision)
      JOIN public."ManagedRequestAssignment" a ON a.assignment_id=decision.assignment_id
      WHERE head.activity_id IS NULL AND s.activity_id IS NULL AND r.activity_id IS NULL
        AND (s.student_user_id,s.semester_id,s.policy_key)=(head.owner_id,head.semester_id,policy.policy_key)
        AND (r.semester_id,r.policy_key,r.interpretation_revision)=(s.semester_id,s.policy_key,s.interpretation_revision)
        AND r.faculty_id=a.faculty_id AND a.faculty_id=decision.basis#>>'{scope,facultyId}'
        AND decision.basis->>'subjectRef'=head.policy_subject AND (decision.basis->>'comparison') ~ '^[a-f0-9]{64}$'
        AND head.claim IN ('missing','incorrect','revoke') AND CASE WHEN s.occurrence_ref IS NULL THEN head.policy_subject='assessment:'||s.group_key
          WHEN head.claim='missing' THEN head.policy_subject='achievement:'||s.group_key ELSE head.policy_subject='occurrence:'||s.record_id::text END
        AND (head.claim='missing' OR head.disputed_result_ref='training-evidence:'||s.record_id::text||':'||
          CASE WHEN reflected THEN e.revision ELSE e.previous_revision END::text)
        AND decision.basis#>>'{identity,group}'=s.group_key
        AND decision.basis#>>'{identity,occurrenceRef}' IS NOT DISTINCT FROM s.occurrence_ref
        AND proof->>'lane'='non_activity'
        AND proof->'unit'->>'occurrenceRef' IS NOT DISTINCT FROM s.occurrence_ref
        AND rule.metadata->'scoring'->>'group'=s.group_key AND s.group_key<>'2.2'
        AND (rule.metadata->'scoring'->>'calculation'='fixed_integer' OR head.claim IN ('incorrect','revoke')
          AND rule.metadata->'scoring'->>'calculation'='measurement_band')
        AND rule.metadata->'scoring'->>'eligibility'='reviewed'
        AND rule.metadata->'scoring'->'allowedLanes' ? 'non_activity'
        AND e.policy_key=s.policy_key AND (head.claim='revoke' AND NOT reflected AND e.effect_status='revoked'
          AND e.evidence_id IS NULL AND e.points IS NULL AND e.entry IS NULL AND e.rule_key IS NULL
          AND EXISTS (SELECT FROM public."TrainingEvidenceEvent" prior WHERE prior.record_id=e.record_id
            AND prior.revision=e.previous_revision AND prior.effect_status='confirmed' AND prior.rule_key=proof->>'ruleKey'
            AND prior.entry=decision.basis#>'{before,entry}')
          OR head.claim<>'revoke' AND e.effect_status='confirmed' AND proof->>'ruleKey'=e.rule_key
            AND e.evidence_id IS NOT NULL AND e.entry->>'kind'='rule'
            AND e.points=(rule.metadata->>'points')::integer AND e.points::text=decision.basis->>'points')
        AND r.receipt->'rows' @> jsonb_build_array(jsonb_build_object('recordId',s.record_id::text,'revision',e.revision,'changed',true))
        AND proof->'source' @> jsonb_build_object('kind','request_evidence','requestId',head.request_id::text,'revision',decision.revision::text)
        AND evidence ? (proof->'source'->>'evidenceId')
        AND proof->'review' @> jsonb_build_object('reviewer',decision.reviewer_id,'authority','request_review')
        AND (NOT reflected AND decision.effect_ref='training-evidence:'||s.record_id::text||':'||e.revision::text
          AND r.confirmation_key='requests-uc33:'||r.review_id::text AND e.actor_user_id=decision.reviewer_id
          AND e.operation=CASE WHEN head.claim='missing' THEN 'confirm' WHEN head.claim='revoke' THEN 'revoke' ELSE 'correct' END
          AND e.previous_revision::text IS NOT DISTINCT FROM decision.basis#>>'{before,revision}'
          AND e.revision::text=decision.basis#>>'{after,revision}' AND s.record_id::text=decision.basis#>>'{after,recordId}'
          AND r.review_id::text=decision.basis#>>'{afterProof,reviewId}' AND e.audit_id::text=decision.basis#>>'{afterProof,auditId}'
          AND e.entry IS NOT DISTINCT FROM nullif(decision.basis#>'{after,entry}','null'::jsonb)
          AND e.evidence_id::text IS NOT DISTINCT FROM decision.basis#>>'{after,evidenceId}'
          AND (head.claim='revoke' AND EXISTS (SELECT FROM jsonb_array_elements(r.reviewed_rows) item WHERE item->'policyProof'=proof)
            OR head.claim<>'revoke' AND e.entry->'policyProof'=proof)
          OR reflected AND decision.basis->>'relatedResultRef'='training-evidence:'||s.record_id::text
          AND e.revision::text=decision.basis#>>'{before,revision}' AND s.record_id::text=decision.basis#>>'{before,recordId}'
          AND r.review_id::text=decision.basis#>>'{beforeProof,reviewId}' AND e.audit_id::text=decision.basis#>>'{beforeProof,auditId}'
          AND e.entry=decision.basis#>'{before,entry}' AND proof->'review'->>'id'=head.request_id::text
          AND proof->'review'->>'revision'=decision.revision::text
          AND ((e.entry->'policyProof') - 'source' - 'review' - 'occurredAt')=(proof - 'source' - 'review' - 'occurredAt')
          AND (e.entry->'policyProof'->>'occurredAt')::timestamptz IS NOT DISTINCT FROM (proof->>'occurredAt')::timestamptz)
    ) THEN RAISE EXCEPTION 'Declarative Non-Activity Appeal requires exact UC-22 evidence lineage' USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS (
      SELECT FROM public."TrainingScore" t JOIN public."ActivityScoreAwardClaim" c USING (score_id)
      JOIN public."TrainingScoreRuleLink" m ON (m.score_id,m.activity_id,m.semester_id)=(c.score_id,c.activity_id,c.semester_id)
      JOIN public."TrainingPolicyRule" r ON (r.policy_key,r.rule_key)=(m.policy_key,m.rule_key)
      JOIN public."ActivityTrainingPolicy" b ON (b.activity_id,b.semester_id,b.policy_key,b.interpretation_revision,b.base_rule_key)=
        (m.activity_id,m.semester_id,m.policy_key,m.interpretation_revision,m.rule_key)
      JOIN public."Activity" a ON a.activity_id=c.activity_id
      JOIN public."Participation" p ON p.participation_id=t.participation_id
      JOIN public."Registration" reg USING (registration_id)
      JOIN public."ParticipationListVersion" v ON v.activity_id=c.activity_id AND v.scoring_semester_id=c.semester_id
      JOIN public."AuditLog" audit ON audit.audit_id=v.audit_id
      JOIN public."TrainingEvidenceState" s ON s.record_id::text=decision.basis->'baseProof'->>'recordId'
      JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
      WHERE t.score_id::text=score_ref AND (c.activity_id,c.student_id,c.semester_id)=(head.activity_id,head.owner_id,head.semester_id)
        AND m.policy_key=policy.policy_key
        AND EXISTS (SELECT FROM public."ActivityManage" manager WHERE manager.activity_id=c.activity_id AND manager.user_id=decision.reviewer_id)
        AND (t.policy_version_id,t.criterion_id,t.semester_id)=(c.policy_version_id,c.criterion_id,c.semester_id)
        AND (t.policy_version_id,t.criterion_id,t.semester_id)=(b.policy_version_id,b.criterion_id,b.semester_id)
        AND c.state='claimed' AND (reg.registration_id,reg.user_id,reg.activity_id)=(head.registration_id,c.student_id,c.activity_id)
        AND reg.status='confirmed' AND a.status='completed' AND a.scoring_semester_id=c.semester_id
        AND p.invalidated_at IS NULL AND isfinite(p.verified_at)
        AND decision.basis->>'participationId'=p.participation_id::text AND decision.basis->>'registrationId'=reg.registration_id::text
        AND decision.basis->>'policyKey'=m.policy_key AND decision.basis->>'ruleKey'=m.rule_key
        AND head.base_award_subject::jsonb=jsonb_build_array(m.policy_key,m.rule_key)
        AND b.mode='required_numeric_base' AND m.evidence_id IS NULL AND t.base_points>0
        AND r.metadata->'scoring'->'allowedLanes' ? 'base_activity'
        AND t.base_points=(r.metadata->>'points')::numeric AND t.base_points=c.fixed_points
        AND t.points_awarded=t.base_points AND t.weighted_points=t.base_points
        AND NOT EXISTS (SELECT FROM public."ScoreChange" sc WHERE sc.score_id=t.score_id)
        AND v.version::text=decision.basis->>'officialVersion' AND v.audit_id::text=decision.basis->>'officialAuditId'
        AND EXISTS (SELECT FROM public."ParticipationListVersion" first WHERE first.activity_id=c.activity_id
          AND first.scoring_semester_id=c.semester_id AND first.version=1)
        AND NOT EXISTS (SELECT FROM public."ParticipationListVersion" newer WHERE newer.activity_id=c.activity_id AND newer.version>v.version)
        AND audit.after_values->'baseScores'=v.snapshot->'confirmation'->'baseScores'
        AND v.snapshot->'participants' @> jsonb_build_array(jsonb_build_object('student',
          jsonb_build_object('registrationId',reg.registration_id::text,'studentNumber',c.student_id)))
        AND (s.activity_id,s.student_user_id,s.semester_id,s.policy_key,s.interpretation_revision)=
          (m.activity_id,c.student_id,m.semester_id,m.policy_key,m.interpretation_revision)
        AND e.revision::text=decision.basis->'baseProof'->>'eventRevision' AND e.effect_status='confirmed'
        AND e.entry->>'kind'='fact_attestation' AND e.entry->'policyProof'=proof
        AND proof->>'lane'='base_activity' AND proof->>'ruleKey'=m.rule_key
        AND (m.rule_key<>'2.2.course-feedback' OR t.base_points=5)
        AND proof->'unit'->>'kind'=CASE WHEN m.rule_key='2.2.course-feedback' THEN 'semester' ELSE 'occurrence' END
        AND (NOT reflected AND c.origin='internal_appeal' AND decision.basis->>'appealId'=c.appeal_id::text
          AND t.awarded_by_user_id=decision.reviewer_id AND decision.effect_ref='activity-base:'||t.score_id::text
          OR reflected AND decision.basis->>'relatedResultRef'='activity-base:'||t.score_id::text
            AND (decision.basis->>'effectivePoints')::numeric=t.points_awarded
            AND ((c.origin='participation' OR m.rule_key='2.2.course-feedback') AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(
              jsonb_build_object('studentId',c.student_id,'ruleKey',m.rule_key,'state','effective','points',t.points_awarded,
                'recordId',s.record_id::text,'eventRevision',e.revision))
              OR c.origin='internal_appeal' AND EXISTS (
                SELECT FROM public."ManagedRequestDecision" existing
                WHERE existing.effect_ref='activity-base:'||t.score_id::text AND existing.outcome='approved'
                  AND existing.basis->'policyProof'=proof AND existing.basis->'baseProof'=decision.basis->'baseProof')))
    ) THEN RAISE EXCEPTION 'Declarative Activity Appeal requires exact effective Base lineage' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER declarative_recognition_lineage ON public."RecognitionEntitlement";
CREATE CONSTRAINT TRIGGER declarative_recognition_lineage AFTER INSERT ON public."RecognitionEntitlement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_declarative_request_effect();
DROP TRIGGER declarative_decision_lineage ON public."ManagedRequestDecision";
CREATE CONSTRAINT TRIGGER declarative_decision_lineage AFTER INSERT ON public."ManagedRequestDecision"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_declarative_request_effect();

INSERT INTO public.schema_migrations(name) VALUES ('050_c4_request_scoring_effects');
COMMIT;
