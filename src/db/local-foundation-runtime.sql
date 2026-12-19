-- Provision the restricted local logins after a newly initialized Compose volume completes the numbered plan.
\connect "myHCMUS"
\getenv local_runtime_password F7_F10_RUNTIME_PASSWORD
\getenv local_ai_password F7_F10_AI_PASSWORD
\getenv local_publisher_password F7_F10_PHASE_C_PUBLISHER_PASSWORD
\getenv local_requests_password F7_F10_PHASE_C_REQUESTS_PASSWORD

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
\if :{?local_publisher_password}
ALTER ROLE phase_c_publisher LOGIN PASSWORD :'local_publisher_password';
\endif
\if :{?local_requests_password}
ALTER ROLE phase_c_requests LOGIN PASSWORD :'local_requests_password';
\endif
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
-- FOR SHARE in access checks requires UPDATE privilege on at least one column.
-- These relations have no application-issued UPDATE in the local foundation.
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
    ('UserRole','role_id'), ('UserPermission','permission_id'), ('Role','role_id'),
    ('Permission','permission_id'), ('RoleAllowedPermission','permission_code'),
    ('ActivityManage','user_id')
  ) AS scope(relation, column_name)
  LOOP
    EXECUTE format('CREATE TRIGGER local_foundation_lock_only BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.local_foundation_deny_update()', item.relation);
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO app_runtime', item.column_name, item.relation);
  END LOOP;
END;
$locks$;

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
COMMIT;

DO $phase_c$
BEGIN
  IF to_regprocedure('public.phase_c_apply_local_runtime()') IS NOT NULL THEN
    PERFORM public.phase_c_apply_local_runtime();
  END IF;
  IF to_regprocedure('public.phase_c_replace_manager_permissions(text,text,integer[],integer,text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.phase_c_replace_manager_permissions(text,text,integer[],integer,text) TO app_runtime;
  END IF;
  IF to_regprocedure('public.phase_d_apply_local_runtime()') IS NOT NULL THEN
    PERFORM public.phase_d_apply_local_runtime();
  END IF;
  IF to_regprocedure('public.phase_d_allow_first_occurrence()') IS NOT NULL THEN
    PERFORM public.phase_d_allow_first_occurrence();
  END IF;
END
$phase_c$;
