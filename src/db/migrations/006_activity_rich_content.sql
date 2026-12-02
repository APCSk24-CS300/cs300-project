-- Migration 006: rich content for activity descriptions and announcement messages (specs/007-activity-management D-046).
-- Adds a JSONB column for the Tiptap document next to the existing plain-text columns. "Activity".description and
-- "ActivityAnnouncement".body stay as the server-written plain-text copy (notifications, search, the CSV import and the AI view keep
-- using them), so "body" is still NOT NULL and non-blank. Rows written before this migration have no document; the server returns
-- their text as paragraphs, so nothing is back-filled here.
-- Run after migration 003 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"ActivityAnnouncement"') IS NULL OR to_regclass('"Activity"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: "Activity" or "ActivityAnnouncement" does not exist';
    END IF;
END $$;

ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS description_doc JSONB NULL;
ALTER TABLE "ActivityAnnouncement" ADD COLUMN IF NOT EXISTS body_doc JSONB NULL;

-- Recorded in the same transaction as the changes above (constitution Principle VII).
INSERT INTO schema_migrations (name) VALUES ('006_activity_rich_content') ON CONFLICT (name) DO NOTHING;

COMMIT;
