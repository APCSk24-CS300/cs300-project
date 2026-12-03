-- Migration 001: the table that records which migrations ran (constitution Principle VII, amendment 2.0.1).
-- Safe to run more than once. Every later migration inserts its own row in the same transaction as its changes.
--   psql -v ON_ERROR_STOP=1 -d myHCMUS -f db/migrations/001_schema_migrations.sql   (normally run by db/migrate.sh)

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY CHECK (btrim(name) <> ''),
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO schema_migrations (name) VALUES ('001_schema_migrations') ON CONFLICT (name) DO NOTHING;

COMMIT;
