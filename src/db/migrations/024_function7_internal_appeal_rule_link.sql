BEGIN;

-- The 014 claim remains mandatory for both origins. Keep the 022 binding
-- and evidence checks while admitting the approved internal Appeal lineage.
CREATE OR REPLACE FUNCTION function7_score_rule_link_check() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
DECLARE
  claim record;
BEGIN
  SELECT c.origin,c.appeal_id,c.student_id INTO claim
    FROM public."TrainingScore" t JOIN public."Participation" p USING (participation_id)
    JOIN public."Registration" r USING (registration_id)
    JOIN public."ActivityTrainingPolicy" b ON b.activity_id = r.activity_id
    JOIN public."ActivityScoreAwardClaim" c ON c.activity_id = r.activity_id AND c.student_id = r.user_id
    WHERE t.score_id = NEW.score_id AND r.activity_id = NEW.activity_id AND t.semester_id = NEW.semester_id
      AND (t.policy_version_id,t.criterion_id) = (b.policy_version_id,b.criterion_id)
      AND c.state = 'claimed' AND c.origin IN ('participation','internal_appeal') AND c.score_id = t.score_id
      AND c.approval_ref = b.approval_ref AND b.published_at <= t.awarded_at
      AND c.fixed_points = t.base_points AND t.base_points = t.weighted_points
      AND (NEW.evidence_id IS NULL OR EXISTS (
        SELECT FROM public."TrainingPolicyEvidence" e WHERE e.evidence_id = NEW.evidence_id
          AND e.student_user_id = r.user_id AND e.semester_id = t.semester_id AND e.policy_key = NEW.policy_key
          AND e.rule_key = NEW.rule_key AND e.reviewed_points = t.base_points AND e.status = 'verified'
      ))
      AND (c.policy_version_id,c.criterion_id,c.semester_id) = (t.policy_version_id,t.criterion_id,t.semester_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Score rule link requires a compatible activity award claim and activity binding';
  END IF;
  IF claim.origin = 'internal_appeal' THEN
    PERFORM FROM public."Appeal" ap WHERE ap.appeal_id = claim.appeal_id AND ap.status = 'approved'
      AND ap.activity_id = NEW.activity_id AND ap.submitted_by_user_id = claim.student_id
      AND ap.type = 'score_correction' AND ap.issue_type = 'missing_score'
    FOR SHARE OF ap;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Score rule link requires an approved internal missing-score appeal';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

INSERT INTO schema_migrations(name) VALUES ('024_function7_internal_appeal_rule_link') ON CONFLICT DO NOTHING;
COMMIT;
