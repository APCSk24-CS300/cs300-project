BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Historical rows keep their original guards. An admitted declarative policy
-- requires the same proof in the reviewed row and in the immutable event.
CREATE FUNCTION public.check_declarative_training_event() RETURNS trigger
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
        AND r.metadata->'scoring'->'allowedLanes' ? (proof->>'lane'))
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
CREATE CONSTRAINT TRIGGER declarative_training_event_proof AFTER INSERT ON public."TrainingEvidenceEvent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_declarative_training_event();

CREATE FUNCTION public.check_declarative_training_amount() RETURNS trigger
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
        AND e.entry->'policyProof'->>'lane' = CASE WHEN NEW.activity_id IS NULL THEN 'non_activity' ELSE 'reviewed_activity' END)
  THEN RAISE EXCEPTION 'Declarative evidence amount requires a matching reviewed proof and permitted band' USING ERRCODE = '23514'; END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER declarative_training_amount_lineage AFTER INSERT OR UPDATE ON public."TrainingPolicyEvidence"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_declarative_training_amount();

-- The archived native and Recognition writers cannot materialize declarative
-- credit. Their proof-aware official/decision adapters are separate work.
CREATE FUNCTION public.hold_declarative_legacy_award() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT FROM public."TrainingPolicy" WHERE policy_key = NEW.policy_key
    AND definition->>'evaluator' = 'training-policy-declarative-1') THEN
    RAISE EXCEPTION 'Declarative native and Recognition effects require a proof-aware writer' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER declarative_native_award_lineage AFTER INSERT ON public."TrainingScoreRuleLink"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hold_declarative_legacy_award();
CREATE CONSTRAINT TRIGGER declarative_recognition_lineage AFTER INSERT ON public."RecognitionEntitlement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hold_declarative_legacy_award();

CREATE FUNCTION public.hold_declarative_legacy_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.effect_ref IS NOT NULL AND EXISTS (
    SELECT FROM public."ManagedRequest" h JOIN public."SemesterTrainingPolicy" b USING (semester_id)
    JOIN public."TrainingPolicy" p USING (policy_key)
    WHERE h.request_id = NEW.request_id AND p.definition->>'evaluator' = 'training-policy-declarative-1'
      AND h.kind IN ('external_recognition','activity_score_appeal')
  ) THEN
    RAISE EXCEPTION 'Declarative Recognition and Activity Appeal require a proof-aware decision writer' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER declarative_decision_lineage AFTER INSERT ON public."ManagedRequestDecision"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hold_declarative_legacy_decision();

INSERT INTO public.schema_migrations(name) VALUES ('048_rule_bound_training_evidence');
COMMIT;
