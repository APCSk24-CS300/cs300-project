-- Run as the local migration owner with psql -X -v ON_ERROR_STOP=1.
-- All fixture rows and role changes are transaction-local.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $catalog$
DECLARE item record;
BEGIN
  IF current_database() <> 'myHCMUS' OR current_user <> 'postgres'
    OR EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime'
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member = 'app_runtime'::regrole)
    OR has_schema_privilege('app_runtime', 'public', 'CREATE')
    OR EXISTS (SELECT FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
      WHERE d.datname = current_database() AND a.grantee = 0 AND a.privilege_type = 'CONNECT') THEN
    RAISE EXCEPTION 'Unexpected local database or role boundary';
  END IF;

  FOR item IN SELECT * FROM (VALUES
    ('TrainingPolicy','training_policy_immutable'),
    ('SemesterTrainingPolicy','function7_check_semester_training_policy'),
    ('ActivityTrainingPolicy','function7_activity_policy_immutable'),
    ('ParticipationListVersion','function7_participation_version_immutable'),
    ('ActivityScoreAwardClaim','function7_activity_award_claim_immutable'),
    ('ParticipationConfirmationReplay','function7_confirmation_replay_immutable'),
    ('TrainingEvidenceEvent','training_evidence_history_immutable'),
    ('TrainingEvidenceState','training_evidence_state_advance'),
    ('TrainingScoreRuleLink','function7_score_rule_link_immutable'),
    ('RecognitionEntitlement','recognition_entitlement_immutable'),
    ('AuditLog','audit_log_no_change'),
    ('ManagedRequestDecision','function10_append_only'),
    ('ManagedRequestDecision','function10_request_consistency'),
    ('ManagedRequestRevisionEvidence','function10_append_only'),
    ('ManagedRequestEvidencePayload','managed_evidence_payload_matches')
  ) AS guard(relation_name, trigger_name) LOOP
    IF NOT EXISTS (SELECT FROM pg_trigger
      WHERE tgrelid = format('public.%I', item.relation_name)::regclass
        AND tgname = item.trigger_name AND tgenabled IN ('O', 'A')) THEN
      RAISE EXCEPTION 'Missing protection on %: %', item.relation_name, item.trigger_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_constraint
    WHERE conrelid = 'public."TrainingEvidenceState"'::regclass
      AND conname = 'training_evidence_current_revision' AND convalidated AND condeferred) THEN
    RAISE EXCEPTION 'Missing evidence revision constraint';
  END IF;
END
$catalog$;

CREATE TEMP TABLE db01_plain (owner_id text, source_id integer);
CREATE TEMP TABLE db01_scoped (LIKE db01_plain);
CREATE TEMP TABLE db01_no_grant (LIKE db01_plain);
INSERT INTO db01_plain VALUES ('owner-a', 1), ('owner-a', 2), ('owner-b', 1);
INSERT INTO db01_scoped SELECT * FROM db01_plain;
ALTER TABLE db01_scoped ENABLE ROW LEVEL SECURITY;
CREATE POLICY db01_scope ON db01_scoped FOR SELECT TO app_runtime USING (owner_id = 'owner-a');
GRANT SELECT ON db01_plain, db01_scoped TO app_runtime;

