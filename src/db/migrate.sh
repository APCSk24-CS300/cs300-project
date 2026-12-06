#!/bin/sh
# Applies every numbered file of src/db/migrations, in name order, to one database (constitution Principle VII, 2.0.1).
# A migration already recorded in schema_migrations is skipped; every file is idempotent anyway, and records itself in the
# same transaction as its changes. Stops at the first error.
#
# Connection: the usual libpq variables (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGSSLMODE) or the Docker init defaults.
#   MIGRATE_DB   database name (default myHCMUS)
#   MIGRATE_DIR  folder with the NNN_*.sql files (default: migrations next to this script)
#   MIGRATE_UNTIL  apply only files numbered up to this one, for example 007 (default: all)
# Examples:
#   sh db/migrate.sh                                  (local, uses PG* variables)
#   MIGRATE_DB=postgres sh db/migrate.sh              (Supabase: set PGHOST/PGUSER/PGPASSWORD/PGSSLMODE first)
set -eu

DB="${MIGRATE_DB:-myHCMUS}"
DIR="${MIGRATE_DIR:-$(cd "$(dirname "$0")" && pwd)/migrations}"
PSQL="psql -v ON_ERROR_STOP=1 -X --dbname $DB"
[ -n "${POSTGRES_USER:-}" ] && [ -z "${PGUSER:-}" ] && PSQL="$PSQL --username $POSTGRES_USER"

applied() {
    # Empty answer when schema_migrations does not exist yet (before migration 001) or the name is not recorded.
    if [ "$($PSQL -At -c "SELECT to_regclass('schema_migrations') IS NOT NULL")" = "t" ]; then
        $PSQL -At -c "SELECT name FROM schema_migrations WHERE name = '$1'"
    fi
}

count=0
for file in "$DIR"/[0-9][0-9][0-9]_*.sql; do
    [ -e "$file" ] || { echo "no migration files in $DIR" >&2; exit 1; }
    name="$(basename "$file" .sql)"
    if [ -n "${MIGRATE_UNTIL:-}" ] && [ "$(expr "${name%%_*}" + 0)" -gt "$(expr "$MIGRATE_UNTIL" + 0)" ]; then
        echo "later  $name (after MIGRATE_UNTIL=$MIGRATE_UNTIL)"
        continue
    fi
    if [ -n "$(applied "$name")" ]; then
        echo "skip   $name (recorded)"
        continue
    fi
    echo "apply  $name"
    $PSQL -q -f "$file"
    count=$((count + 1))
done
echo "migrations done: $count applied on $DB"
