BEGIN;

-- A disposable pre-merge E2 database can have 017 recorded before upstream's 009.
-- That 009 appends activity_id but also restores the legacy registration evidence.
DO $migration$
BEGIN
    IF to_regclass('ai_my_registration_v') IS NOT NULL AND NOT EXISTS (
        SELECT FROM pg_rewrite r JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = r.oid
        WHERE r.ev_class = to_regclass('ai_my_registration_v')
          AND d.refclassid = 'pg_class'::regclass AND d.refobjid = to_regclass('"ParticipationListVersion"')
    ) THEN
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
END $migration$;

INSERT INTO schema_migrations (name) VALUES ('018_function7_ai_registration_upgrade') ON CONFLICT DO NOTHING;
COMMIT;
