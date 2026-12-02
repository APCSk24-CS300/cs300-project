-- Migration 007: attachments of an activity (specs/007-activity-management D-050, D-051, D-063): downloadable files and the images used inside
-- rich text. The bytes live outside PostgreSQL (the server's ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY); this table keeps the record. A delete is a
-- soft delete (deleted_at), and a deleted attachment is never served. Caps per activity (10 files, 20 inline images) are checked by the server
-- under a lock on the activity row, not here.
-- Run after migrations 003 and 006 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"Activity"') IS NULL OR to_regclass('"User"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: "Activity" or "User" does not exist';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ActivityAttachment" (
    attachment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activity_id TEXT NOT NULL REFERENCES "Activity"(activity_id),
    file_name TEXT NOT NULL CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 255),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')),
    size_bytes INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    storage_key TEXT NOT NULL UNIQUE,
    is_inline BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by TEXT NOT NULL REFERENCES "User"(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL,
    CHECK (NOT is_inline OR mime_type IN ('image/png', 'image/jpeg', 'image/webp'))
);

CREATE INDEX IF NOT EXISTS activity_attachment_activity ON "ActivityAttachment" (activity_id) WHERE deleted_at IS NULL;

-- Recorded in the same transaction as the changes above (constitution Principle VII).
INSERT INTO schema_migrations (name) VALUES ('007_activity_attachments') ON CONFLICT (name) DO NOTHING;

COMMIT;
