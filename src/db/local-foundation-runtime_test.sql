-- Default: original DB-01 baseline-only contract test (before Phase C/D grants).
-- For a populated fully provisioned local database, use psql -X -v ON_ERROR_STOP=1
-- -v db01_admin_regression=1 -f local-foundation-runtime_test.sql.
-- Presence of db01_admin_regression selects the current Admin regression mode.
\if :{?db01_waitlist_regression}
-- BEGIN DB-01 WAITLIST REGRESSION TEST
-- Disposable, freshly provisioned local database only. Fixture rows roll back;
-- identity and queue sequence values can advance.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
  IF current_database() <> 'myHCMUS' OR current_user <> 'postgres'
     OR inet_server_addr() IS NOT NULL
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime'
       AND rolcanlogin AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit))
     OR EXISTS (SELECT FROM pg_auth_members WHERE member='app_runtime'::regrole)
     OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."Registration"'::regclass
       AND tgname='local_foundation_waitlist_delete_only' AND tgtype=11 AND tgenabled='O') THEN
    RAISE EXCEPTION 'Unexpected waitlist test target or missing DELETE guard';
  END IF;
END
$guard$;
CREATE TEMP TABLE db01_waitlist_ids (status text PRIMARY KEY, id bigint NOT NULL);
GRANT SELECT ON db01_waitlist_ids TO app_runtime;
DO $fixture$
DECLARE
  pair record;
  state text;
  rid bigint;
  i integer := 0;
  fixture_at timestamptz := clock_timestamp();
BEGIN
  FOR pair IN
    SELECT a.activity_id, s.user_id, sc.schedule_id
    FROM public."Activity" a CROSS JOIN public."Student" s
    CROSS JOIN LATERAL (SELECT schedule_id FROM public."ActivitySchedule"
      WHERE activity_id=a.activity_id ORDER BY schedule_id LIMIT 1) sc
    WHERE NOT EXISTS (SELECT FROM public."Registration" r
      WHERE r.activity_id=a.activity_id AND r.user_id=s.user_id)
    ORDER BY a.activity_id,s.user_id LIMIT 3
  LOOP
    i := i+1;
    state := (ARRAY['waitlisted','confirmed','cancelled'])[i];
    INSERT INTO public."Registration"(activity_id,user_id,attempt_number,status,registered_at,
      waitlisted_at,queue_sequence,confirmed_at)
    VALUES(pair.activity_id,pair.user_id,1,
      CASE WHEN state='waitlisted' THEN 'waitlisted' ELSE 'confirmed' END,fixture_at,
      CASE WHEN state='waitlisted' THEN fixture_at END,
      CASE WHEN state='waitlisted' THEN nextval('public.registration_queue_seq') END,
      CASE WHEN state<>'waitlisted' THEN fixture_at END)
    RETURNING registration_id INTO rid;
    IF state='cancelled' THEN
      UPDATE public."Registration" SET status='cancelled' WHERE registration_id=rid;
    END IF;
    INSERT INTO db01_waitlist_ids VALUES(state,rid);
    IF state='waitlisted' THEN
      INSERT INTO public."RegistrationSession"(registration_id,activity_id,schedule_id)
      VALUES(rid,pair.activity_id,pair.schedule_id);
    END IF;
  END LOOP;
  IF i<>3 THEN RAISE EXCEPTION 'Expected three unused registration fixture pairs'; END IF;
END
$fixture$;
SET LOCAL ROLE app_runtime;
DO $waitlist$
DECLARE
  fixture record;
  n integer;
  waiting_id bigint;
