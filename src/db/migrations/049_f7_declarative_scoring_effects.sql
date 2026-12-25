BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Keep the Request guards from 048. Admit a native link only for a
-- participation-owned claim and the exact proof and official version that awarded it.
CREATE FUNCTION public.check_declarative_native_award() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public."TrainingPolicy" WHERE policy_key=NEW.policy_key
    AND definition->>'evaluator'='training-policy-declarative-1') THEN RETURN NULL; END IF;
  IF NEW.evidence_id IS NOT NULL OR NOT EXISTS (
    SELECT FROM public."TrainingScore" t
    JOIN public."ActivityScoreAwardClaim" c ON c.score_id=t.score_id AND c.activity_id=NEW.activity_id
    JOIN public."Participation" p ON p.participation_id=t.participation_id
    JOIN public."Registration" reg ON reg.registration_id=p.registration_id
    JOIN public."ParticipationListVersion" v ON v.activity_id=c.activity_id
      AND v.confirmed_at=t.awarded_at AND v.confirmed_by_user_id=t.awarded_by_user_id
    JOIN public."AuditLog" a ON a.audit_id=v.audit_id
    JOIN public."TrainingPolicyRule" rule ON rule.policy_key=NEW.policy_key AND rule.rule_key=NEW.rule_key
    JOIN public."TrainingPolicy" policy ON policy.policy_key=rule.policy_key
    JOIN public."SemesterTrainingPolicy" semester ON semester.semester_id=NEW.semester_id
      AND semester.policy_key=NEW.policy_key AND semester.interpretation_revision=NEW.interpretation_revision
    CROSS JOIN LATERAL jsonb_array_elements(v.snapshot->'confirmation'->'baseScores') effect
    JOIN public."TrainingEvidenceState" state ON state.record_id::text=effect->>'recordId'
    JOIN public."TrainingEvidenceEvent" event ON event.record_id=state.record_id
      AND event.revision=state.current_revision AND event.revision::text=effect->>'eventRevision'
    WHERE t.score_id=NEW.score_id AND c.state='claimed' AND c.origin='participation'
      AND reg.activity_id=NEW.activity_id AND reg.user_id=c.student_id AND reg.status='confirmed' AND p.invalidated_at IS NULL
      AND v.scoring_semester_id=NEW.semester_id AND policy.publication_receipt IS NOT NULL
      AND a.after_values->'baseScores'=v.snapshot->'confirmation'->'baseScores'
      AND v.snapshot->'participants' @> jsonb_build_array(jsonb_build_object('student',
        jsonb_build_object('registrationId',reg.registration_id::text,'studentNumber',c.student_id)))
      AND v.snapshot->'confirmation'->'credits' @> jsonb_build_array(jsonb_build_object(
        'participationId',p.participation_id::text,'scoreId',NEW.score_id::text,'origin','participation','effect','awarded'))
      AND effect->>'studentId'=c.student_id AND effect->>'ruleKey'=NEW.rule_key AND effect->>'state'='effective'
      AND (effect->>'points')::numeric=t.base_points AND t.points_awarded=t.base_points
      AND t.base_points=(rule.metadata->>'points')::numeric
      AND rule.metadata->'scoring'->'allowedLanes' ? 'base_activity'
      AND rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref IS NOT NULL
      AND state.activity_id=NEW.activity_id AND state.student_user_id=c.student_id
      AND state.semester_id=NEW.semester_id AND state.policy_key=NEW.policy_key
      AND state.interpretation_revision=NEW.interpretation_revision
      AND event.effect_status='confirmed' AND event.entry->>'kind'='fact_attestation'
      AND event.entry->'policyProof' @> jsonb_build_object('lane','base_activity','ruleKey',NEW.rule_key,
        'packageDigest',policy.publication_receipt->>'packageDigest','eligible',true)
      AND event.entry->'policyProof'->'unit'->>'kind'='occurrence'
  ) THEN
    RAISE EXCEPTION 'Declarative native award requires a current proof and an audited official award' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER declarative_native_award_lineage ON public."TrainingScoreRuleLink";
CREATE CONSTRAINT TRIGGER declarative_native_award_lineage AFTER INSERT ON public."TrainingScoreRuleLink"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_declarative_native_award();

