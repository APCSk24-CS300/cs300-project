BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_publisher') THEN
    CREATE ROLE phase_c_publisher NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_evidence_cleanup') THEN
    CREATE ROLE phase_c_evidence_cleanup NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_score_reader') THEN
    CREATE ROLE phase_c_score_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests') THEN
    CREATE ROLE phase_c_requests NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_payload_reader') THEN
    CREATE ROLE phase_c_payload_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('phase_c_publisher','phase_c_evidence_cleanup','phase_c_score_reader','phase_c_requests','phase_c_payload_reader')
    AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolinherit OR
      (rolname NOT IN ('phase_c_requests','phase_c_publisher') AND rolcanlogin)))
    -- Supabase grants its postgres administration role membership in every new role.
    OR EXISTS (SELECT FROM pg_auth_members WHERE member <> 'postgres'::regrole::oid AND (roleid IN (
      SELECT oid FROM pg_roles WHERE rolname IN ('phase_c_publisher','phase_c_evidence_cleanup','phase_c_score_reader','phase_c_requests','phase_c_payload_reader'))
      OR member IN (SELECT oid FROM pg_roles WHERE rolname IN ('phase_c_publisher','phase_c_evidence_cleanup','phase_c_score_reader','phase_c_requests','phase_c_payload_reader')))) THEN
    RAISE EXCEPTION 'Unexpected Phase C role privileges';
  END IF;
END
$roles$;

-- Supabase's automatic postgres membership has SET FALSE. Permit ownership
-- transfer only during this transaction, then remove these extra grants.
GRANT phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader
  TO postgres WITH SET TRUE;
GRANT CREATE ON SCHEMA public TO phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader;

GRANT USAGE ON SCHEMA public TO phase_c_publisher, phase_c_evidence_cleanup, phase_c_score_reader, phase_c_requests, phase_c_payload_reader;
DO $connect$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO phase_c_publisher,phase_c_requests',current_database());
END
$connect$;
GRANT SELECT ON "User","UserRole","Role","UserPermission","RoleAllowedPermission","Permission",
  "Organization","OrganizationMember","Student","Semester","Faculty","TrainingPolicy","TrainingPolicySection","TrainingPolicyRule",
  "ManagerFaculty","StudentSemesterFaculty","SemesterTrainingPolicy" TO phase_c_publisher;
GRANT UPDATE (semester_id) ON "Semester" TO phase_c_publisher;
GRANT INSERT, UPDATE ON "ManagerFaculty","StudentSemesterFaculty" TO phase_c_publisher;
GRANT INSERT ON "SemesterTrainingPolicy","AuditLog" TO phase_c_publisher;
GRANT USAGE ON SEQUENCE "AuditLog_audit_id_seq" TO phase_c_publisher;
DO $publication$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['ManagerFaculty','StudentSemesterFaculty'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS phase_c_publish ON public.%I', name);
    EXECUTE format('CREATE POLICY phase_c_publish ON public.%I TO phase_c_publisher USING (true) WITH CHECK (true)', name);
  END LOOP;
END
$publication$;

CREATE OR REPLACE FUNCTION public.phase_c_deny_semester_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user IN ('phase_c_publisher','app_runtime') THEN
    RAISE EXCEPTION 'Semester access is for row locks only' USING ERRCODE='42501';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_c_deny_semester_update() FROM PUBLIC;
CREATE OR REPLACE TRIGGER phase_c_publisher_term_lock_only BEFORE UPDATE ON "Semester"
  FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();

CREATE OR REPLACE FUNCTION public.phase_c_publisher_lock_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user IN ('phase_c_publisher','phase_c_requests') THEN
    RAISE EXCEPTION 'Authority catalogue access is for row locks only' USING ERRCODE='42501';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_c_publisher_lock_only() FROM PUBLIC;
DO $locks$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES ('User','user_id'),('UserRole','role_id'),('Role','role_id'),
    ('UserPermission','permission_id'),('Permission','permission_id'),('RoleAllowedPermission','permission_code'))
    AS relation(name, column_name)
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER phase_c_publisher_lock_only BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_publisher_lock_only()', item.name);
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO phase_c_publisher', item.column_name, item.name);
	 EXECUTE format('GRANT UPDATE (%I) ON public.%I TO phase_c_requests', item.column_name, item.name);
  END LOOP;
END
$locks$;

