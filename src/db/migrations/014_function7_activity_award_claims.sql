BEGIN;

-- A Recognition with an explicit internal activity relationship is conflicting
-- evidence for that pair. It cannot be adopted as an internal award source.
CREATE OR REPLACE VIEW "ActivityAwardCandidate" AS
    SELECT r.user_id AS student_id, r.activity_id, t.score_id, 'participation'::text AS source
    FROM "TrainingScore" t JOIN "Participation" p USING (participation_id)
    JOIN "Registration" r USING (registration_id)
    UNION
    SELECT rec.student_user_id, linked.activity_id, t.score_id, 'recognition'
    FROM "TrainingScore" t JOIN "Recognition" rec USING (recognition_id)
    JOIN "Appeal" ap USING (appeal_id)
    LEFT JOIN "Registration" r ON r.registration_id = ap.registration_id
    CROSS JOIN LATERAL (VALUES (ap.activity_id), (r.activity_id)) AS linked(activity_id)
    WHERE linked.activity_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS "ActivityScoreAwardClaim" (
    student_id text NOT NULL REFERENCES "Student" (user_id),
    activity_id text NOT NULL REFERENCES "Activity" (activity_id),
    state text NOT NULL CHECK (state IN ('claimed', 'quarantined')),
    score_id bigint UNIQUE REFERENCES "TrainingScore" (score_id),
    origin text CHECK (origin IN ('participation', 'internal_appeal')),
    appeal_id bigint UNIQUE REFERENCES "Appeal" (appeal_id),
    approval_ref text CHECK (btrim(approval_ref) <> ''),
    fixed_points numeric(8,2) CHECK (fixed_points >= 0 AND fixed_points <> 'NaN'::numeric),
    policy_version_id bigint,
    criterion_id bigint,
    semester_id integer,
    PRIMARY KEY (student_id, activity_id),
    FOREIGN KEY (policy_version_id, criterion_id, semester_id)
        REFERENCES "ScoringPolicyVersion" (policy_version_id, criterion_id, semester_id) MATCH FULL,
    CHECK (CASE state WHEN 'claimed' THEN score_id IS NOT NULL AND origin IS NOT NULL
        AND (appeal_id IS NOT NULL) = (origin = 'internal_appeal')
        AND approval_ref IS NOT NULL AND fixed_points IS NOT NULL AND policy_version_id IS NOT NULL
    ELSE score_id IS NULL AND origin IS NULL AND appeal_id IS NULL
        AND approval_ref IS NULL AND fixed_points IS NULL AND policy_version_id IS NULL END)
);

CREATE INDEX IF NOT EXISTS function7_award_claim_activity ON "ActivityScoreAwardClaim" (activity_id, student_id);

-- Keep every legacy record. Quarantine only unambiguous duplicate Participation
-- links. Possible internal Recognition conflicts are also withheld by the reader.
INSERT INTO "ActivityScoreAwardClaim" (student_id, activity_id, state)
SELECT c.student_id, c.activity_id, 'quarantined'
FROM "ActivityAwardCandidate" c JOIN "Student" st ON st.user_id = c.student_id
WHERE c.source = 'participation'
GROUP BY c.student_id, c.activity_id HAVING count(*) > 1
ON CONFLICT (student_id, activity_id) DO NOTHING;

CREATE OR REPLACE FUNCTION function7_validate_activity_award_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.state = 'quarantined' THEN RETURN NEW; END IF;
    PERFORM 1 FROM "Activity" WHERE activity_id = NEW.activity_id FOR UPDATE;
    IF (SELECT count(*) FROM "ActivityAwardCandidate" c
        WHERE c.activity_id = NEW.activity_id AND c.student_id = NEW.student_id) <> 1
        OR NOT EXISTS (
            SELECT FROM "TrainingScore" t JOIN "Participation" p USING (participation_id)
            JOIN "Registration" r USING (registration_id) JOIN "Activity" a USING (activity_id)
            WHERE t.score_id = NEW.score_id AND r.activity_id = NEW.activity_id AND r.user_id = NEW.student_id
                AND a.scoring_semester_id = t.semester_id AND r.status = 'confirmed' AND p.invalidated_at IS NULL
                AND (t.policy_version_id, t.criterion_id, t.semester_id) = (NEW.policy_version_id, NEW.criterion_id, NEW.semester_id)
                AND t.base_points = NEW.fixed_points AND t.weighted_points = NEW.fixed_points
                AND t.points_awarded = NEW.fixed_points
                AND NOT EXISTS (SELECT FROM "ScoreChange" sc WHERE sc.score_id = t.score_id)
        ) THEN
        RAISE EXCEPTION 'Activity award claim requires one compatible initial score' USING ERRCODE = '23514';
    END IF;
    IF NEW.origin = 'internal_appeal' AND NOT EXISTS (
        SELECT FROM "Appeal" ap WHERE ap.appeal_id = NEW.appeal_id AND ap.status = 'approved'
            AND ap.activity_id = NEW.activity_id AND ap.submitted_by_user_id = NEW.student_id
            AND ap.type = 'score_correction' AND ap.issue_type = 'missing_score'
    ) THEN
        RAISE EXCEPTION 'Activity award claim requires an approved internal missing-score appeal' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION function7_protect_activity_award_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Activity award claims are immutable' USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS function7_activity_award_claim_insert ON "ActivityScoreAwardClaim";
CREATE TRIGGER function7_activity_award_claim_insert BEFORE INSERT ON "ActivityScoreAwardClaim"
    FOR EACH ROW EXECUTE FUNCTION function7_validate_activity_award_claim();
DROP TRIGGER IF EXISTS function7_activity_award_claim_immutable ON "ActivityScoreAwardClaim";
CREATE TRIGGER function7_activity_award_claim_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "ActivityScoreAwardClaim"
    FOR EACH STATEMENT EXECUTE FUNCTION function7_protect_activity_award_claim();

INSERT INTO schema_migrations (name) VALUES ('014_function7_activity_award_claims') ON CONFLICT DO NOTHING;
COMMIT;
