#!/bin/sh
# First-start initialisation for the Compose `db` service (runs once, on an empty data volume).
# Applies the documented order from src/db/README.md:
#   schema.sql (creates and connects to "myHCMUS") → ai_schema.sql → seed.sql → hub_schema.sql → registration_schema.sql →
#   migrations/ up to 007 (migrate.sh, each one recorded in schema_migrations) → activity_discovery_schema.sql → the later migrations
#   (008 needs the discovery permission, spec 008 D-015)
# Test scripts (*_test.sql) are never run here. The SQL files are mounted read-only at /myhcmus-db.
set -eu

PSQL="psql -v ON_ERROR_STOP=1 --username $POSTGRES_USER"

$PSQL --dbname postgres -f /myhcmus-db/schema.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/ai_schema.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/seed.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/hub_schema.sql
$PSQL --dbname myHCMUS -f /myhcmus-db/registration_schema.sql
MIGRATE_DB=myHCMUS MIGRATE_STAGE=base sh /myhcmus-db/migrate.sh
$PSQL --dbname myHCMUS -f /myhcmus-db/activity_discovery_schema.sql
MIGRATE_DB=myHCMUS sh /myhcmus-db/migrate.sh

echo "myHCMUS: schema, AI schema, seed, hub schema, registration schema, numbered migrations and discovery schema applied"
