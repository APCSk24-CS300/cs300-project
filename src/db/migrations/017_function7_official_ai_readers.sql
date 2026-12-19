BEGIN;

-- The AI schema is optional in local PostgreSQL. Retain the existing view owners and grants.
DO $migration$
BEGIN
    IF to_regclass('ai_my_registration_v') IS NOT NULL THEN
        CREATE OR REPLACE VIEW ai_my_registration_v WITH (security_invoker = false) AS
        SELECT r.user_id, a.title AS activity_title, r.status, r.registered_at, r.confirmed_at,
               CASE WHEN latest.snapshot IS NULL THEN (
                   SELECT count(*) FROM "Attendance" t WHERE t.registration_id = r.registration_id AND t.status = 'attended'
               ) ELSE (
                   SELECT count(*) FROM jsonb_array_elements(latest.snapshot->'evidence'->'sessions') AS session(value)
                   WHERE EXISTS (SELECT FROM jsonb_array_elements(session.value->'members') AS member(value)
                                 WHERE member.value->>'registrationId' = r.registration_id::text
                                   AND member.value->>'studentNumber' = r.user_id)
               ) END AS sessions_attended,
               CASE WHEN latest.snapshot IS NULL THEN (
                   SELECT count(*) FROM "ActivitySchedule" s WHERE s.activity_id = r.activity_id
               ) ELSE jsonb_array_length(latest.snapshot->'sessions')::bigint END AS sessions_total,
               r.activity_id
        FROM "Registration" r
        JOIN "Activity" a ON a.activity_id = r.activity_id
        LEFT JOIN LATERAL (
            SELECT snapshot FROM "ParticipationListVersion" WHERE activity_id = r.activity_id ORDER BY version DESC LIMIT 1
        ) latest ON true;
    END IF;

    IF to_regclass('ai_my_score_v') IS NOT NULL THEN
        CREATE OR REPLACE VIEW ai_my_score_v WITH (security_invoker = false) AS
        SELECT r.user_id, ts.semester_id, sc.code AS criterion_code, sc.name AS criterion_name, ts.points_awarded
        FROM "TrainingScore" ts
        JOIN "Participation" p ON p.participation_id = ts.participation_id
        JOIN "Registration" r ON r.registration_id = p.registration_id
        JOIN "ScoreCriterion" sc ON sc.criterion_id = ts.criterion_id
        WHERE p.invalidated_at IS NULL OR NOT EXISTS (
            SELECT FROM "ActivityScoreAwardClaim" c
            WHERE c.score_id = ts.score_id AND c.state = 'claimed' AND c.origin = 'participation'
        );
    END IF;
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('017_function7_official_ai_readers') ON CONFLICT DO NOTHING;
COMMIT;
