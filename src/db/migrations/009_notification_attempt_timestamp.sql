-- Migration 009: notification delivery attempts, leases, and retry metadata (UC-17).
-- Run after migrations 001-008. Safe to apply more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"NotificationDelivery"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: NotificationDelivery table does not exist';
    END IF;
END $$;

ALTER TABLE "NotificationDelivery"
    ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS claim_token TEXT,
    ADD COLUMN IF NOT EXISTS claimed_until TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'notification_delivery_claim_pair'
          AND conrelid = '"NotificationDelivery"'::regclass
    ) THEN
        ALTER TABLE "NotificationDelivery"
            ADD CONSTRAINT notification_delivery_claim_pair
            CHECK ((claim_token IS NULL) = (claimed_until IS NULL));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS notification_delivery_pending_claim
    ON "NotificationDelivery" (status, delivery_id)
    WHERE status IN ('pending', 'retrying') AND attempt_count < 3;

INSERT INTO schema_migrations (name)
VALUES ('009_notification_attempt_timestamp')
ON CONFLICT (name) DO NOTHING;

COMMIT;
