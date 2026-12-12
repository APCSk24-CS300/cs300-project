#!/bin/sh
# First-start initialisation for the Compose `db` service (runs once, on an empty data volume).
# Applies the documented order from src/db/README.md:
#   schema.sql (creates and connects to "myHCMUS") → ai_schema.sql → seed/seed.sql →
#   migrations/ (migrate.sh, each one recorded in schema_migrations)
# Test scripts (tests/*_test.sql) are never run here. The SQL files are mounted read-only at /myhcmus-db.
set -eu

PSQL="psql -v ON_ERROR_STOP=1 --username $POSTGRES_USER"

$PSQL --dbname postgres -f /myhcmus-db/schema.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/ai_schema.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/seed/seed.sql
MIGRATE_DB=myHCMUS sh /myhcmus-db/migrate.sh

echo "myHCMUS: schema, AI schema, seed and numbered migrations applied"
