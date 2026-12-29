-- Provision the restricted local logins after a newly initialized Compose volume completes the numbered plan.
\connect "myHCMUS"
\getenv local_runtime_password F7_F10_RUNTIME_PASSWORD
\getenv local_ai_password F7_F10_AI_PASSWORD

BEGIN;
DO $role$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans WHERE version = 'd3.1-v1'
      AND origin = 'fresh' AND completed_at IS NOT NULL)
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime'
      AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE roleid = 'app_runtime'::regrole OR member = 'app_runtime'::regrole) THEN
    RAISE EXCEPTION 'Expected the fresh restricted app_runtime placeholder';
  END IF;
END
$role$;
\if :{?local_runtime_password}
\else
DO $$ BEGIN RAISE EXCEPTION 'F7_F10_RUNTIME_PASSWORD is required for fresh runtime provisioning'; END $$;
\endif
\if :{?local_ai_password}
\else
DO $$ BEGIN RAISE EXCEPTION 'F7_F10_AI_PASSWORD is required for fresh runtime provisioning'; END $$;
\endif
SELECT length(:'local_runtime_password') > 0 AND length(:'local_ai_password') > 0
  AND :'local_runtime_password' <> :'local_ai_password' AS distinct_passwords \gset
\if :distinct_passwords
\else
DO $$ BEGIN RAISE EXCEPTION 'Fresh runtime roles require distinct nonempty passwords'; END $$;
\endif
ALTER ROLE app_runtime LOGIN PASSWORD :'local_runtime_password';
ALTER ROLE ai_gateway NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'local_ai_password';
-- Publication uses app_runtime. Do not enable a separate Publisher login.
-- Requests uses app_runtime; do not enable a dedicated login.
REVOKE CONNECT, TEMPORARY ON DATABASE "myHCMUS" FROM PUBLIC;
GRANT CONNECT ON DATABASE "myHCMUS" TO app_runtime, ai_gateway;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_runtime, ai_gateway;

-- Reference and owner-published facts are consumed by the normal application.
GRANT SELECT ON "Role", "Permission", "RolePermission", "RoleAllowedPermission",
  "Faculty", "Major", "Department", "Club", "Organization", "ActivityCategory", "AppealStatus",
  "Semester", "ScoreCriterion", "ScoringPolicyVersion", "User", "UserRole", "UserPermission",
  "Student", "Manager", "Administrator", "OrganizationMember", "UserInterest",
  "Activity", "ActivityManage", "ActivityFollow", "ActivitySchedule", "ActivityEligibility",
  "ActivityEligibleYear", "ActivityScore", "Registration", "RegistrationSession",
  "RegistrationParticipationWindow", "Attendance", "Participation", "Appeal", "RequestAssignment",
  "RequestRevision", "RecognitionRequestDetail", "Recognition", "TrainingScore", "ScoreChange",
  "ScoreAdjustment", "ActivityAnnouncement", "ActivityAttachment", "ServiceLink", "SystemSetting",
  "AuditLog", "RefreshToken", "ImportSession", "Notification", "NotificationDelivery",
  "NotificationPreference", "AttendanceList", "AttendanceListMember", "ParticipationListVersion",
  "ActivityAwardCandidate", "ActivityScoreAwardClaim", "TrainingPolicy", "TrainingPolicySection",
  "TrainingPolicyRule", "TrainingPolicyEvidence", "TrainingAssessmentContext", "SemesterTrainingPolicy",
  "ActivityTrainingPolicy", "TrainingScoreRuleLink", "TrainingEvidenceReview", "TrainingEvidenceState",
  "TrainingEvidenceEvent" TO app_runtime;

-- Current normal paths: auth and profile, notifications, registration, activity and attendance input.
-- Official confirmation, evidence effects, publication, and Requests writes remain gated.
GRANT INSERT ON "User", "UserRole", "Student", "RefreshToken", "AuditLog", "Notification",
  "NotificationDelivery" TO app_runtime;
GRANT UPDATE (full_name, password_hash, must_change_password) ON "User" TO app_runtime;
GRANT DELETE ON "RefreshToken" TO app_runtime;
GRANT INSERT, UPDATE, DELETE ON "UserInterest", "NotificationPreference", "ActivityFollow" TO app_runtime;
GRANT UPDATE ON "NotificationDelivery" TO app_runtime;
GRANT UPDATE (read_at) ON "Notification" TO app_runtime;
GRANT INSERT, UPDATE ON "Registration", "Attendance", "Activity", "ActivitySchedule",
  "ActivityAttachment", "ImportSession", "AttendanceList" TO app_runtime;
