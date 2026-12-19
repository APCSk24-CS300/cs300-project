-- Migration 008: Notification Management (UC-17)
-- Adds generic notification targets and stable event keys for idempotent inbox creation.
-- Run after migrations 001-007. Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"Notification"') IS NULL OR to_regclass('"NotificationDelivery"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: Notification tables do not exist';
    END IF;
END $$;

ALTER TABLE "Notification"
    ADD COLUMN IF NOT EXISTS event_key TEXT,
    ADD COLUMN IF NOT EXISTS target_type TEXT,
    ADD COLUMN IF NOT EXISTS target_id TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'notification_target_type_valid'
          AND conrelid = '"Notification"'::regclass
    ) THEN
        ALTER TABLE "Notification"
            ADD CONSTRAINT notification_target_type_valid
            CHECK (target_type IS NULL OR target_type IN (
                'activity',
                'registration',
                'waiting_list',
                'request',
                'appeal',
                'participation_verification',
                'announcement'
            ));
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS notification_recipient_event_unique
    ON "Notification" (recipient_user_id, event_key)
    WHERE event_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS notification_recipient_created
    ON "Notification" (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notification_recipient_unread
    ON "Notification" (recipient_user_id, created_at DESC)
    WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS notification_target_lookup
    ON "Notification" (target_type, target_id)
    WHERE target_type IS NOT NULL AND target_id IS NOT NULL;

INSERT INTO schema_migrations (name)
VALUES ('008_notification_management')
ON CONFLICT (name) DO NOTHING;

COMMIT;