-- A technical zero band follows its published positive semester Base band.
CREATE OR REPLACE FUNCTION public.check_declarative_training_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  receipt jsonb;
  proof jsonb;
  selected jsonb;
  state record;
  claim jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public."TrainingPolicy" WHERE policy_key = NEW.policy_key
    AND definition->>'evaluator' = 'training-policy-declarative-1') THEN RETURN NULL; END IF;
  SELECT publication_receipt INTO receipt FROM public."TrainingPolicy" WHERE policy_key = NEW.policy_key;
  IF receipt IS NULL THEN RAISE EXCEPTION 'Declarative evidence requires a sealed policy' USING ERRCODE = '23514'; END IF;
  SELECT s.student_user_id, s.semester_id, s.activity_id, s.group_key, s.occurrence_ref,
    s.interpretation_revision, r.revision AS review_revision
    INTO STRICT state
    FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceReview" r
      ON r.review_id = NEW.review_id AND (r.policy_key,r.semester_id,r.interpretation_revision) =
        (s.policy_key,s.semester_id,s.interpretation_revision)
      AND r.activity_id IS NOT DISTINCT FROM s.activity_id
    JOIN public."SemesterTrainingPolicy" b
      ON (b.semester_id,b.policy_key,b.interpretation_revision) = (s.semester_id,s.policy_key,s.interpretation_revision)
    WHERE s.record_id = NEW.record_id AND r.actor_user_id = NEW.actor_user_id AND r.receipt IS NOT NULL;
  SELECT item INTO STRICT selected
    FROM public."TrainingEvidenceReview" r, jsonb_array_elements(r.reviewed_rows) AS item
    WHERE r.review_id = NEW.review_id AND item->'row'->>'studentId' = state.student_user_id
      AND item->'row'->>'group' = state.group_key
      AND item->'row'->>'occurrenceRef' IS NOT DISTINCT FROM state.occurrence_ref
      AND item->'row'->>'operation' = NEW.operation AND item->'row'->'inputRows' = to_jsonb(NEW.input_rows);
  proof := selected->'policyProof';
  IF proof IS NULL OR NOT (proof @> jsonb_build_object('version',1,'studentId',state.student_user_id,
      'semesterId',state.semester_id::text,'activityId',state.activity_id,
      'populationRef',receipt->>'populationRef','packageDigest',receipt->>'packageDigest',
      'review',jsonb_build_object('id',NEW.review_id::text,'revision',state.review_revision,'reviewer',NEW.actor_user_id)))
    OR NOT EXISTS (SELECT FROM public."TrainingPolicyRule" r
      WHERE r.policy_key = NEW.policy_key AND r.rule_key = proof->>'ruleKey'
        AND r.metadata->'scoring'->>'group' = state.group_key
        AND (r.metadata->'scoring'->'allowedLanes' ? (proof->>'lane') OR (
          proof->>'lane' = 'base_activity' AND state.activity_id IS NULL AND state.occurrence_ref IS NULL
          AND state.group_key = '2.2' AND proof->'unit'->>'kind' = 'semester'
          AND (r.metadata->>'points')::integer = 0 AND r.metadata->'scoring' ? 'measurement'
          AND EXISTS (SELECT FROM public."TrainingPolicyRule" base
            WHERE base.policy_key = r.policy_key AND base.metadata->'scoring'->>'group' = state.group_key
              AND base.metadata->'scoring'->'allowedLanes' ? 'base_activity'))))
    OR proof->'unit'->>'occurrenceRef' IS DISTINCT FROM state.occurrence_ref
    OR NOT EXISTS (SELECT FROM public."AuditLog" a WHERE a.audit_id = NEW.audit_id
      AND a.actor_user_id = NEW.actor_user_id AND a.entity_type = 'TrainingEvidenceState'
      AND a.entity_id = NEW.record_id::text AND a.after_values->>'revision' = NEW.revision::text
      AND a.after_values->'entry' = coalesce(NEW.entry,'null'::jsonb))
    OR (NEW.operation <> 'revoke' AND (
      NEW.entry IS DISTINCT FROM selected->'entry' OR NEW.entry->'policyProof' IS DISTINCT FROM proof
      OR NEW.effect_status IS DISTINCT FROM selected->>'status'
      OR NEW.rule_key IS DISTINCT FROM selected->>'ruleKey' OR NEW.points IS DISTINCT FROM (selected->>'points')::integer
      OR (NEW.rule_key IS NOT NULL AND NEW.rule_key IS DISTINCT FROM proof->>'ruleKey')
      OR (NEW.entry->>'kind' = 'fact_attestation' AND (NEW.points IS NOT NULL OR NEW.evidence_id IS NOT NULL)))) THEN
    RAISE EXCEPTION 'Declarative evidence requires the exact scoped review, proof and audit event' USING ERRCODE = '23514';
  END IF;
  IF session_user = 'app_runtime' THEN
    claim := public.phase_d_scoring_claims();
    IF (claim->>'actor' = NEW.actor_user_id AND
      (claim->>'operation' = 'staff_scoring' AND proof->'review'->>'authority' = 'manager_review'
        AND claim->'students' ? (state.student_user_id)
      OR claim->>'operation' = 'request_approve' AND proof->'review'->>'authority' = 'request_review'
        AND claim->>'student' = state.student_user_id AND claim->>'semester' = state.semester_id::text
        AND claim->>'request' = proof->'source'->>'requestId' AND claim->>'revision' = proof->'source'->>'revision')) IS NOT TRUE THEN
      RAISE EXCEPTION 'Declarative evidence requires a live scoped reviewer' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NULL;
