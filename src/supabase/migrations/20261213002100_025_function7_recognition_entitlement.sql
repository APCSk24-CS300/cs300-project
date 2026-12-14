BEGIN;

CREATE TABLE IF NOT EXISTS "RecognitionEntitlement" (
    score_id bigint PRIMARY KEY REFERENCES "TrainingScore"(score_id),
    student_id text NOT NULL REFERENCES "Student"(user_id),
    occurrence_ref text NOT NULL CHECK (occurrence_ref = btrim(occurrence_ref) AND length(occurrence_ref) BETWEEN 1 AND 200),
    entitlement_ref text NOT NULL CHECK (entitlement_ref = btrim(entitlement_ref) AND entitlement_ref <> ''),
    policy_key text NOT NULL,
    interpretation_revision text NOT NULL CHECK (btrim(interpretation_revision) <> ''),
    rule_key text NOT NULL,
    FOREIGN KEY (policy_key,rule_key) REFERENCES "TrainingPolicyRule"(policy_key,rule_key),
    UNIQUE (student_id,occurrence_ref,entitlement_ref)
);

CREATE OR REPLACE FUNCTION function7_validate_recognition_entitlement() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM public."TrainingScore" t JOIN public."Recognition" r USING (recognition_id)
        JOIN public."Appeal" a USING (appeal_id)
        JOIN public."RecognitionRequestDetail" d USING (appeal_id)
        JOIN public."SemesterTrainingPolicy" p ON p.semester_id=t.semester_id
        WHERE t.score_id=NEW.score_id AND r.student_user_id=NEW.student_id
            AND a.submitted_by_user_id=NEW.student_id AND a.type='recognition' AND a.status='approved'
            AND a.activity_id IS NULL AND NOT d.is_internal AND r.occurred_at=d.occurred_at
            AND isfinite(r.occurred_at) AND d.target_semester_id=t.semester_id
            AND (p.policy_key,p.interpretation_revision)=(NEW.policy_key,NEW.interpretation_revision)
    ) THEN
        RAISE EXCEPTION 'Recognition entitlement requires compatible approved lineage' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END
$$;

CREATE OR REPLACE TRIGGER recognition_entitlement_validate BEFORE INSERT ON "RecognitionEntitlement"
    FOR EACH ROW EXECUTE FUNCTION function7_validate_recognition_entitlement();
CREATE OR REPLACE FUNCTION function7_protect_recognition_entitlement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Recognition entitlements are immutable' USING ERRCODE='23514';
END
$$;
CREATE OR REPLACE TRIGGER recognition_entitlement_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "RecognitionEntitlement"
    FOR EACH STATEMENT EXECUTE FUNCTION function7_protect_recognition_entitlement();
ALTER TABLE "RecognitionEntitlement" ENABLE ROW LEVEL SECURITY;

INSERT INTO schema_migrations(name) VALUES ('025_function7_recognition_entitlement') ON CONFLICT DO NOTHING;
COMMIT;