GRANT INSERT ON "ActivityAnnouncement" TO app_runtime;
GRANT INSERT, DELETE ON "RegistrationSession", "RegistrationParticipationWindow", "ActivityManage",
  "ActivityEligibility", "ActivityEligibleYear", "AttendanceListMember" TO app_runtime;
GRANT DELETE ON "ActivitySchedule", "ActivityAttachment", "ImportSession" TO app_runtime;
-- BEGIN DB-01 WAITLIST REGRESSION ACCESS
-- RegistrationRepository.remove() deletes waiting entries, not confirmed history.
CREATE FUNCTION public.local_foundation_waitlist_delete_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $guard$
BEGIN
  IF current_user = 'app_runtime' AND OLD.status IS DISTINCT FROM 'waitlisted' THEN
    RAISE EXCEPTION 'Only waitlisted registrations may be deleted by app_runtime'
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$guard$;
REVOKE ALL ON FUNCTION public.local_foundation_waitlist_delete_only() FROM PUBLIC;
CREATE TRIGGER local_foundation_waitlist_delete_only
  BEFORE DELETE ON public."Registration" FOR EACH ROW
  EXECUTE FUNCTION public.local_foundation_waitlist_delete_only();
GRANT DELETE ON public."Registration" TO app_runtime;
-- END DB-01 WAITLIST REGRESSION ACCESS
-- FOR SHARE in access checks requires UPDATE privilege on at least one column.
-- These lock columns must remain unwritable; the Admin block below narrows
-- the OrganizationMember trigger to allow its normal ends_at update.
CREATE FUNCTION public.local_foundation_deny_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $guard$
BEGIN
  IF current_user = 'app_runtime' THEN
    RAISE EXCEPTION 'This local grant is for row locks only' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$guard$;
REVOKE ALL ON FUNCTION public.local_foundation_deny_update() FROM PUBLIC;

DO $locks$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('Organization','organization_id'), ('OrganizationMember','membership_id'),
    ('UserPermission','permission_id'),
    ('Permission','permission_id'), ('RoleAllowedPermission','permission_code'),
    ('ActivityManage','user_id')
  ) AS scope(relation, column_name)
  LOOP
    EXECUTE format('CREATE TRIGGER local_foundation_lock_only BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.local_foundation_deny_update()', item.relation);
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO app_runtime', item.column_name, item.relation);
  END LOOP;
END;
$locks$;
-- Role.version is writable; the role identity remains lock-only.
CREATE TRIGGER local_foundation_lock_only BEFORE UPDATE OF role_id ON public."Role"
  FOR EACH STATEMENT EXECUTE FUNCTION public.local_foundation_deny_update();

DO $permissions$
DECLARE relation text;
DECLARE sequence_name text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['ActivityTrainingPolicy','TrainingScoreRuleLink',
    'TrainingEvidenceReview','TrainingEvidenceState','TrainingEvidenceEvent']
  LOOP
    EXECUTE format('CREATE POLICY local_foundation_read ON public.%I FOR SELECT TO app_runtime USING (true)', relation);
  END LOOP;
  FOR sequence_name IN
    SELECT s.relname FROM pg_class s JOIN pg_namespace n ON n.oid = s.relnamespace
    JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a','i')
    JOIN pg_class t ON t.oid = d.refobjid
    WHERE n.nspname = 'public' AND s.relkind = 'S'
      AND has_table_privilege('app_runtime', t.oid, 'INSERT')
  LOOP
    EXECUTE format('GRANT USAGE ON SEQUENCE public.%I TO app_runtime', sequence_name);
  END LOOP;
END;
$permissions$;
GRANT USAGE ON SEQUENCE registration_queue_seq TO app_runtime;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ai_gateway;
GRANT USAGE ON SEQUENCE "AiFlag_flag_id_seq", "AiKnowledgeChunk_chunk_id_seq", "AiToolCall_tool_call_id_seq" TO ai_gateway;
GRANT SELECT ON SEQUENCE "AiKnowledgeChunk_chunk_id_seq" TO ai_gateway;

-- BEGIN DB-01 ADMIN REGRESSION ACCESS
-- DB-01 normal Admin access. This block is transaction-local during provisioning.
-- Existing isolated local databases may rehearse this block in a rollback transaction.
-- No role creation, password changes, ledger changes, or RLS changes.
-- Normal Admin requests continue to use the application's RBAC and audit checks.
DO $admin_compat$
DECLARE
  protected_columns constant text[] := ARRAY['membership_id','organization_id','user_id','responsibility','starts_at','scope_level'];
  expected_attributes text;
  existing_attributes text;