END
$$;

-- Apply the same proof and amount checks to the 2.2 semester Base lane.
CREATE OR REPLACE FUNCTION public.check_declarative_training_amount() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  rule_metadata jsonb;
  band jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public."TrainingPolicy" WHERE policy_key = NEW.policy_key
    AND definition->>'evaluator' = 'training-policy-declarative-1')
    THEN RETURN NULL; END IF;
  SELECT metadata INTO STRICT rule_metadata FROM public."TrainingPolicyRule"
    WHERE policy_key = NEW.policy_key AND rule_key = NEW.rule_key;
  band := rule_metadata->'scoring'->'measurement';
  IF NEW.status <> 'verified' OR NEW.reviewed_points IS DISTINCT FROM (rule_metadata->>'points')::numeric
    OR (CASE WHEN band IS NULL THEN NEW.measurement IS NOT NULL ELSE NOT coalesce(
      (CASE WHEN (band->>'lowerInclusive')::boolean THEN NEW.measurement >= (band->>'lower')::numeric
        ELSE NEW.measurement > (band->>'lower')::numeric END)
      AND (CASE WHEN (band->>'upperInclusive')::boolean THEN NEW.measurement <= (band->>'upper')::numeric
        ELSE NEW.measurement < (band->>'upper')::numeric END), false) END)
    OR NOT EXISTS (SELECT FROM public."TrainingEvidenceEvent" e JOIN public."TrainingEvidenceState" s USING (record_id)
      WHERE e.evidence_id = NEW.evidence_id AND e.actor_user_id = NEW.verified_by_user_id AND e.effect_status = 'confirmed'
        AND e.policy_key = NEW.policy_key AND e.rule_key = NEW.rule_key AND e.points = NEW.reviewed_points
        AND e.entry->>'kind' = 'rule' AND (e.entry->>'measurement')::numeric IS NOT DISTINCT FROM NEW.measurement
        AND s.student_user_id = NEW.student_user_id AND s.semester_id = NEW.semester_id
        AND s.activity_id IS NOT DISTINCT FROM NEW.activity_id
        AND NEW.occurrence_key = 'function7:' || e.record_id::text || ':' || e.revision::text
        AND CASE WHEN NEW.activity_id IS NOT NULL THEN e.entry->'policyProof'->>'lane'='reviewed_activity'
          WHEN s.group_key='2.2' THEN s.occurrence_ref IS NULL AND e.entry->'policyProof'->>'lane'='base_activity'
            AND e.entry->'policyProof'->'unit'->>'kind'='semester'
          ELSE e.entry->'policyProof'->>'lane'='non_activity' END)
  THEN RAISE EXCEPTION 'Declarative evidence amount requires a matching reviewed proof and permitted band' USING ERRCODE = '23514'; END IF;
  RETURN NULL;
END
$$;

-- The archived Activity policy only accepts a null occurrence reference.
-- Admit an explicit unit for the signed Manager of this exact declarative Activity.
CREATE POLICY declarative_activity_occurrence_write ON public."TrainingEvidenceState"
  TO app_runtime USING (
    activity_id IS NOT NULL AND occurrence_ref IS NOT NULL AND EXISTS (
      SELECT FROM public."ActivityTrainingPolicy" b
      JOIN public."TrainingPolicy" p ON p.policy_key=b.policy_key
      JOIN public."ActivityManage" manager ON manager.activity_id=b.activity_id
      CROSS JOIN (SELECT public.phase_d_scoring_claims() AS claim) scope
      WHERE (b.activity_id,b.semester_id,b.policy_key,b.interpretation_revision) =
        ("TrainingEvidenceState".activity_id,"TrainingEvidenceState".semester_id,
         "TrainingEvidenceState".policy_key,"TrainingEvidenceState".interpretation_revision)
        AND p.publication_receipt IS NOT NULL
        AND scope.claim->>'operation'='staff_scoring'
        AND scope.claim->'students' ? "TrainingEvidenceState".student_user_id
        AND manager.user_id=scope.claim->>'actor'
        AND public.phase_d_live_manager(manager.user_id,'score.submit')
    )
  );

INSERT INTO public.schema_migrations(name) VALUES ('049_f7_declarative_scoring_effects');
COMMIT;