SET LOCAL ROLE app_runtime;
DO $runtime$
DECLARE rel regclass;
DECLARE item record;
BEGIN
  FOREACH rel IN ARRAY ARRAY['"ActivityTrainingPolicy"', '"TrainingScoreRuleLink"',
    '"TrainingEvidenceReview"', '"TrainingEvidenceState"', '"TrainingEvidenceEvent"']::regclass[] LOOP
    IF NOT (has_table_privilege(rel, 'SELECT') AND row_security_active(rel))
      OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = rel AND polcmd = 'r'
        AND polname = 'local_foundation_read' AND polroles = ARRAY['app_runtime'::regrole::oid]
        AND pg_get_expr(polqual, polrelid) = 'true') THEN
      RAISE EXCEPTION 'Expected an active reader policy on %', rel;
    END IF;
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['"TrainingPolicy"', '"SemesterTrainingPolicy"', '"ActivityTrainingPolicy"',
    '"ParticipationListVersion"', '"ParticipationConfirmationReplay"', '"TrainingPolicyEvidence"',
    '"TrainingEvidenceReview"', '"TrainingEvidenceState"', '"TrainingEvidenceEvent"', '"TrainingScoreRuleLink"',
    '"TrainingScore"', '"RecognitionEntitlement"', '"ManagedRequest"', '"ManagedRequestAssignment"',
    '"ManagedRequestDecision"', '"ManagedRequestEvidencePayload"', '"RequestEvidenceStage"',
    '"FacultyAppealWindow"']::regclass[] LOOP
    IF has_any_column_privilege(current_user, rel, 'INSERT, UPDATE')
      OR has_table_privilege(rel, 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected runtime write privilege on %', rel;
    END IF;
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['"ManagedRequest"', '"ManagedRequestAssignment"', '"ManagedRequestDecision"',
    '"ManagedRequestEvidencePayload"', '"RequestEvidenceStage"', '"FacultyAppealWindow"', '"RecognitionEntitlement"']::regclass[] LOOP
    IF NOT row_security_active(rel) OR has_any_column_privilege(current_user, rel, 'SELECT') THEN
      RAISE EXCEPTION 'Unexpected visibility or RLS state on %', rel;
    END IF;
  END LOOP;
  IF has_table_privilege('schema_migrations', 'SELECT')
    OR has_sequence_privilege(pg_get_serial_sequence('"TrainingScore"', 'score_id'), 'USAGE, SELECT, UPDATE')
    OR NOT has_sequence_privilege('registration_queue_seq', 'USAGE')
    OR NOT has_sequence_privilege(pg_get_serial_sequence('"AuditLog"', 'audit_id'), 'USAGE') THEN
    RAISE EXCEPTION 'Unexpected runtime ledger or sequence access';
  END IF;

  -- Activity and account scope guards use these locks. UPDATE remains denied on lock-only columns.
  FOR item IN SELECT * FROM (VALUES
    ('Organization','organization_id'), ('OrganizationMember','membership_id'),
    ('UserRole','role_id'), ('UserPermission','permission_id'), ('Role','role_id'),
    ('Permission','permission_id'), ('RoleAllowedPermission','permission_code'), ('ActivityManage','user_id')
  ) AS scope(relation_name, column_name) LOOP
    EXECUTE format('SELECT 1 FROM public.%I ORDER BY %I LIMIT 1 FOR SHARE', item.relation_name, item.column_name);
    BEGIN
      EXECUTE format('UPDATE public.%I SET %I = DEFAULT WHERE false', item.relation_name, item.column_name);
      RAISE EXCEPTION 'Unexpected UPDATE on %', item.relation_name;
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM <> 'This local grant is for row locks only' THEN RAISE; END IF;
    END;
  END LOOP;
  PERFORM 1 FROM "User" ORDER BY user_id LIMIT 1 FOR SHARE;
  PERFORM 1 FROM "Activity" ORDER BY activity_id LIMIT 1 FOR SHARE;
  PERFORM 1 FROM "Registration" ORDER BY registration_id LIMIT 1 FOR SHARE;

  BEGIN
    PERFORM 1 FROM "ManagedRequestEvidencePayload" LIMIT 1;
    RAISE EXCEPTION 'Unexpected request payload read';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO "TrainingEvidenceEvent" DEFAULT VALUES;
    RAISE EXCEPTION 'Unexpected evidence INSERT';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM "AuditLog" WHERE false;
    RAISE EXCEPTION 'Unexpected audit DELETE';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$runtime$;

-- Authoritative expected keys are fixture inputs for this experiment. A SELECT policy
-- cannot supply them and the scoped reader must not infer them from filtered rows.
DO $matrix$
DECLARE item record;
DECLARE grant_present boolean;
DECLARE rls_active boolean;
DECLARE visible integer[];
DECLARE same_keys boolean;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('complete', 'db01_plain', 'owner-a', ARRAY[1, 2], ARRAY[1, 2], true, true),
    ('missing SELECT', 'db01_no_grant', 'owner-a', ARRAY[1, 2], NULL::integer[], false, false),
    ('active RLS, complete', 'db01_scoped', 'owner-a', ARRAY[1, 2], ARRAY[1, 2], false, true),
    ('active RLS, filtered required row', 'db01_scoped', 'owner-b', ARRAY[1], ARRAY[]::integer[], false, false),
    ('missing authoritative row', 'db01_plain', 'owner-a', ARRAY[1, 2, 3], ARRAY[1, 2], true, false),
    ('legitimately empty', 'db01_scoped', 'empty-owner', ARRAY[]::integer[], ARRAY[]::integer[], false, true)
  ) AS cases(label, relation_name, owner_id, required_keys, visible_keys, current_gate, keys_complete) LOOP
    grant_present := has_table_privilege(to_regclass(format('%I', item.relation_name)), 'SELECT');
    rls_active := row_security_active(to_regclass(format('%I', item.relation_name)));
    visible := NULL;
    IF grant_present THEN
      EXECUTE format('SELECT ARRAY(SELECT source_id FROM pg_temp.%I WHERE owner_id = $1 ORDER BY source_id)', item.relation_name)
        INTO visible USING item.owner_id;
    END IF;
    same_keys := grant_present AND visible IS NOT DISTINCT FROM item.required_keys;
    IF (grant_present AND NOT rls_active) IS DISTINCT FROM item.current_gate
      OR visible IS DISTINCT FROM item.visible_keys OR same_keys IS DISTINCT FROM item.keys_complete THEN
      RAISE EXCEPTION 'Unexpected completeness outcome for %', item.label;
    END IF;
    RAISE NOTICE '%: SELECT %, RLS active %, current gate %, fixture keys complete %',
      item.label, grant_present, rls_active, item.current_gate, same_keys;
  END LOOP;
  IF EXISTS (SELECT FROM db01_scoped WHERE owner_id <> 'owner-a') THEN
    RAISE EXCEPTION 'Fixture policy exposed another owner';
  END IF;
END
$matrix$;

RESET ROLE;
SET LOCAL ROLE ai_gateway;
SELECT 1 FROM ai_my_booked_session_v LIMIT 1;
SELECT 1 FROM ai_my_registration_v LIMIT 1;
SELECT 1 FROM ai_my_score_v LIMIT 1;
DO $ai$
BEGIN
  IF has_any_column_privilege(current_user, '"TrainingScore"', 'SELECT')
    OR has_any_column_privilege(current_user, '"ManagedRequestEvidencePayload"', 'SELECT') THEN
    RAISE EXCEPTION 'AI has unexpected underlying table access';
  END IF;
END
$ai$;
ROLLBACK;
