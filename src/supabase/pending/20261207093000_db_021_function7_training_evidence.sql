BEGIN;

CREATE TABLE "TrainingEvidenceReview" (
  review_id uuid PRIMARY KEY,
  actor_user_id text NOT NULL REFERENCES "User"(user_id),
  semester_id integer NOT NULL REFERENCES "SemesterTrainingPolicy"(semester_id),
  faculty_id text REFERENCES "Faculty"(faculty_id),
  activity_id text REFERENCES "Activity"(activity_id),
  policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
  interpretation_revision text NOT NULL CHECK (btrim(interpretation_revision) <> ''),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  expires_at timestamptz NOT NULL,
  authorization_fence text NOT NULL CHECK (btrim(authorization_fence) <> ''),
  reviewed_rows jsonb NOT NULL CHECK (jsonb_typeof(reviewed_rows) = 'array'),
  confirmation_key text CHECK (btrim(confirmation_key) <> ''),
  request_fingerprint text CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  receipt jsonb CHECK (jsonb_typeof(receipt) = 'object'),
  UNIQUE (review_id, actor_user_id),
  UNIQUE (actor_user_id, confirmation_key),
  CHECK (num_nonnulls(faculty_id, activity_id) = 1),
  CHECK (num_nonnulls(confirmation_key, request_fingerprint, receipt) IN (0, 3))
);

CREATE TABLE "TrainingEvidenceState" (
  record_id uuid PRIMARY KEY,
  student_user_id text NOT NULL REFERENCES "Student"(user_id),
  semester_id integer NOT NULL REFERENCES "SemesterTrainingPolicy"(semester_id),
  activity_id text REFERENCES "Activity"(activity_id),
  policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
  interpretation_revision text NOT NULL CHECK (btrim(interpretation_revision) <> ''),
  group_key text NOT NULL CHECK (btrim(group_key) <> ''),
  occurrence_ref text CHECK (btrim(occurrence_ref) <> ''),
  current_revision integer NOT NULL CHECK (current_revision > 0),
  UNIQUE (record_id, policy_key)
);

CREATE UNIQUE INDEX training_evidence_semester_identity ON "TrainingEvidenceState"
  (student_user_id, semester_id, group_key, coalesce(occurrence_ref, '')) WHERE activity_id IS NULL;
CREATE UNIQUE INDEX training_evidence_activity_identity ON "TrainingEvidenceState"
  (student_user_id, activity_id, group_key, coalesce(occurrence_ref, '')) WHERE activity_id IS NOT NULL;
CREATE INDEX training_evidence_owned ON "TrainingEvidenceState"(student_user_id, semester_id, record_id);

CREATE TABLE "TrainingEvidenceEvent" (
  record_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  previous_revision integer,
  policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
  rule_key text,
  evidence_id bigint UNIQUE REFERENCES "TrainingPolicyEvidence"(evidence_id),
  effect_status text NOT NULL CHECK (effect_status IN ('confirmed', 'unknown', 'revoked')),
  entry jsonb CHECK (jsonb_typeof(entry) = 'object'),
  points integer,
  operation text NOT NULL CHECK (operation IN ('confirm', 'correct', 'revoke')),
  reason text CHECK (btrim(reason) <> ''),
  actor_user_id text NOT NULL REFERENCES "User"(user_id),
  review_id uuid NOT NULL,
  input_rows integer[] NOT NULL CHECK (cardinality(input_rows) > 0),
  audit_id bigint NOT NULL UNIQUE REFERENCES "AuditLog"(audit_id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (record_id, revision),
  FOREIGN KEY (record_id, policy_key) REFERENCES "TrainingEvidenceState"(record_id, policy_key),
  FOREIGN KEY (record_id, previous_revision) REFERENCES "TrainingEvidenceEvent"(record_id, revision),
  FOREIGN KEY (review_id, actor_user_id) REFERENCES "TrainingEvidenceReview"(review_id, actor_user_id),
  FOREIGN KEY (policy_key, rule_key) REFERENCES "TrainingPolicyRule"(policy_key, rule_key),
  CHECK ((revision = 1 AND previous_revision IS NULL AND operation = 'confirm')
    OR (revision > 1 AND previous_revision IS NOT NULL AND previous_revision = revision - 1
        AND operation IN ('correct', 'revoke') AND reason IS NOT NULL)),
  CHECK ((operation = 'revoke') = (effect_status = 'revoked')),
  CHECK ((entry IS NULL) = (effect_status = 'revoked')),
  CHECK (effect_status = 'confirmed' OR points IS NULL),
  CHECK ((rule_key IS NULL) = (evidence_id IS NULL)),
  CHECK (rule_key IS NULL OR (effect_status = 'confirmed' AND points IS NOT NULL))
);

ALTER TABLE "TrainingEvidenceState" ADD CONSTRAINT training_evidence_current_revision
  FOREIGN KEY (record_id, current_revision) REFERENCES "TrainingEvidenceEvent"(record_id, revision)
  DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION function7_evidence_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Training evidence history is immutable';
END
$$;

CREATE TRIGGER training_evidence_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON "TrainingEvidenceEvent" FOR EACH STATEMENT EXECUTE FUNCTION function7_evidence_history_immutable();

CREATE FUNCTION function7_evidence_state_advance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_revision <> OLD.current_revision + 1
    OR to_jsonb(NEW) - 'current_revision' IS DISTINCT FROM to_jsonb(OLD) - 'current_revision' THEN
    RAISE EXCEPTION 'Evidence identity is immutable and its revision must advance by one';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER training_evidence_state_advance BEFORE UPDATE ON "TrainingEvidenceState"
  FOR EACH ROW EXECUTE FUNCTION function7_evidence_state_advance();

ALTER TABLE "TrainingEvidenceReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TrainingEvidenceState" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TrainingEvidenceEvent" ENABLE ROW LEVEL SECURITY;

INSERT INTO schema_migrations(name) VALUES ('021_function7_training_evidence') ON CONFLICT DO NOTHING;
COMMIT;
