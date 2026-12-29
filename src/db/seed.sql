-- Activate the complete development/demo dataset on a fresh schema.
-- Run from any directory: psql -d myHCMUS -f /path/to/seed.sql
-- Apply schema.sql first; optionally apply ai_schema.sql before this file.
-- All data is embedded in the three subscripts; no CSV files are required.
-- Conflicts fail and roll back the entire seed.
\set ON_ERROR_STOP on
\set without_legacy_score_fixtures false
\getenv without_legacy_score_fixtures F7_F10_WITHOUT_LEGACY_SCORE_FIXTURES
-- Optional reference data for a fresh, controlled Handbook D1 acceptance database.
\set handbook_d1_demo false
\getenv handbook_d1_demo F7_F10_HANDBOOK_D1_DEMO

BEGIN;

\if :handbook_d1_demo
\set demo_award_max 25
\else
\set demo_award_max 10
\endif

\ir seed_lookups_and_junctions.sql
\ir seed_entities.sql

-- Junction foreign keys require the entity rows to exist first.
SELECT pg_temp.seed_junctions(:'without_legacy_score_fixtures'::boolean);
DROP FUNCTION pg_temp.seed_junctions(boolean);
\ir seed_ai.sql

COMMIT;
