BEGIN;

-- The snapshot is the durable source for historical reads. It has no foreign keys
-- to mutable session, roster or attendance records.
CREATE OR REPLACE FUNCTION function7_valid_participation_snapshot(snapshot jsonb, activity text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE WHEN snapshot->>'schemaVersion' = '1'
        AND snapshot->'evidence'->'activity'->>'activityId' = activity
        AND jsonb_typeof(snapshot->'evidence'->'registrations') = 'array'
        AND jsonb_typeof(snapshot->'evidence'->'sessions') = 'array'
        AND jsonb_typeof(snapshot->'evidence'->'policy') = 'object'
        AND jsonb_typeof(snapshot->'evidence'->'awards') = 'object'
        AND jsonb_typeof(snapshot->'participants') = 'array'
        AND jsonb_typeof(snapshot->'sessions') = 'array'
    THEN (
        WITH sessions AS (
            SELECT value->>'sessionId' AS id FROM jsonb_array_elements(snapshot->'sessions')
        ), evidence_sessions AS (
            SELECT value->>'sessionId' AS id, value->'members' AS members,
                   value->'saved' = 'true'::jsonb AND value->'valid' = 'true'::jsonb AS valid
            FROM jsonb_array_elements(snapshot->'evidence'->'sessions')
        ), registrations AS (
            SELECT value->>'registrationId' AS id, value->>'studentNumber' AS student_id,
                   value->'sessionIds' AS qualifying_sessions
            FROM jsonb_array_elements(snapshot->'evidence'->'registrations')
        ), attendance AS (
            SELECT s.id AS session_id, m.value->>'registrationId' AS registration_id, m.value->>'studentNumber' AS student_id
            FROM evidence_sessions s CROSS JOIN LATERAL jsonb_array_elements(s.members) m
        ), eligibility AS (
            SELECT r.id, r.student_id, count(a.session_id) AS attended_count
            FROM registrations r LEFT JOIN attendance a ON a.registration_id = r.id
            GROUP BY r.id, r.student_id
            HAVING count(a.session_id) >= (snapshot->'evidence'->'activity'->>'minimum')::integer
        ), participants AS (
            SELECT value->'student'->>'registrationId' AS registration_id,
                   value->'student'->>'studentNumber' AS student_id,
                   value->'attendedSessionIds' AS attended_sessions,
                   value->'attendedCount' AS attended_count
            FROM jsonb_array_elements(snapshot->'participants')
        )
        SELECT (SELECT count(*) > 0 AND count(*) = count(DISTINCT id)
                       AND bool_and(id ~ '^[1-9][0-9]*$') FROM sessions)
            AND (SELECT count(*) = count(DISTINCT id) FROM evidence_sessions)
            AND NOT EXISTS (SELECT FROM sessions FULL JOIN evidence_sessions e USING (id)
                            WHERE sessions.id IS NULL OR e.valid IS DISTINCT FROM true)
            AND (SELECT count(*) = count(DISTINCT id) AND count(*) = count(DISTINCT student_id) FROM registrations)
            AND NOT EXISTS (SELECT FROM registrations r WHERE r.id !~ '^[1-9][0-9]*$' OR btrim(r.student_id) = ''
                OR CASE WHEN jsonb_typeof(r.qualifying_sessions) = 'array' THEN
                    jsonb_array_length(r.qualifying_sessions) = 0 OR EXISTS (
                        SELECT FROM jsonb_array_elements_text(r.qualifying_sessions) AS qualifying(id)
                        LEFT JOIN sessions USING (id) WHERE sessions.id IS NULL)
                    OR (SELECT count(*) <> count(DISTINCT id) FROM jsonb_array_elements_text(r.qualifying_sessions) AS qualifying(id))
                ELSE true END)
            AND NOT EXISTS (SELECT FROM attendance GROUP BY session_id, registration_id HAVING count(*) > 1)
            AND NOT EXISTS (SELECT FROM attendance a LEFT JOIN registrations r ON r.id = a.registration_id AND r.student_id = a.student_id
                            WHERE r.id IS NULL OR NOT r.qualifying_sessions ? a.session_id)
            AND (SELECT count(*) = count(DISTINCT registration_id)
                        AND count(*) = count(DISTINCT student_id) FROM participants)
            AND NOT EXISTS (SELECT FROM eligibility e FULL JOIN participants p ON e.id = p.registration_id
                            WHERE e.id IS NULL OR p.registration_id IS NULL OR e.student_id IS DISTINCT FROM p.student_id
                                OR to_jsonb(e.attended_count) IS DISTINCT FROM p.attended_count)
            AND NOT EXISTS (
                SELECT FROM participants p WHERE p.registration_id !~ '^[1-9][0-9]*$' OR btrim(p.student_id) = ''
                    OR CASE WHEN jsonb_typeof(p.attended_sessions) = 'array' THEN
                        p.attended_count IS DISTINCT FROM to_jsonb(jsonb_array_length(p.attended_sessions))
                        OR EXISTS (SELECT FROM jsonb_array_elements_text(p.attended_sessions) AS attended(id)
                                   LEFT JOIN attendance a ON a.session_id = attended.id AND a.registration_id = p.registration_id
                                   WHERE a.session_id IS NULL)
                        OR (SELECT count(*) <> count(DISTINCT id) FROM jsonb_array_elements_text(p.attended_sessions) AS attended(id))
                    ELSE true END
            )
    ) ELSE false END;
$$;

CREATE TABLE IF NOT EXISTS "ParticipationListVersion" (
    activity_id text NOT NULL REFERENCES "Activity" (activity_id),
    version integer NOT NULL CHECK (version > 0),
    previous_version integer GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED,
    confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(confirmed_at)),
    confirmed_by_user_id text NOT NULL REFERENCES "User" (user_id),
    confirmed_by_name text NOT NULL,
    initial_late boolean,
    evidence_key text NOT NULL CHECK (evidence_key ~ '^[A-Za-z0-9_-]{43}$'),
    review_token text NOT NULL CHECK (review_token ~ '^[A-Za-z0-9_-]{43}$'),
    audit_id bigint NOT NULL UNIQUE REFERENCES "AuditLog" (audit_id),
    activity_title text NOT NULL,
    completed_at timestamptz NOT NULL CHECK (isfinite(completed_at)),
    scoring_semester_id integer NOT NULL REFERENCES "Semester" (semester_id),
    minimum_attended_sessions integer NOT NULL CHECK (minimum_attended_sessions > 0),
    snapshot jsonb NOT NULL,
    PRIMARY KEY (activity_id, version),
    UNIQUE (activity_id, confirmed_by_user_id, review_token),
    FOREIGN KEY (activity_id, previous_version) REFERENCES "ParticipationListVersion" (activity_id, version),
    CHECK (confirmed_at >= completed_at),
    CHECK (CASE WHEN version = 1 THEN initial_late IS NOT DISTINCT FROM (confirmed_at > completed_at + interval '120 hours')
                ELSE initial_late IS NULL END),
    CHECK (function7_valid_participation_snapshot(snapshot, activity_id) IS TRUE),
    CHECK (minimum_attended_sessions <= jsonb_array_length(snapshot->'sessions')
           AND to_jsonb(minimum_attended_sessions) IS NOT DISTINCT FROM snapshot->'evidence'->'activity'->'minimum')
);

CREATE OR REPLACE FUNCTION function7_protect_participation_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Participation List versions are immutable' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT FROM "AuditLog" a WHERE a.audit_id = NEW.audit_id
        AND a.actor_user_id = NEW.confirmed_by_user_id AND a.entity_id = NEW.activity_id
        AND a.entity_type = 'ParticipationListVersion' AND a.action = 'participation.list.confirm') THEN
        RAISE EXCEPTION 'Participation List version requires its scoped confirmation audit' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS function7_participation_version_insert ON "ParticipationListVersion";
CREATE TRIGGER function7_participation_version_insert BEFORE INSERT ON "ParticipationListVersion"
    FOR EACH ROW EXECUTE FUNCTION function7_protect_participation_version();
DROP TRIGGER IF EXISTS function7_participation_version_immutable ON "ParticipationListVersion";
CREATE TRIGGER function7_participation_version_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "ParticipationListVersion"
    FOR EACH STATEMENT EXECUTE FUNCTION function7_protect_participation_version();

INSERT INTO schema_migrations (name) VALUES ('013_function7_participation_versions') ON CONFLICT DO NOTHING;
COMMIT;