CREATE OR REPLACE FUNCTION public.phase_c_manual_policy_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user='app_runtime' AND (TG_OP <> 'INSERT' OR NEW.activity_id IS NOT NULL OR
    NEW.evidence_ref NOT LIKE 'function7-review:%') THEN
    RAISE EXCEPTION 'Only newly reviewed faculty policy evidence can be inserted' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.phase_c_manual_policy_evidence() FROM PUBLIC;
CREATE OR REPLACE TRIGGER phase_c_manual_evidence_insert BEFORE INSERT ON "TrainingPolicyEvidence"
  FOR EACH ROW EXECUTE FUNCTION public.phase_c_manual_policy_evidence();
CREATE OR REPLACE TRIGGER phase_c_manual_evidence_lock_only BEFORE UPDATE ON "TrainingPolicyEvidence"
  FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_manual_policy_evidence();

GRANT SELECT (handle,created_at,expires_at,consumed_at,payload), UPDATE (payload) ON "RequestEvidenceStage" TO phase_c_evidence_cleanup;
DROP POLICY IF EXISTS phase_c_cleanup_read ON "RequestEvidenceStage";
CREATE POLICY phase_c_cleanup_read ON "RequestEvidenceStage" FOR SELECT TO phase_c_evidence_cleanup
  USING (consumed_at IS NULL AND expires_at <= statement_timestamp() AND created_at <= statement_timestamp() - interval '24 hours');
DROP POLICY IF EXISTS phase_c_cleanup_update ON "RequestEvidenceStage";
CREATE POLICY phase_c_cleanup_update ON "RequestEvidenceStage" FOR UPDATE TO phase_c_evidence_cleanup
  USING (consumed_at IS NULL AND expires_at <= statement_timestamp() AND created_at <= statement_timestamp() - interval '24 hours')
  WITH CHECK (consumed_at IS NULL AND expires_at <= statement_timestamp() AND
    created_at <= statement_timestamp() - interval '24 hours' AND payload IS NULL);

