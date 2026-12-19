-- UC-17 notification migration constraint smoke test.
-- Run after migrations 001-009 on a development database.

BEGIN;

DO $$
DECLARE
    missing text;
BEGIN
    SELECT string_agg(column_name, ', ')
    INTO missing
    FROM (
        SELECT 'event_key' AS column_name
        UNION ALL SELECT 'target_type'
        UNION ALL SELECT 'target_id'
    ) expected
    WHERE NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'Notification'
          AND column_name = expected.column_name
    );
    IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'Missing UC-17 Notification columns: %', missing;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE tablename = 'Notification'
          AND indexname = 'notification_recipient_event_unique'
    ) THEN
        RAISE EXCEPTION 'Missing UC-17 event deduplication index';
    END IF;
END $$;

DO $$
DECLARE
    missing text;
BEGIN
    SELECT string_agg(column_name, ', ')
    INTO missing
    FROM (
        SELECT 'last_attempt_at' AS column_name
        UNION ALL SELECT 'claim_token'
        UNION ALL SELECT 'claimed_until'
    ) expected
    WHERE NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'NotificationDelivery'
          AND column_name = expected.column_name
    );
    IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'Missing notification delivery attempt columns: %', missing;
    END IF;
END $$;

ROLLBACK;
