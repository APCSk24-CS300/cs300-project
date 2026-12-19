BEGIN;

CREATE OR REPLACE FUNCTION public.function7_valid_participation_snapshot(snapshot jsonb, activity text)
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
            SELECT value->>'sessionId' AS id, value->'members' AS members, value->'mandatory' = 'true'::jsonb AS mandatory,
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
            -- Check saved attendance for mandatory sessions and certified legacy
            -- obligations independently. A proof cannot waive a configured session.
            WHERE NOT EXISTS (
                SELECT FROM evidence_sessions required WHERE required.mandatory AND NOT EXISTS (
                    SELECT FROM attendance present WHERE present.registration_id = r.id AND present.session_id = required.id)
            ) AND NOT EXISTS (
                SELECT FROM jsonb_array_elements(coalesce(snapshot->'evidence'->'ownerEligibility'->'required','[]'::jsonb)) proof
                CROSS JOIN LATERAL jsonb_array_elements_text(proof.value->'sessionIds') AS required(id)
                WHERE proof.value->>'registrationId' = r.id AND NOT EXISTS (
                    SELECT FROM attendance present WHERE present.registration_id = r.id AND present.session_id = required.id)
            )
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

-- Existing immutable versions must still be valid before recording the repair.
DO $validate$
BEGIN
  IF EXISTS (SELECT FROM public."ParticipationListVersion"
    WHERE public.function7_valid_participation_snapshot(snapshot, activity_id) IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'An existing Participation List version is incompatible with session eligibility validation';
  END IF;
END
$validate$;

INSERT INTO public.schema_migrations(name) VALUES ('036_uc21_snapshot_session_eligibility');
COMMIT;
