BEGIN;

CREATE TABLE IF NOT EXISTS "ParticipationConfirmationReplay" (
    activity_id text NOT NULL,
    actor_user_id text NOT NULL REFERENCES "User" (user_id),
    review_token text NOT NULL CHECK (review_token ~ '^[A-Za-z0-9_-]{43}$'),
    request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{43}$'),
    version integer NOT NULL,
    unchanged boolean NOT NULL,
    PRIMARY KEY (activity_id, actor_user_id, review_token),
    FOREIGN KEY (activity_id, version) REFERENCES "ParticipationListVersion" (activity_id, version)
);

CREATE OR REPLACE FUNCTION function7_protect_confirmation_replay() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Participation confirmation receipts are immutable' USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS function7_confirmation_replay_immutable ON "ParticipationConfirmationReplay";
CREATE TRIGGER function7_confirmation_replay_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON "ParticipationConfirmationReplay"
    FOR EACH STATEMENT EXECUTE FUNCTION function7_protect_confirmation_replay();

INSERT INTO schema_migrations (name) VALUES ('015_function7_participation_replays') ON CONFLICT DO NOTHING;
COMMIT;