BEGIN
  IF current_database() <> 'myHCMUS' OR current_user <> (
      SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database())
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime'
      AND rolcanlogin AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE 'app_runtime'::regrole::oid IN (roleid, member)) THEN
    RAISE EXCEPTION 'Expected the restricted local runtime and database owner';
  END IF;
  IF (SELECT array_agg(attname::text ORDER BY attname::text) FROM pg_attribute
      WHERE attrelid = 'public."OrganizationMember"'::regclass AND attnum > 0 AND NOT attisdropped)
      IS DISTINCT FROM ARRAY['ends_at','membership_id','organization_id','responsibility','scope_level','starts_at','user_id']::text[] THEN
    RAISE EXCEPTION 'Unexpected OrganizationMember columns; review before applying';
  END IF;
  IF EXISTS (SELECT FROM pg_class WHERE oid IN ('public."User"'::regclass,
      'public."OrganizationMember"'::regclass, 'public."ActivityCategory"'::regclass,
      'public."ScoreCriterion"'::regclass, 'public."ServiceLink"'::regclass,
      'public."Manager"'::regclass, 'public."Administrator"'::regclass) AND relrowsecurity) THEN
    RAISE EXCEPTION 'Unexpected local Admin table RLS; review policies first';
  END IF;
  SELECT string_agg(a.attnum::text, ' ' ORDER BY c.ordinality) INTO expected_attributes
    FROM unnest(protected_columns) WITH ORDINALITY AS c(name, ordinality)
    JOIN pg_attribute a ON a.attrelid = 'public."OrganizationMember"'::regclass AND a.attname = c.name;
  SELECT t.tgattr::text INTO existing_attributes FROM pg_trigger t
    JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='public."OrganizationMember"'::regclass AND t.tgname='local_foundation_lock_only'
      AND t.tgfoid='public.local_foundation_deny_update()'::regprocedure
      AND t.tgtype=18 AND t.tgenabled='O' AND NOT t.tgisinternal AND t.tgqual IS NULL
      AND t.tgnargs=0 AND NOT p.prosecdef
      AND regexp_replace(p.prosrc,'[[:space:]]','','g') = regexp_replace(
        $body$BEGIN IF current_user = 'app_runtime' THEN RAISE EXCEPTION
        'This local grant is for row locks only' USING ERRCODE = '42501'; END IF; RETURN NULL; END;$body$,
        '[[:space:]]','','g');
  IF existing_attributes IS NULL OR existing_attributes NOT IN ('', expected_attributes) THEN
    RAISE EXCEPTION 'Unexpected OrganizationMember lock-only trigger; review before applying';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public."OrganizationMember"'::regclass
      AND tgname='office_membership_authority_write' AND tgenabled IN ('O','A')
      AND tgfoid='public.lock_faculty_authority_write()'::regprocedure AND tgtype=62) THEN
    RAISE EXCEPTION 'Missing faculty authority serialization trigger';
  END IF;
  IF EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."OrganizationMember"'::regclass
    AND attnum>0 AND NOT attisdropped AND attname NOT IN ('membership_id','ends_at')
    AND has_column_privilege('app_runtime',attrelid,attnum,'UPDATE')) THEN
    RAISE EXCEPTION 'Unexpected membership UPDATE privileges';
  END IF;
END
$admin_compat$;

-- AdminUserRepository: status, profile and temporary password versioning.
GRANT UPDATE (is_active, phone_number, version) ON public."User" TO app_runtime;
-- AdminOrganizationMemberRepository: end membership, not rewrite its authority identity.
GRANT UPDATE (ends_at) ON public."OrganizationMember" TO app_runtime;
CREATE OR REPLACE TRIGGER local_foundation_lock_only
  BEFORE UPDATE OF membership_id, organization_id, user_id, responsibility, starts_at, scope_level
  ON public."OrganizationMember" FOR EACH STATEMENT
  EXECUTE FUNCTION public.local_foundation_deny_update();
-- ReferenceDataRepository (specs/011): create, edit, move and remove organizations; the identifier stays lock-only.
GRANT INSERT (name, type, is_active, parent_organization_id, code, name_vi, name_en, faculty_id, updated_by),
  UPDATE (name, type, is_active, parent_organization_id, code, name_vi, name_en, faculty_id, version, updated_at, updated_by),
  DELETE ON public."Organization" TO app_runtime;
