BEGIN;

CREATE TABLE IF NOT EXISTS "ActivityTrainingPolicy" (
  activity_id text PRIMARY KEY REFERENCES "Activity"(activity_id),
  semester_id integer NOT NULL REFERENCES "SemesterTrainingPolicy"(semester_id),
  policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
  interpretation_revision text NOT NULL CHECK (btrim(interpretation_revision) <> ''),
  mode text NOT NULL CHECK (mode IN ('required_numeric_base','participation_only','outcome_deferred')),
  base_rule_key text,
  criterion_id bigint,
  policy_version_id bigint,
  approved_by_user_id text NOT NULL REFERENCES "User"(user_id),
  approval_ref text NOT NULL CHECK (btrim(approval_ref) <> ''),
  publication_ref text NOT NULL CHECK (btrim(publication_ref) <> ''),
  approved_at timestamptz NOT NULL CHECK (isfinite(approved_at)),
  published_at timestamptz NOT NULL CHECK (isfinite(published_at) AND published_at >= approved_at),
  CHECK ((mode = 'required_numeric_base' AND base_rule_key IS NOT NULL AND criterion_id IS NOT NULL AND policy_version_id IS NOT NULL)
      OR (mode <> 'required_numeric_base' AND base_rule_key IS NULL AND criterion_id IS NULL AND policy_version_id IS NULL)),
  FOREIGN KEY (policy_key,base_rule_key) REFERENCES "TrainingPolicyRule"(policy_key,rule_key),
  FOREIGN KEY (policy_version_id,criterion_id,semester_id) REFERENCES "ScoringPolicyVersion"(policy_version_id,criterion_id,semester_id),
  FOREIGN KEY (activity_id,policy_version_id) REFERENCES "ActivityScore"(activity_id,policy_version_id),
  UNIQUE (activity_id,semester_id,policy_key,interpretation_revision,base_rule_key)
);

CREATE TABLE IF NOT EXISTS "TrainingScoreRuleLink" (
  score_id bigint PRIMARY KEY REFERENCES "TrainingScore"(score_id),
  activity_id text NOT NULL,
  semester_id integer NOT NULL,
  policy_key text NOT NULL,
  interpretation_revision text NOT NULL,
  rule_key text NOT NULL,
  evidence_id bigint UNIQUE REFERENCES "TrainingPolicyEvidence"(evidence_id),
  FOREIGN KEY (policy_key,rule_key) REFERENCES "TrainingPolicyRule"(policy_key,rule_key),
  FOREIGN KEY (activity_id,semester_id,policy_key,interpretation_revision,rule_key)
    REFERENCES "ActivityTrainingPolicy"(activity_id,semester_id,policy_key,interpretation_revision,base_rule_key)
);

CREATE OR REPLACE FUNCTION function7_activity_training_policy_check() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM public."Activity" a JOIN public."SemesterTrainingPolicy" s
      ON s.semester_id = a.scoring_semester_id
    WHERE a.activity_id = NEW.activity_id AND s.semester_id = NEW.semester_id
      AND s.policy_key = NEW.policy_key AND s.interpretation_revision = NEW.interpretation_revision
      AND s.published_at <= NEW.published_at
    FOR SHARE OF a
  ) THEN
    RAISE EXCEPTION 'Activity binding must match the designated published semester policy';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE TRIGGER function7_activity_training_policy_check BEFORE INSERT ON "ActivityTrainingPolicy"
  FOR EACH ROW EXECUTE FUNCTION function7_activity_training_policy_check();

CREATE OR REPLACE FUNCTION function7_score_rule_link_check() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM public."TrainingScore" t JOIN public."Participation" p USING (participation_id)
    JOIN public."Registration" r USING (registration_id)
    JOIN public."ActivityTrainingPolicy" b ON b.activity_id = r.activity_id
    JOIN public."ActivityScoreAwardClaim" c ON c.activity_id = r.activity_id AND c.student_id = r.user_id
    WHERE t.score_id = NEW.score_id AND r.activity_id = NEW.activity_id AND t.semester_id = NEW.semester_id
      AND (t.policy_version_id,t.criterion_id) = (b.policy_version_id,b.criterion_id)
      AND c.state = 'claimed' AND c.origin = 'participation' AND c.score_id = t.score_id
      AND c.approval_ref = b.approval_ref AND b.published_at <= t.awarded_at
      AND c.fixed_points = t.base_points AND t.base_points = t.weighted_points
      AND (NEW.evidence_id IS NULL OR EXISTS (
        SELECT FROM public."TrainingPolicyEvidence" e WHERE e.evidence_id = NEW.evidence_id
          AND e.student_user_id = r.user_id AND e.semester_id = t.semester_id AND e.policy_key = NEW.policy_key
          AND e.rule_key = NEW.rule_key AND e.reviewed_points = t.base_points AND e.status = 'verified'
      ))
      AND (c.policy_version_id,c.criterion_id,c.semester_id) = (t.policy_version_id,t.criterion_id,t.semester_id)
  ) THEN
    RAISE EXCEPTION 'Score rule link requires a compatible participation claim and activity binding';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE TRIGGER function7_score_rule_link_check BEFORE INSERT ON "TrainingScoreRuleLink"
  FOR EACH ROW EXECUTE FUNCTION function7_score_rule_link_check();

CREATE OR REPLACE FUNCTION function7_activity_policy_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published activity policy bindings and score rule links are immutable';
END
$$;

CREATE OR REPLACE TRIGGER function7_activity_policy_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON "ActivityTrainingPolicy" FOR EACH STATEMENT EXECUTE FUNCTION function7_activity_policy_immutable();
CREATE OR REPLACE TRIGGER function7_score_rule_link_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON "TrainingScoreRuleLink" FOR EACH STATEMENT EXECUTE FUNCTION function7_activity_policy_immutable();

ALTER TABLE "ActivityTrainingPolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TrainingScoreRuleLink" ENABLE ROW LEVEL SECURITY;

INSERT INTO schema_migrations(name) VALUES ('022_function7_activity_policy_binding') ON CONFLICT DO NOTHING;
COMMIT;