CREATE OR REPLACE FUNCTION public.phase_c_clean_expired_evidence(batch_size integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE removed integer;
BEGIN
  IF batch_size IS NULL OR batch_size NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid evidence cleanup batch size';
  END IF;
  WITH due AS (
    SELECT handle FROM public."RequestEvidenceStage"
    WHERE payload IS NOT NULL AND consumed_at IS NULL AND expires_at <= statement_timestamp()
      AND created_at <= statement_timestamp() - interval '24 hours'
    ORDER BY expires_at,handle LIMIT batch_size FOR UPDATE SKIP LOCKED
  )
  UPDATE public."RequestEvidenceStage" s SET payload=NULL FROM due WHERE s.handle=due.handle;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
REVOKE ALL ON FUNCTION public.phase_c_clean_expired_evidence(integer) FROM PUBLIC;
ALTER FUNCTION public.phase_c_clean_expired_evidence(integer) OWNER TO phase_c_evidence_cleanup;

GRANT SELECT (student_user_id,record_id,current_revision) ON "TrainingEvidenceState" TO phase_c_score_reader;
GRANT SELECT (record_id,revision,effect_status) ON "TrainingEvidenceEvent" TO phase_c_score_reader;
GRANT SELECT (request_id,owner_id,status) ON "ManagedRequest" TO phase_c_score_reader;
GRANT SELECT (request_id,outcome) ON "ManagedRequestDecision" TO phase_c_score_reader;
DO $projection$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['TrainingEvidenceState','TrainingEvidenceEvent','ManagedRequest','ManagedRequestDecision'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS phase_c_score_probe ON public.%I',name);
    EXECUTE format('CREATE POLICY phase_c_score_probe ON public.%I FOR SELECT TO phase_c_score_reader USING (true)',name);
  END LOOP;
END
$projection$;

-- Only aggregate completeness proofs, on the same snapshot as the authorized owned read.
CREATE OR REPLACE FUNCTION public.phase_c_owned_score_proof(student text)
RETURNS TABLE (evidence_count bigint, approved_request_exists boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT (SELECT count(*) FROM public."TrainingEvidenceState" s
    JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
    WHERE s.student_user_id=student AND e.effect_status<>'revoked'),
    EXISTS (SELECT FROM public."ManagedRequest" h LEFT JOIN public."ManagedRequestDecision" d USING (request_id)
      WHERE h.owner_id=student AND (h.status='approved' OR d.outcome='approved'))
$$;
REVOKE ALL ON FUNCTION public.phase_c_owned_score_proof(text) FROM PUBLIC;
ALTER FUNCTION public.phase_c_owned_score_proof(text) OWNER TO phase_c_score_reader;

-- The routing service can see workflow metadata. Bytes require the exact private payload function.
GRANT SELECT ON "User","UserRole","Role","UserPermission","RoleAllowedPermission","Permission",
  "Organization","OrganizationMember","Student","Semester","Faculty","Manager","Activity","ActivityManage","ActivityCategory",
  "Registration","Participation","Appeal","AppealStatus","AppealEvidence","RecognitionRequestDetail",
  "ActivityAwardCandidate","ActivityScoreAwardClaim","TrainingScore",
  "ScoreChange","ScoreAdjustment","TrainingPolicy","TrainingPolicyRule","TrainingPolicySection","SemesterTrainingPolicy",
  "ActivityTrainingPolicy","ActivityScore","ScoringPolicyVersion","ScoreCriterion","ParticipationListVersion",
  "TrainingEvidenceState","TrainingEvidenceEvent","AuditLog","Notification","NotificationDelivery","NotificationPreference"
  TO phase_c_requests;
GRANT SELECT,INSERT ON "ManagedRequest","ManagedRequestRevision","ManagedRequestAssignment","RequestInformationPrompt",
  "ManagedRequestDecision","ManagedRequestEvidence","ManagedRequestRevisionEvidence","RequestReplayReceipt",
  "RequestNoticeCorrelation","RequestEvidenceStage" TO phase_c_requests;
GRANT INSERT ON "ManagedRequestEvidencePayload","AuditLog","Notification","NotificationDelivery" TO phase_c_requests;
GRANT SELECT (evidence_id) ON "ManagedRequestEvidencePayload" TO phase_c_requests;
GRANT SELECT ON "FacultyAppealWindow" TO phase_c_requests;
GRANT UPDATE (faculty_id) ON "FacultyAppealWindow" TO phase_c_requests;
CREATE OR REPLACE TRIGGER phase_c_publisher_lock_only BEFORE UPDATE ON "FacultyAppealWindow"
  FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_publisher_lock_only();
DO $routing_locks$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES ('Manager','user_id'),('Activity','activity_id'),('Registration','registration_id'))
    AS relation(name,column_name)
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER phase_c_request_lock_only BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_publisher_lock_only()',item.name);
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO phase_c_requests',item.column_name,item.name);
  END LOOP;
END
$routing_locks$;
GRANT UPDATE (status,version,current_revision,withdrawn_at,next_routing_at,routing_failures) ON "ManagedRequest" TO phase_c_requests;
GRANT UPDATE (ended_at,end_reason) ON "ManagedRequestAssignment" TO phase_c_requests;
GRANT UPDATE (closure,closed_at,reply_revision,reply) ON "RequestInformationPrompt" TO phase_c_requests;
GRANT UPDATE (consumed_at,payload) ON "RequestEvidenceStage" TO phase_c_requests;
DO $workflow$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['ManagedRequest','ManagedRequestRevision','ManagedRequestAssignment','RequestInformationPrompt',
    'ManagedRequestDecision','ManagedRequestEvidence','ManagedRequestRevisionEvidence','RequestReplayReceipt',
    'RequestNoticeCorrelation','ManagedRequestEvidencePayload','FacultyAppealWindow',
    'ActivityTrainingPolicy','TrainingEvidenceState','TrainingEvidenceEvent'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS phase_c_workflow ON public.%I',name);
    EXECUTE format('CREATE POLICY phase_c_workflow ON public.%I TO phase_c_requests USING (true) WITH CHECK (true)',name);
  END LOOP;
  FOR name IN SELECT s.relname FROM pg_class s JOIN pg_namespace n ON n.oid=s.relnamespace
    JOIN pg_depend d ON d.objid=s.oid AND d.deptype IN ('a','i')
    JOIN pg_class t ON t.oid=d.refobjid WHERE n.nspname='public' AND s.relkind='S'
    AND has_table_privilege('phase_c_requests',t.oid,'INSERT')
  LOOP
    EXECUTE format('GRANT USAGE ON SEQUENCE public.%I TO phase_c_requests',name);
  END LOOP;
END
$workflow$;
DROP POLICY IF EXISTS phase_c_stage_owner ON "RequestEvidenceStage";
CREATE POLICY phase_c_stage_owner ON "RequestEvidenceStage" TO phase_c_requests
  USING (owner_id=current_setting('myhcmus.request_stage_owner',true))
  WITH CHECK (owner_id=current_setting('myhcmus.request_stage_owner',true));

GRANT SELECT (evidence_id,payload) ON "ManagedRequestEvidencePayload" TO phase_c_payload_reader;
GRANT SELECT (request_id,revision,evidence_id) ON "ManagedRequestRevisionEvidence" TO phase_c_payload_reader;
GRANT SELECT (request_id,owner_id,current_revision,status) ON "ManagedRequest" TO phase_c_payload_reader;
GRANT SELECT (request_id,manager_id,ended_at) ON "ManagedRequestAssignment" TO phase_c_payload_reader;
GRANT SELECT (user_id,is_active,must_change_password) ON "User" TO phase_c_payload_reader;
DO $payload$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['ManagedRequestEvidencePayload','ManagedRequestRevisionEvidence','ManagedRequest','ManagedRequestAssignment'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS phase_c_payload ON public.%I',name);
    EXECUTE format('CREATE POLICY phase_c_payload ON public.%I FOR SELECT TO phase_c_payload_reader USING (true)',name);
  END LOOP;
END
$payload$;
CREATE OR REPLACE FUNCTION public.phase_c_request_payload(actor text, request bigint, version integer, evidence bigint)
RETURNS bytea LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT p.payload FROM public."ManagedRequestEvidencePayload" p
  JOIN public."ManagedRequestRevisionEvidence" link USING(evidence_id)
  JOIN public."ManagedRequest" head USING(request_id)
  JOIN public."User" u ON u.user_id=$1 AND u.is_active IS NOT FALSE AND NOT u.must_change_password
  WHERE (head.request_id,link.revision,p.evidence_id)=($2,$3,$4)
    AND (head.owner_id=$1 OR (head.current_revision=$3 AND head.status IN
      ('pending_review','under_review','additional_information_required') AND EXISTS (
      SELECT FROM public."ManagedRequestAssignment" a WHERE a.request_id=$2 AND a.manager_id=$1 AND a.ended_at IS NULL)))
$$;
REVOKE ALL ON FUNCTION public.phase_c_request_payload(text,bigint,integer,bigint) FROM PUBLIC;
ALTER FUNCTION public.phase_c_request_payload(text,bigint,integer,bigint) OWNER TO phase_c_payload_reader;
REVOKE phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader
  FROM postgres GRANTED BY postgres;
REVOKE CREATE ON SCHEMA public FROM phase_c_evidence_cleanup, phase_c_score_reader, phase_c_payload_reader;
GRANT EXECUTE ON FUNCTION public.phase_c_request_payload(text,bigint,integer,bigint) TO phase_c_requests;
GRANT EXECUTE ON FUNCTION public.phase_c_owned_score_proof(text) TO phase_c_requests;

-- Also invoked by the fresh local initializer after it creates app_runtime.
CREATE OR REPLACE FUNCTION public.phase_c_apply_local_runtime() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN RETURN; END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'Phase C requires a restricted app_runtime role';
  END IF;
  GRANT SELECT,INSERT ON public."FacultyAppealWindow" TO app_runtime;
  GRANT UPDATE (opens_at,closes_at,version,updated_at,updated_by_user_id) ON public."FacultyAppealWindow" TO app_runtime;
  DROP POLICY IF EXISTS phase_c_window ON public."FacultyAppealWindow";
  CREATE POLICY phase_c_window ON public."FacultyAppealWindow" TO app_runtime USING (true) WITH CHECK (true);
  GRANT SELECT,INSERT ON public."RequestReplayReceipt" TO app_runtime;
  DROP POLICY IF EXISTS phase_c_window_replay ON public."RequestReplayReceipt";
  CREATE POLICY phase_c_window_replay ON public."RequestReplayReceipt" TO app_runtime
    USING (operation='save_appeal_window' AND request_id IS NULL)
    WITH CHECK (operation='save_appeal_window' AND request_id IS NULL);
  GRANT INSERT ON public."TrainingEvidenceReview",public."TrainingEvidenceState",public."TrainingEvidenceEvent",
    public."TrainingPolicyEvidence",public."TrainingAssessmentContext" TO app_runtime;
  GRANT UPDATE (revision,authorization_fence,reviewed_rows,confirmation_key,request_fingerprint,receipt)
    ON public."TrainingEvidenceReview" TO app_runtime;
  GRANT UPDATE (current_revision) ON public."TrainingEvidenceState" TO app_runtime;
  GRANT UPDATE (evidence_id) ON public."TrainingPolicyEvidence" TO app_runtime;
  GRANT UPDATE (semester_id) ON public."Semester" TO app_runtime;
  GRANT INSERT ON public."Participation",public."ParticipationListVersion",public."ParticipationConfirmationReplay" TO app_runtime;
  GRANT SELECT ON public."ParticipationConfirmationReplay" TO app_runtime;
  GRANT UPDATE (invalidated_at) ON public."Participation" TO app_runtime;
  GRANT USAGE ON SEQUENCE public."Participation_participation_id_seq" TO app_runtime;
  GRANT UPDATE (score_id) ON public."TrainingScore" TO app_runtime;
  GRANT UPDATE (change_id) ON public."ScoreChange" TO app_runtime;
  GRANT UPDATE (adjustment_id) ON public."ScoreAdjustment" TO app_runtime;
  GRANT UPDATE (appeal_id) ON public."Appeal" TO app_runtime;
  CREATE OR REPLACE TRIGGER phase_c_credit_lock_only BEFORE UPDATE ON public."TrainingScore"
    FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();
  CREATE OR REPLACE TRIGGER phase_c_credit_lock_only BEFORE UPDATE ON public."ScoreChange"
    FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();
  CREATE OR REPLACE TRIGGER phase_c_credit_lock_only BEFORE UPDATE ON public."ScoreAdjustment"
    FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();
  CREATE OR REPLACE TRIGGER phase_c_credit_lock_only BEFORE UPDATE ON public."Appeal"
    FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();
  GRANT UPDATE (discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id,verified_at)
    ON public."TrainingAssessmentContext" TO app_runtime;
  GRANT USAGE ON SEQUENCE public."TrainingPolicyEvidence_evidence_id_seq" TO app_runtime;
  DROP POLICY IF EXISTS phase_c_faculty_review_insert ON public."TrainingEvidenceReview";
  CREATE POLICY phase_c_faculty_review_insert ON public."TrainingEvidenceReview" FOR INSERT TO app_runtime
    WITH CHECK (faculty_id IS NOT NULL AND activity_id IS NULL);
  DROP POLICY IF EXISTS phase_c_faculty_review_update ON public."TrainingEvidenceReview";
  CREATE POLICY phase_c_faculty_review_update ON public."TrainingEvidenceReview" FOR UPDATE TO app_runtime
    USING (faculty_id IS NOT NULL AND activity_id IS NULL) WITH CHECK (faculty_id IS NOT NULL AND activity_id IS NULL);
  DROP POLICY IF EXISTS phase_c_faculty_state_insert ON public."TrainingEvidenceState";
  CREATE POLICY phase_c_faculty_state_insert ON public."TrainingEvidenceState" FOR INSERT TO app_runtime
    WITH CHECK (activity_id IS NULL AND occurrence_ref IS NULL);
  DROP POLICY IF EXISTS phase_c_faculty_state_update ON public."TrainingEvidenceState";
  CREATE POLICY phase_c_faculty_state_update ON public."TrainingEvidenceState" FOR UPDATE TO app_runtime
    USING (activity_id IS NULL AND occurrence_ref IS NULL) WITH CHECK (activity_id IS NULL AND occurrence_ref IS NULL);
  DROP POLICY IF EXISTS phase_c_faculty_event_insert ON public."TrainingEvidenceEvent";
  CREATE POLICY phase_c_faculty_event_insert ON public."TrainingEvidenceEvent" FOR INSERT TO app_runtime
    WITH CHECK (EXISTS (SELECT FROM public."TrainingEvidenceState" s
      WHERE s.record_id="TrainingEvidenceEvent".record_id AND s.activity_id IS NULL AND s.occurrence_ref IS NULL));
  GRANT EXECUTE ON FUNCTION public.phase_c_clean_expired_evidence(integer) TO app_runtime;
  GRANT EXECUTE ON FUNCTION public.phase_c_owned_score_proof(text) TO app_runtime;
  GRANT EXECUTE ON FUNCTION public.manager_faculty_for(text), public.faculty_manager_candidates(text),
    public.certified_faculty_for(text[],integer) TO phase_c_requests;
END
$$;
REVOKE ALL ON FUNCTION public.phase_c_apply_local_runtime() FROM PUBLIC;
SELECT public.phase_c_apply_local_runtime();

INSERT INTO schema_migrations(name) VALUES ('029_phase_c_authority_operations') ON CONFLICT DO NOTHING;
COMMIT;
