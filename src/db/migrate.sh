#!/bin/sh
# Numbered local releases use a pinned plan. Run from the database container or
# via loopback PostgreSQL with the migration owner. SQL files own their transactions.
set -eu

root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
db=${MIGRATE_DB:-myHCMUS}
mode=${1:-apply}
stage=${MIGRATE_STAGE:-all}
case "$mode:$stage" in
    apply:base|apply:all|verify:all) ;;
    *) echo 'Usage: migrate.sh [apply|verify], with MIGRATE_STAGE=base for fresh initialization only' >&2; exit 2 ;;
esac
if [ -n "${MIGRATE_DIR:-}${MIGRATE_UNTIL:-}" ]; then
    echo 'Use the versioned plan and MIGRATE_STAGE=base for the discovery bootstrap boundary' >&2
    exit 2
fi

# Stage and hash the bytes that psql will execute, including already recorded
# artifacts. Normalize newline conversion by Windows worktrees before hashing.
umask 077
scratch=$(mktemp -d)
cleanup() {
    rm -f "$scratch"/migrations/*.sql "$scratch"/*.sql "$scratch"/plan.tsv "$scratch"/planned "$scratch"/discovered
    if [ -d "$scratch/migrations" ]; then rmdir "$scratch/migrations"; fi
    rmdir "$scratch"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cd "$scratch"
sed 's/\r$//' "$root/migration-plan-v1.tsv" "$root/migration-plan-v2.tsv" \
    "$root/migration-plan-v3.tsv" "$root/migration-plan-v4.tsv" "$root/migration-plan-v5.tsv" \
    "$root/migration-plan-v6.tsv" "$root/migration-plan-v7.tsv" "$root/migration-plan-v8.tsv" \
    "$root/migration-plan-v9.tsv" "$root/migration-plan-v10.tsv" "$root/migration-plan-v11.tsv" \
    "$root/migration-plan-v12.tsv" "$root/migration-plan-v13.tsv" "$root/migration-plan-v14.tsv" "$root/migration-plan-v15.tsv" \
    "$root/migration-plan-v16.tsv" "$root/migration-plan-v17.tsv" "$root/migration-plan-v18.tsv" \
    "$root/migration-plan-v19.tsv" "$root/migration-plan-v20.tsv" "$root/migration-plan-v21.tsv" \
    "$root/migration-plan-v22.tsv" "$root/migration-plan-v23.tsv" "$root/migration-plan-v24.tsv" \
    "$root/migration-plan-v25.tsv" "$root/migration-plan-v26.tsv" "$root/migration-plan-v27.tsv" \
    "$root/migration-plan-v28.tsv" "$root/migration-plan-v29.tsv" "$root/migration-plan-v30.tsv" "$root/migration-plan-v31.tsv" "$root/migration-plan-v32.tsv" > plan.tsv
mkdir migrations
while IFS='|' read -r name phase origins digest; do
    case "$name" in
        [0-9][0-9][0-9]_*) ;;
        *) echo "Invalid planned migration name: $name" >&2; exit 2 ;;
    esac
    case "$name" in
        *[!a-z0-9_]*) echo "Invalid planned migration name: $name" >&2; exit 2 ;;
    esac
    sed 's/\r$//' "$root/migrations/$name.sql" > "migrations/$name.sql"
    printf '%s  %s\n' "$digest" "migrations/$name.sql" | sha256sum -c --status ||
        { echo "Migration artifact checksum mismatch: $name" >&2; exit 2; }
    printf '%s\n' "$name" >> planned
done < plan.tsv
for file in "$root"/migrations/[0-9][0-9][0-9]_*.sql; do
    basename "$file" .sql
done > discovered
if [ "$(LC_ALL=C sort planned)" != "$(LC_ALL=C sort discovered)" ]; then
    echo 'Numbered migration inventory differs from the versioned plan' >&2
    exit 2
fi

cp "$root/migration-plan-preflight.sql" "$root/migration-plan-verify.sql" "$root/migration-plan-extension.sql" .
# 019 is the pinned source of the catalogue reference rows. Read those literals
# into temporary tables for comparison without executing 019 on a recorded database.
sed -n 's/^INSERT INTO "TrainingPolicy"(/INSERT INTO pg_temp.expected_policy(/p;
        s/^INSERT INTO "TrainingPolicySection"(/INSERT INTO pg_temp.expected_section(/p;
        s/^INSERT INTO "TrainingPolicyRule"(/INSERT INTO pg_temp.expected_rule(/p' \
    migrations/019_function7_training_policy.sql > catalogue.sql
emit_migration() {
    name=$1
    printf '%s\n' \
        "SELECT pg_temp.migration_is_pending('$name') AS run_migration \\gset" \
        '\if :run_migration'
    if [ "$name" = 026_ai_activity_training_section ]; then
        printf '%s\n' 'SELECT pg_temp.check_activity_view_replacement();'
    fi
    printf '%s\n' "\\echo apply $name" "\\ir migrations/$name.sql" \
        "SELECT pg_temp.check_migration_recorded('$name');" '\endif'
}
{
    printf '%s\n' '\ir migration-plan-preflight.sql'
    while IFS='|' read -r name phase origins digest; do
        [ "$mode" = apply ] || continue
        case "$stage:$phase" in
            base:base|all:base|all:core|all:ai) emit_migration "$name" ;;
        esac
    done < plan.tsv
    if [ "$stage" = all ]; then
        printf '%s\n' '\ir migration-plan-verify.sql'
        while IFS='|' read -r name phase origins digest; do
            if [ "$mode" = apply ] && [ "$phase" = extension ]; then emit_migration "$name"; fi
        done < plan.tsv
        printf '%s\n' '\ir migration-plan-extension.sql'
    fi
} > run.sql

if [ -n "${POSTGRES_USER:-}" ] && [ -z "${PGUSER:-}" ]; then
    set -- --username "$POSTGRES_USER"
else
    set --
fi
psql -q -X -v ON_ERROR_STOP=1 -v plan_mode="$mode" -v plan_stage="$stage" \
    --dbname "$db" "$@" -f run.sql