BEGIN
  IF NOT has_table_privilege(current_user,'public."Registration"','DELETE')
     OR has_table_privilege(current_user,'public."Registration"','TRUNCATE,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected registration privileges';
  END IF;
  FOR fixture IN SELECT * FROM db01_waitlist_ids WHERE status IN ('confirmed','cancelled') LOOP
    BEGIN
      DELETE FROM public."Registration" WHERE registration_id=fixture.id;
      RAISE EXCEPTION 'Protected registration DELETE unexpectedly succeeded';
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM <> 'Only waitlisted registrations may be deleted by app_runtime' THEN RAISE; END IF;
    END;
  END LOOP;
  SELECT id INTO STRICT waiting_id FROM db01_waitlist_ids WHERE status='waitlisted';
  IF NOT EXISTS (SELECT FROM public."RegistrationSession" WHERE registration_id=waiting_id) THEN
    RAISE EXCEPTION 'Missing waitlist session fixture';
  END IF;
  DELETE FROM public."Registration" WHERE registration_id=waiting_id AND status='waitlisted';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 OR EXISTS (SELECT FROM public."Registration" WHERE registration_id=waiting_id)
     OR EXISTS (SELECT FROM public."RegistrationSession" WHERE registration_id=waiting_id)
     OR (SELECT count(*) FROM public."Registration" r JOIN db01_waitlist_ids f ON r.registration_id=f.id
         WHERE r.status=f.status AND f.status IN ('confirmed','cancelled'))<>2 THEN
    RAISE EXCEPTION 'Waitlist removal, cascade or protected history mismatch';
  END IF;
  RAISE NOTICE 'PASS: waitlist DELETE, session cascade, confirmed/cancelled DELETE denied';
END
$waitlist$;
SET CONSTRAINTS ALL IMMEDIATE;
RESET ROLE;
ROLLBACK;
-- END DB-01 WAITLIST REGRESSION TEST
\elif :{?db01_admin_regression}
-- BEGIN DB-01 ADMIN REGRESSION TEST
-- Run on an isolated, populated local database as the migration owner.
-- All changes are rolled back. Zero-row INSERT probes consume no sequence values.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;
SET LOCAL ROLE app_runtime;
DO $admin_regression$
DECLARE
  uid text;
  mid bigint;
  n integer;
  item record;
BEGIN
  IF NOT has_column_privilege(current_user,'public."User"','is_active','UPDATE')
    OR NOT has_column_privilege(current_user,'public."User"','phone_number','UPDATE')
    OR NOT has_column_privilege(current_user,'public."User"','version','UPDATE')
    OR NOT has_column_privilege(current_user,'public."OrganizationMember"','ends_at','UPDATE') THEN
    RAISE EXCEPTION 'Missing Admin update grants';
  END IF;
  SELECT u.user_id INTO STRICT uid FROM public."User" u JOIN public."UserRole" ur USING (user_id)
    JOIN public."Role" r USING (role_id) WHERE r.code='student' ORDER BY u.user_id LIMIT 1 FOR UPDATE OF u;
  UPDATE public."User" SET is_active=NOT COALESCE(is_active,true),version=version+1 WHERE user_id=uid;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Expected one student status update'; END IF;
  UPDATE public."User" SET phone_number=phone_number,version=version+1 WHERE user_id=uid;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Expected one student profile update'; END IF;
  SELECT membership_id INTO STRICT mid FROM public."OrganizationMember"
    WHERE ends_at IS NULL ORDER BY membership_id LIMIT 1 FOR UPDATE;
  UPDATE public."OrganizationMember" SET ends_at=starts_at+interval '1 second' WHERE membership_id=mid;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Expected one membership end update'; END IF;
  -- These SQL statements must fail even with no matching rows. Statement-level
  -- lock-only protection must survive the legitimate ends_at update.
  BEGIN
    UPDATE public."OrganizationMember" SET membership_id=DEFAULT WHERE false;
    RAISE EXCEPTION 'Membership identity unexpectedly writable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public."UserRole" SET role_id=DEFAULT WHERE false;
    RAISE EXCEPTION 'Role lock-only protection unexpectedly removed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public."ScoringPolicyVersion" SET policy_version_id=DEFAULT WHERE false;
    RAISE EXCEPTION 'Scoring policy identity unexpectedly writable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public."AuditLog" WHERE false;
    RAISE EXCEPTION 'AuditLog unexpectedly deletable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Exact create statement shapes, with zero rows to avoid consuming sequence values.
  INSERT INTO public."ActivityCategory" (name, description)
    SELECT 'db01-regression', NULL::text WHERE false;
  INSERT INTO public."ScoreCriterion" (code, name, description)
    SELECT 'db01-regression', 'db01-regression', NULL::text WHERE false;
  INSERT INTO public."ServiceLink" (name, url, description, display_order, is_active)
    SELECT 'db01-regression', 'https://example.invalid', NULL::text, 0, true WHERE false;

  FOR item IN SELECT * FROM (VALUES
    ('ActivityCategory','category_id','name=name, description=description, is_active=is_active, version=version+1'),
    ('ScoreCriterion','criterion_id','name=name, description=description, is_active=is_active, version=version+1'),
    ('ServiceLink','service_id','name=name, url=url, description=description, display_order=display_order, is_active=is_active, version=version+1')
  ) AS contract(relation_name, id_column, assignments) LOOP
    IF NOT coalesce(has_sequence_privilege(current_user,
        pg_get_serial_sequence(format('public.%I', item.relation_name), item.id_column), 'USAGE'), false)
      OR has_column_privilege(current_user, format('public.%I', item.relation_name), item.id_column, 'INSERT')
      OR has_column_privilege(current_user, format('public.%I', item.relation_name), item.id_column, 'UPDATE')
      OR has_table_privilege(current_user, format('public.%I', item.relation_name), 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected Admin access contract on %', item.relation_name;
    END IF;
    EXECUTE format('UPDATE public.%1$I SET %2$s WHERE %3$I =
      (SELECT %3$I FROM public.%1$I ORDER BY %3$I LIMIT 1 FOR UPDATE)',
      item.relation_name, item.assignments, item.id_column);
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n=1 THEN
      RAISE NOTICE 'PASS: % update and create statement permissions', item.relation_name;
    ELSIF n=0 THEN
      RAISE NOTICE 'SKIP populated % update: empty table; statement permissions checked', item.relation_name;
    ELSE
      RAISE EXCEPTION 'Unexpected update count on %', item.relation_name;
    END IF;
    BEGIN
      EXECUTE format('UPDATE public.%I SET %I=DEFAULT WHERE false', item.relation_name, item.id_column);
      RAISE EXCEPTION 'Identifier unexpectedly writable on %', item.relation_name;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      EXECUTE format('DELETE FROM public.%I WHERE false', item.relation_name);
      RAISE EXCEPTION 'Unexpected DELETE on %', item.relation_name;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  IF has_column_privilege(current_user, 'public."ScoreCriterion"', 'code', 'UPDATE') THEN
    RAISE EXCEPTION 'Existing criterion code unexpectedly writable';
  END IF;
  -- Profile row creation and member assignment: check the actual SQL column sets
  -- without inserting records or consuming non-transactional sequence values.
  INSERT INTO public."Manager" (user_id)
    SELECT user_id FROM public."User" WHERE false ON CONFLICT DO NOTHING;
  INSERT INTO public."Manager" (user_id, position_title)
    SELECT user_id, position_title FROM public."Manager" WHERE false;
  INSERT INTO public."Administrator" (user_id)
    SELECT user_id FROM public."User" WHERE false ON CONFLICT DO NOTHING;
  INSERT INTO public."Administrator" (user_id, office_name, position_title)
    SELECT user_id, office_name, position_title FROM public."Administrator" WHERE false;
  INSERT INTO public."OrganizationMember" (organization_id, user_id, responsibility, starts_at, scope_level)
    SELECT organization_id, user_id, responsibility, starts_at, scope_level
    FROM public."OrganizationMember" WHERE false RETURNING membership_id INTO mid;
  IF NOT coalesce(has_sequence_privilege(current_user,
      pg_get_serial_sequence('public."OrganizationMember"','membership_id'), 'USAGE'), false)
    OR has_column_privilege(current_user,'public."OrganizationMember"','membership_id','INSERT')
    OR has_column_privilege(current_user,'public."OrganizationMember"','ends_at','INSERT') THEN
    RAISE EXCEPTION 'Unexpected member creation privileges';
  END IF;
  FOR item IN SELECT * FROM (VALUES ('Manager'), ('Administrator'), ('OrganizationMember')) AS contract(relation_name) LOOP
    IF has_table_privilege(current_user,format('public.%I',item.relation_name),'DELETE,TRUNCATE,TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected destructive privileges on %', item.relation_name;
    END IF;
  END LOOP;
  IF has_any_column_privilege(current_user,'public."Manager"','UPDATE')
    OR has_any_column_privilege(current_user,'public."Administrator"','UPDATE') THEN
    RAISE EXCEPTION 'Unexpected profile UPDATE privileges';
  END IF;
  UPDATE public."User" SET avatar_url=avatar_url WHERE user_id=uid;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Expected one avatar update'; END IF;
  RAISE NOTICE 'PASS: Manager/Admin profile INSERT statements, membership INSERT statement and sequence access, avatar UPDATE';
  RAISE NOTICE 'PASS: Admin status/profile/member updates and protected writes';
END
$admin_regression$;
-- Actual draft creation through the original repository column contract.
-- The disposable row rolls back; the identity sequence can advance.
DO $draft_regression$
DECLARE
  cid bigint;
  sid integer;
  pid bigint;
  activated timestamptz;
  existing jsonb;
BEGIN
  SELECT criterion_id INTO STRICT cid FROM public."ScoreCriterion" ORDER BY criterion_id LIMIT 1;
  SELECT semester_id INTO STRICT sid FROM public."Semester" ORDER BY semester_id LIMIT 1;
  SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.policy_version_id),'[]'::jsonb) INTO existing
    FROM public."ScoringPolicyVersion" v;
  INSERT INTO public."ScoringPolicyVersion"(criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
    VALUES(cid,sid,clock_timestamp()+interval '20 years',1,0,10,30)
    RETURNING policy_version_id,activated_at INTO pid,activated;
  IF pid IS NULL OR activated IS NOT NULL THEN
    RAISE EXCEPTION 'Expected new unactivated scoring policy draft';
  END IF;
  IF NOT has_sequence_privilege(current_user,'public."ScoringPolicyVersion_policy_version_id_seq"','USAGE')
     OR has_column_privilege(current_user,'public."ScoringPolicyVersion"','activated_at','INSERT')
     OR has_column_privilege(current_user,'public."ScoringPolicyVersion"','activated_at','UPDATE')
     OR has_column_privilege(current_user,'public."ScoringPolicyVersion"','version','UPDATE')
     OR has_column_privilege(current_user,'public."ScoringPolicyVersion"','weight','UPDATE')
     OR has_table_privilege(current_user,'public."ScoringPolicyVersion"','DELETE,TRUNCATE,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected scoring policy draft access contract';
  END IF;
  BEGIN
    UPDATE public."ScoringPolicyVersion" SET activated_at=CURRENT_TIMESTAMP,version=version+1 WHERE policy_version_id=pid;
    RAISE EXCEPTION 'Direct activation unexpectedly permitted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF existing IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.policy_version_id),'[]'::jsonb)
    FROM public."ScoringPolicyVersion" v WHERE v.policy_version_id<>pid) THEN
    RAISE EXCEPTION 'Existing scoring versions changed during draft creation';
  END IF;
  RAISE NOTICE 'PASS: scoring policy draft INSERT, sequence access, protected activation and unchanged existing versions';
END
$draft_regression$;
-- Real initial role assignment on disposable rows, including its 008 trigger.
-- Unlike the earlier zero-row probes, AuditLog inserts advance its sequence
-- even after rollback. No existing accounts or permission sets are changed here.
DO $initial_accounts$
DECLARE
  actor text;
  target text;
  target_role text;
  rid integer;
  ids integer[];
  faculty text;
  outsider text;
  forbidden_id integer;
BEGIN
  SELECT u.user_id INTO STRICT actor FROM public."User" u JOIN public."UserRole" ur USING (user_id)
    JOIN public."Role" r USING (role_id)
    WHERE r.code='administrator' AND u.is_active IS NOT FALSE AND NOT u.must_change_password
      AND (SELECT count(*) FROM public."UserRole" WHERE user_id=u.user_id)=1
      AND (SELECT count(DISTINCT p.code) FROM public."UserPermission" up JOIN public."Permission" p USING (permission_id)
        JOIN public."RoleAllowedPermission" a ON a.role_id=r.role_id AND a.permission_code=p.code
        WHERE up.user_id=u.user_id AND p.code IN ('users.manage','roles.manage','administrators.manage'))=3
    ORDER BY u.user_id LIMIT 1;
  SELECT faculty_id INTO STRICT faculty FROM public."Faculty" ORDER BY faculty_id LIMIT 1;
  SELECT ur.user_id INTO STRICT outsider FROM public."UserRole" ur JOIN public."Role" r USING (role_id)
    WHERE r.code='student' ORDER BY ur.user_id LIMIT 1;
  SELECT permission_id INTO STRICT forbidden_id FROM public."Permission" WHERE code='administrators.manage';
  FOREACH target_role IN ARRAY ARRAY['student','manager','administrator'] LOOP
    target := 'DB01-INIT-'||target_role||'-'||pg_backend_pid()::text||'-'||txid_current()::text;
    SELECT role_id INTO STRICT rid FROM public."Role" WHERE code=target_role;
    SELECT coalesce(array_agg(permission_id ORDER BY permission_id),ARRAY[]::integer[]) INTO ids
      FROM public."RolePermission" WHERE role_id=rid;
    INSERT INTO public."User"(user_id,is_active,email,password_hash,full_name,must_change_password)
      VALUES (target,true,target||'@example.invalid','not-a-login-hash','DB01 disposable test',true);
    IF target_role='student' THEN
      INSERT INTO public."Student"(user_id,faculty_id,enrollment_year) VALUES (target,faculty,2026);
    ELSIF target_role='manager' THEN
      INSERT INTO public."Manager"(user_id) VALUES (target);
    ELSE INSERT INTO public."Administrator"(user_id) VALUES (target);
    END IF;
    BEGIN
      PERFORM public.local_admin_initialize_account(outsider,target,target_role,ids,'denied');
      RAISE EXCEPTION 'Student actor unexpectedly initialized an account';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    IF target_role='manager' THEN
      BEGIN
        PERFORM public.local_admin_initialize_account(actor,target,target_role,ARRAY[forbidden_id],'denied');
        RAISE EXCEPTION 'Manager received a forbidden permission';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      -- Exercise the custom-set path as well as the two default-set paths.
      ids := ARRAY[]::integer[];
    END IF;
    PERFORM public.local_admin_initialize_account(actor,target,target_role,ids,'DB01 rollback test');
    IF NOT EXISTS (SELECT FROM public."UserRole" WHERE user_id=target AND role_id=rid)
       OR NOT (SELECT permissions_initialized FROM public."User" WHERE user_id=target)
       OR ids IS DISTINCT FROM (SELECT coalesce(array_agg(permission_id ORDER BY permission_id),ARRAY[]::integer[])
         FROM public."UserPermission" WHERE user_id=target)
       OR (SELECT count(*) FROM public."AuditLog" WHERE entity_id=target AND action='user.create' AND actor_user_id=actor)<>1 THEN
      RAISE EXCEPTION 'Initial role, permission or audit mismatch for %',target_role;
    END IF;
    BEGIN
      PERFORM public.local_admin_initialize_account(actor,target,target_role,ids,'denied');
      RAISE EXCEPTION 'Existing account unexpectedly initialized again';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  IF has_any_column_privilege(current_user,'public."UserPermission"','INSERT')
     OR has_table_privilege(current_user,'public."UserPermission"','DELETE') THEN
    RAISE EXCEPTION 'Unexpected direct permission writes';
  END IF;
  RAISE NOTICE 'PASS: initial Student/Manager/Admin roles, permission sets, audited creation and negative probes';
END
$initial_accounts$;
SET CONSTRAINTS ALL IMMEDIATE;
RESET ROLE;
ROLLBACK;
-- END DB-01 ADMIN REGRESSION TEST
\else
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
\endif