GRANT USAGE ON SEQUENCE public."Organization_organization_id_seq" TO app_runtime;
CREATE OR REPLACE TRIGGER local_foundation_lock_only
  BEFORE UPDATE OF organization_id ON public."Organization" FOR EACH STATEMENT
  EXECUTE FUNCTION public.local_foundation_deny_update();

-- AdminConfigRepository and ServiceLinkRepository use these exact insert/update columns.
-- Do not grant DELETE, identifier updates, or writes to existing scoring versions here.
GRANT INSERT (name, description), UPDATE (name, description, is_active, version)
  ON public."ActivityCategory" TO app_runtime;
GRANT INSERT (code, name, description), UPDATE (name, description, is_active, version)
  ON public."ScoreCriterion" TO app_runtime;
GRANT INSERT (name, url, description, display_order, is_active),
  UPDATE (name, url, description, display_order, is_active, version)
  ON public."ServiceLink" TO app_runtime;
-- The general sequence loop above checks table-level INSERT, not column grants.
GRANT USAGE ON SEQUENCE public."ActivityCategory_category_id_seq",
  public."ScoreCriterion_criterion_id_seq", public."ServiceLink_service_id_seq" TO app_runtime;
-- Restore ordinary profile and organization membership writes used by existing repositories.
-- The shared runtime relies on the existing application RBAC for these operations.
GRANT UPDATE (avatar_url) ON public."User" TO app_runtime;
GRANT INSERT (user_id, position_title) ON public."Manager" TO app_runtime;
GRANT INSERT (user_id, office_name, position_title) ON public."Administrator" TO app_runtime;
GRANT INSERT (organization_id, user_id, responsibility, starts_at, scope_level)
  ON public."OrganizationMember" TO app_runtime;
GRANT USAGE ON SEQUENCE public."OrganizationMember_membership_id_seq" TO app_runtime;
-- Restore the existing AdminConfigRepository draft INSERT and activation access.
DO $draft_access$
BEGIN
  IF EXISTS (SELECT FROM pg_class WHERE oid='public."ScoringPolicyVersion"'::regclass AND relrowsecurity)
     OR pg_get_serial_sequence('public."ScoringPolicyVersion"','policy_version_id')::regclass
        IS DISTINCT FROM 'public."ScoringPolicyVersion_policy_version_id_seq"'::regclass
     OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."ScoringPolicyVersion"'::regclass
       AND attnum>0 AND NOT attisdropped AND attname NOT IN ('policy_version_id','activated_at','version')
       AND has_column_privilege('app_runtime',attrelid,attnum,'UPDATE'))
     OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public."ScoringPolicyVersion"'::regclass
       AND attnum>0 AND NOT attisdropped
       AND attname NOT IN ('criterion_id','semester_id','activation_at','weight','min_points','max_points','semester_cap')
       AND has_column_privilege('app_runtime',attrelid,attnum,'INSERT'))
     OR has_table_privilege('app_runtime','public."ScoringPolicyVersion"','DELETE,TRUNCATE,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected scoring policy access contract; review before applying';
  END IF;
END
$draft_access$;
GRANT INSERT (criterion_id, semester_id, activation_at, weight, min_points, max_points, semester_cap)
  ON public."ScoringPolicyVersion" TO app_runtime;
GRANT USAGE ON SEQUENCE public."ScoringPolicyVersion_policy_version_id_seq" TO app_runtime;
-- END DB-01 ADMIN REGRESSION ACCESS
COMMIT;

DO $phase_c$
BEGIN
  IF to_regprocedure('public.phase_c_apply_local_runtime()') IS NOT NULL THEN
    PERFORM public.phase_c_apply_local_runtime();
  END IF;
  IF to_regprocedure('public.phase_d_apply_local_runtime()') IS NOT NULL THEN
    PERFORM public.phase_d_apply_local_runtime();
  END IF;
  IF to_regprocedure('public.phase_d_allow_first_occurrence()') IS NOT NULL THEN
    PERFORM public.phase_d_allow_first_occurrence();
  END IF;
  -- The historical Phase D helper above reinstalls its old lock-only grant.
  -- Preserve the numbered 044 activation contract after local provisioning.
  GRANT UPDATE (activated_at, version) ON public."ScoringPolicyVersion" TO app_runtime;
  REVOKE UPDATE (policy_version_id) ON public."ScoringPolicyVersion" FROM app_runtime;
  DROP TRIGGER IF EXISTS phase_d_runtime_lock_only ON public."ScoringPolicyVersion";
END
$phase_c$;
