-- Migration 010: per-user notification preferences (UC-17, Settings -> Notifications).
-- Run after migrations 001-009. Safe to apply more than once. One row per user; a user with no row gets the defaults.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"User"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: User table does not exist';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "NotificationPreference" (
    user_id TEXT PRIMARY KEY REFERENCES "User"(user_id) ON DELETE CASCADE,
    -- { "<type>": { "inApp": bool, "email": bool, "push": bool } } for the six types; validated by the server.
    matrix JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(matrix) = 'object'),
    mark_read_on_open BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO schema_migrations (name)
VALUES ('010_notification_preferences')
ON CONFLICT (name) DO NOTHING;

COMMIT;
