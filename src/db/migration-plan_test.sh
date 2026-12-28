#!/bin/sh
# Run as postgres on the Unix socket of a disposable PostgreSQL cluster.
# The two named databases must be new. Leave them in the temporary cluster for inspection.
set -eu
[ "${D31_DISPOSABLE_TEST:-}" = yes ] && [ -z "${PGHOST:-}${PGHOSTADDR:-}" ] || {
    echo 'Use the local socket of an explicitly disposable test cluster' >&2
    exit 2
}
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
export PGUSER=postgres

sql() {
    psql -XAtq -v ON_ERROR_STOP=1 -d "$test_db" "$@"
}

plan() {
    MIGRATE_DB="$test_db" sh "$root/migrate.sh" "$@"
}

assert_sql() {
    result=$(sql -c "SELECT ($1)")
    [ "$result" = t ] || { echo "Failed assertion in $test_db: $1 ($result)" >&2; exit 1; }
}

history() {
    origin=$1
    test_db="d31_${origin}_test"
    createdb --template template0 "$test_db"
    sed '/^CREATE DATABASE /d; /^\\connect /d' "$root/schema.sql" | sql
    for file in ai_schema seed hub_schema registration_schema; do
        sql -f "$root/$file.sql"
    done
    # The manifest membership marks the actual files in the historical paths.
    for file in "$root"/migrations/*.sql; do
        name=$(basename "$file" .sql)
        if awk -F '|' -v name="$name" -v origin="$origin" \
            '$1 == name && ($3 == origin || $3 == "both") { found = 1 } END { exit !found }' \
            "$root/migration-plan-v1.tsv"; then
            sql -f "$file"
        fi
        if [ "$name" = 007_activity_attachments ]; then
            sql -f "$root/activity_discovery_schema.sql"
        fi
    done
}

# Student.program_id (D3.2-v15, specs/020-admin-reference-data) is set for demo students by the plan itself; it is not
# Function 7 data, so it is left out of the snapshot.
snapshot() {
    sql -c 'SELECT md5(concat(
      (SELECT jsonb_agg(to_jsonb(p) - '\''publication_receipt'\'' ORDER BY policy_key) FROM "TrainingPolicy" p WHERE policy_key='\''hcmus-1028-2020-v1'\''),
      (SELECT jsonb_agg(to_jsonb(p) - '\''storage_profile'\'' ORDER BY policy_key, section_key) FROM "TrainingPolicySection" p WHERE policy_key='\''hcmus-1028-2020-v1'\''),
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY policy_key, rule_key) FROM "TrainingPolicyRule" p WHERE policy_key='\''hcmus-1028-2020-v1'\''),
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY evidence_id) FROM "TrainingPolicyEvidence" p),
      (SELECT jsonb_agg(to_jsonb(p) - '\''handbook_status'\'' ORDER BY student_user_id, semester_id) FROM "TrainingAssessmentContext" p),
      (SELECT jsonb_agg(to_jsonb(p) - '\''program_id'\'' ORDER BY user_id) FROM "Student" p),
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY score_id) FROM "TrainingScore" p),
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY request_id) FROM "ManagedRequest" p),
      (SELECT jsonb_agg(jsonb_build_array(semester_id,policy_key,interpretation_revision,published_at)
        ORDER BY semester_id) FROM "SemesterTrainingPolicy"),
      (SELECT jsonb_build_array(last_value,is_called) FROM "TrainingPolicyEvidence_evidence_id_seq")))'
}

add_evidence() {
    sql <<'SQL'
INSERT INTO "TrainingPolicyEvidence"
  (student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref)
SELECT 'SEED-STUDENT-1', (SELECT min(semester_id) FROM "Semester"), policy_key, rule_key, 'd31-fixture', 'd31-retain'
FROM "TrainingPolicyRule" ORDER BY rule_key LIMIT 1;
INSERT INTO "TrainingAssessmentContext"
  (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
SELECT 'SEED-STUDENT-1', min(semester_id), 'none', false, false, false, 'd31-retain', 'SEED-MANAGER' FROM "Semester";
CREATE TABLE d31_prior_ledger AS TABLE schema_migrations;
SQL
}

assert_replay() {
    assert_sql 'NOT EXISTS (SELECT * FROM d31_prior_ledger EXCEPT SELECT * FROM schema_migrations)'
    plan verify
    checksum="SELECT md5(concat(string_agg(name || applied_at::text, ',' ORDER BY name),
        (SELECT string_agg(version || completed_at::text, ',' ORDER BY version) FROM numbered_migration_plans))) FROM schema_migrations"
    before_replay=$(sql -c "$checksum")
    protected_before_replay=$(snapshot)
    plan
    [ "$before_replay" = "$(sql -c "$checksum")" ]
    [ "$protected_before_replay" = "$(snapshot)" ]
}

assert_extensions() {
    sql -c "SELECT origin,ai_enabled,(SELECT count(*) FROM schema_migrations) FROM numbered_migration_plans WHERE version='d3.2-v32'"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version ~ '^d3[.]2-v1[4-9]$' AND completed_at IS NOT NULL) = 6"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v20' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v21' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v22' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v23' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v24' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v25' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v26' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v27' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v28' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v29' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v30' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v31' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v32' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name IN (
      '039_ai_activity_policy_binding','040_activity_published_points','041_ai_handbook_policy_knowledge',
      '042_ai_confirmed_section_policy','039_private_scoring_rls_reconciliation','043_backend_rbac_authority',
      '044_scoring_policy_activation','045_shared_publisher_runtime','046_shared_requests_runtime',
      '043_required_topic_ab_sessions','044_set_policy_topic_ab_mandatory',
      '047_trusted_training_policy_publication','048_rule_bound_training_evidence','049_f7_declarative_scoring_effects',
      '050_c4_request_scoring_effects','052_training_score_lifecycle','053_complete_training_score_lifecycle',
      '054_verification_notice_runtime','055_evidence_cleanup_writer_barrier','057_student_semester_references','058_official_base_lineage','059_activity_lifecycle_evidence','057_room_floor','060_school_wide_official_base')) = 24"
    sql -f "$root/private-scoring-rls-reconciliation_test.sql"
    # D3.2-v15: admin reference data (specs/020-admin-reference-data).
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name IN ('047_reference_programs_calendars',
      '048_reference_locations','049_reference_organizations','050_reference_seed','051_reference_backfill')) = 5"
    assert_sql "NOT EXISTS (SELECT FROM \"ActivitySchedule\" s JOIN \"Activity\" a USING (activity_id)
      WHERE a.topic IN ('a','b') AND s.is_mandatory IS DISTINCT FROM true)"
    sql -f "$root/reference_data_test.sql"
    # D3.2-v16: AI flag review (specs/005 FR-032, FR-033).
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v16' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name IN ('052_ai_flag_history','053_ai_admin_monitoring')) = 2"
    # D3.2-v17: student assistant lookups (specs/005 FR-010, FR-013).
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v17' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name = '054_ai_student_lookups') = 1"
    # D3.2-v18: student usage bars (specs/005 FR-018).
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v18' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name = '055_ai_student_limits') = 1"
    assert_sql "NOT EXISTS (SELECT FROM \"SystemSetting\" WHERE (setting_key, setting_value) IN (('ai.limit.5h.student','40000'),('ai.limit.week.student','200000')))"
    # D3.2-v19: accent-insensitive Activity Discovery search (#186).
    assert_sql "(SELECT count(*) FROM numbered_migration_plans WHERE version='d3.2-v19' AND completed_at IS NOT NULL) = 1"
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name = '056_activity_discovery_fold') = 1"
    assert_sql "discovery_fold('Ngày hội đổi mới') = 'ngay hoi doi moi'"
    # D3.2-v31: optional room floor (UI-019).
    assert_sql "(SELECT count(*) FROM schema_migrations WHERE name = '057_room_floor') = 1"
    assert_sql "EXISTS (SELECT FROM information_schema.columns WHERE table_name = 'Room' AND column_name = 'floor' AND is_nullable = 'YES')"
}

history dev
assert_sql '(SELECT count(*) FROM schema_migrations) = 43'
add_evidence
sql <<'SQL'
INSERT INTO "ActivityTopicCredit" (activity_id,enrollment_year,orientation_stage,academic_year,topic,evidence_ref)
SELECT activity_id,2026,'start_of_year','2026-2027','a','d31-topic' FROM "Activity"
WHERE section_classification='proposed' ORDER BY activity_id LIMIT 1;
SQL
dev_before=$(snapshot)
plan
[ "$dev_before" = "$(snapshot)" ]
assert_sql "(SELECT dispositions = '{}'::jsonb FROM numbered_migration_plans WHERE version='d3.1-v1')"
assert_sql "(SELECT count(*) FROM \"ActivityTopicCredit\" WHERE evidence_ref='d31-topic') = 1"
assert_sql "(SELECT count(*) FROM \"Activity\" WHERE section_classification='proposed' AND training_section_key IS NOT NULL) > 0"
assert_sql "(SELECT bool_and(relrowsecurity) FROM pg_class WHERE relnamespace='public'::regnamespace
  AND relname IN ('TrainingPolicyEvidence','TrainingAssessmentContext','TrainingPolicy'))"
sql <<'SQL'
BEGIN;
SET LOCAL ROLE phase_c_publisher;
DO $$ BEGIN
  IF (SELECT count(*) FROM "TrainingPolicySection") <> 80 THEN RAISE EXCEPTION 'Publisher catalogue is hidden'; END IF;
END $$;
SET LOCAL ROLE phase_c_requests;
DO $$ BEGIN
  IF (SELECT count(*) FROM "TrainingPolicyRule") <> 149 OR EXISTS (SELECT FROM "TrainingPolicyEvidence") THEN
    RAISE EXCEPTION 'Unexpected Request service visibility';
  END IF;
END $$;
SET LOCAL ROLE app_runtime;
DO $$
BEGIN
  IF (SELECT count(*) FROM "TrainingPolicySectionText") <> 29 OR (SELECT count(*) FROM "ActivityTopicCredit") <> 1 THEN
    RAISE EXCEPTION 'Manager catalogue contract is missing';
  END IF;
  BEGIN
    UPDATE "TrainingAssessmentContext" SET discipline = 'warning';
    IF FOUND THEN RAISE EXCEPTION 'Assessment changed without a dev RLS writer'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO "TrainingPolicyEvidence"(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref)
    SELECT 'SEED-STUDENT-1',42,policy_key,rule_key,'unauthorized','unauthorized' FROM "TrainingPolicyRule" LIMIT 1;
    RAISE EXCEPTION 'Unreviewed proof was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
ROLLBACK;
SQL
assert_extensions
assert_replay

# A valid name alone cannot authorize the early floor order or a weaker check.
failure_log=$(mktemp)
reject_floor() {
    if plan verify > "$failure_log" 2>&1; then echo 'Invalid floor history accepted' >&2; exit 1; fi
    grep -F "$1" "$failure_log"
}
sql -c 'ALTER TABLE "Room" RENAME CONSTRAINT room_floor_text TO saved_floor'
sql -c 'ALTER TABLE "Room" ADD CONSTRAINT room_floor_text CHECK (floor IS NULL OR char_length(floor) > 0)'
reject_floor 'Room floor postcondition failed'
sql -c 'ALTER TABLE "Room" DROP CONSTRAINT room_floor_text; ALTER TABLE "Room" RENAME CONSTRAINT saved_floor TO room_floor_text'
sql -c "CREATE TABLE saved_floor_history AS TABLE schema_migrations;
  UPDATE schema_migrations SET applied_at=(SELECT applied_at FROM saved_floor_history WHERE name='058_official_base_lineage')
  WHERE name='057_room_floor'"
reject_floor 'canonical room floor history'
sql -c "UPDATE schema_migrations SET applied_at=(SELECT applied_at FROM saved_floor_history WHERE name='057_room_floor')
  WHERE name='057_room_floor'"
sql -c "DELETE FROM schema_migrations WHERE name='058_official_base_lineage'"
reject_floor 'numbered release receipt'
sql -c "INSERT INTO schema_migrations SELECT * FROM saved_floor_history WHERE name='058_official_base_lineage';
  DROP TABLE saved_floor_history"
sql -c "UPDATE numbered_migration_plans SET version='d3.2-v33' WHERE version='d3.2-v32'"
reject_floor 'Unsupported numbered migration plan history'
sql -c "UPDATE numbered_migration_plans SET version='d3.2-v32' WHERE version='d3.2-v33'"
plan verify
rm -f "$failure_log"

history f7
assert_sql '(SELECT count(*) FROM schema_migrations) = 41'
add_evidence
f7_before=$(snapshot)
failure_log=$(mktemp)
tampered=$(mktemp -d)
cleanup() {
    rm -f "$failure_log" "$failure_log.lock" "$tampered"/* "$tampered"/migrations/*.sql 2>/dev/null || :
    rmdir "$tampered/migrations" "$tampered"
}
trap cleanup EXIT

mkdir "$tampered/migrations"
cp "$root/migrate.sh" "$root"/migration-plan-v*.tsv "$tampered/"
cp "$root"/migrations/*.sql "$tampered/migrations/"
printf '\n-- tampered test artifact\n' >> "$tampered/migrations/033_activity_policy_sections_reconciliation.sql"
if MIGRATE_DB="$test_db" sh "$tampered/migrate.sh" > "$failure_log" 2>&1; then
    echo 'Modified migration artifact was accepted' >&2
    exit 1
fi
grep -F 'Migration artifact checksum mismatch: 033_activity_policy_sections_reconciliation' "$failure_log"
assert_sql "to_regclass('public.numbered_migration_plans') IS NULL"

# Rejection must precede recording a new plan.
sql -c "INSERT INTO schema_migrations(name) VALUES ('unsupported_test_history')"
if plan > "$failure_log" 2>&1; then echo 'Unsupported baseline was accepted' >&2; exit 1; fi
grep -F 'unrecognized applied migration' "$failure_log"
assert_sql "to_regclass('public.numbered_migration_plans') IS NULL"
sql -c "DELETE FROM schema_migrations WHERE name='unsupported_test_history'"

sql -c 'SELECT pg_advisory_lock(417300,1); SELECT pg_sleep(5)' > "$failure_log.lock" &
lock_session=$!
for attempt in 1 2 3 4 5; do
    if [ "$(sql -c "SELECT EXISTS (SELECT FROM pg_locks WHERE locktype='advisory'
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND classid=417300 AND objid=1 AND granted)")" = t ]; then
        break
    fi
    sleep 0.2
done
if plan > "$failure_log" 2>&1; then echo 'Concurrent release was accepted' >&2; exit 1; fi
grep -F 'holds the migration lock' "$failure_log"
wait "$lock_session"
rm -f "$failure_log.lock"

# A partial schema fails before supersession. The release can resume after
# owner correction, while preserving the genuine entries applied first.
sql -c 'ALTER TABLE "Activity" ADD COLUMN training_policy_key text'
if plan > "$failure_log" 2>&1; then echo 'Partial Activity extension was accepted' >&2; exit 1; fi
grep -F 'Partial Activity policy schema' "$failure_log"
assert_sql "(SELECT completed_at IS NULL AND dispositions = '{}'::jsonb FROM numbered_migration_plans)"
assert_sql "NOT EXISTS (SELECT FROM schema_migrations WHERE name IN ('010_training_policy_sections',
  '033_activity_policy_sections_reconciliation','012_ai_policy_knowledge'))"
sql -c 'ALTER TABLE "Activity" DROP COLUMN training_policy_key'
createdb --template "$test_db" d31_shared_test
plan
[ "$f7_before" = "$(snapshot)" ]
assert_sql "(SELECT dispositions->>'010_training_policy_sections' = 'superseded'
  AND dispositions->>'014_replace_bootstrap_academic_data' = 'profile_excluded'
  AND (SELECT count(*) FROM jsonb_object_keys(dispositions)) = 5 FROM numbered_migration_plans WHERE version = 'd3.2-v13')"
assert_sql "NOT EXISTS (SELECT FROM schema_migrations WHERE name IN ('010_training_policy_sections',
  '011_policy_activity_dataset','012_hcmus_organization_dataset','013_demo_account_organization_links',
  '014_replace_bootstrap_academic_data'))"
assert_sql "(SELECT count(*) FROM pg_class WHERE oid IN ('public.\"TrainingPolicyEvidence\"'::regclass,
    'public.\"TrainingAssessmentContext\"'::regclass) AND relrowsecurity) = 2"
assert_extensions
assert_replay
# The disposable Shared Runtime branch must start before 059 extends
# 040's four-column view. Exercise the actual prefix through v13 on a
# separate copy of the interrupted F7 baseline, then upgrade with the full runner.
test_db=d31_shared_test
cp "$root"/migration-plan-*.sql "$tampered/"
sed '/^DO [$]required_topic_ab_sessions[$]/,$d' "$root/migration-plan-extension.sql" > "$tampered/migration-plan-extension.sql"
for manifest in "$root"/migration-plan-v*.tsv; do
    version=$(basename "$manifest" .tsv)
    [ "${version##*-v}" -gt 13 ] || continue
    while IFS='|' read -r name rest; do
        rm "$tampered/migrations/$name.sql"
    done < "$manifest"
    : > "$tampered/$version.tsv"
done
cp "$root"/migrations/033_activity_policy_sections_reconciliation.sql "$tampered/migrations/"
MIGRATE_DB="$test_db" sh "$tampered/migrate.sh"
assert_sql "NOT EXISTS (SELECT FROM schema_migrations WHERE name='059_activity_lifecycle_evidence')"
sql <<'SQL'
CREATE TABLE d31_shared_receipts AS
SELECT 'd3.2-v' || (substring(version FROM '[0-9]+$')::int - 3) AS version,
  origin, ai_enabled, completed_at, dispositions
FROM numbered_migration_plans WHERE version ~ '^d3[.]2-v(9|1[0-3])$';
DELETE FROM numbered_migration_plans WHERE version ~ '^d3[.]2-v([6-9]|1[0-9]|2[0-9]|3[01])$';
INSERT INTO numbered_migration_plans SELECT * FROM d31_shared_receipts;
DELETE FROM schema_migrations WHERE name IN ('039_ai_activity_policy_binding','040_activity_published_points',
  '041_ai_handbook_policy_knowledge','042_ai_confirmed_section_policy');
DROP TABLE d31_prior_ledger;
CREATE TABLE d31_prior_ledger AS TABLE schema_migrations;
SQL
plan
assert_sql "NOT EXISTS (SELECT replace(version, 'd3.2-v', 'd3.2-shared-v'),
    origin, ai_enabled, completed_at, dispositions FROM d31_shared_receipts
  EXCEPT SELECT * FROM numbered_migration_plans)"
assert_extensions
assert_replay
# A policy with the expected inventory and role but an unscoped predicate must fail verification.
restore_policy=$(sql <<'SQL'
SELECT format('ALTER POLICY %I ON %s USING (%s)',polname,polrelid::regclass,pg_get_expr(polqual,polrelid))
FROM pg_policy WHERE polrelid='public."TrainingAssessmentContext"'::regclass
  AND polname='declarative_assessment_context_read';
SQL
)
sql -c 'ALTER POLICY declarative_assessment_context_read ON "TrainingAssessmentContext" USING (true)'
if plan verify > "$failure_log" 2>&1; then
    echo 'Unscoped assessment-context policy was accepted' >&2; exit 1
fi
grep -F 'Unexpected declarative assessment-context read authorization' "$failure_log"
sql -c "$restore_policy"
plan verify
echo 'Disposable dev, F7/F10 and Shared Runtime upgrade checks passed'
