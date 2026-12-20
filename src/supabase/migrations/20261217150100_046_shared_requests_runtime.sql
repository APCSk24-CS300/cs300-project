-- 046: shared F7/F10 Requests runtime and signed private scoring reads.
-- Hosted companion: requires coordinated Backend cutover; no local numbered receipt or role retirement.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
-- Supabase owns the restricted definer functions through NOLOGIN roles. Match the
-- temporary ownership-membership convention used by hosted 029/034/035.
DO $hosted_guard$
BEGIN
 IF current_user <> 'postgres' OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN
 ('app_runtime','phase_c_requests','phase_c_publisher','ai_gateway','phase_c_score_reader','phase_c_payload_reader','phase_d_scope_reader')
 AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit
 OR (r.rolname IN ('phase_c_score_reader','phase_c_payload_reader','phase_d_scope_reader') AND r.rolcanlogin)
 OR EXISTS (SELECT FROM pg_auth_members m WHERE (m.roleid=r.oid OR m.member=r.oid) AND m.member<>'postgres'::regrole::oid))) THEN
   RAISE EXCEPTION 'Unexpected hosted service role contract';
 END IF;
 IF EXISTS (SELECT FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE c.oid IN
 ('public."TrainingPolicyEvidence"'::regclass,'public."TrainingAssessmentContext"'::regclass,
 'public."ManagedRequestEvidencePayload"'::regclass,'public."RequestEvidenceStage"'::regclass)
 AND (NOT c.relrowsecurity OR r.rolname IN ('app_runtime','phase_c_requests','phase_c_publisher','ai_gateway'))) THEN
   RAISE EXCEPTION 'Hosted private relations require RLS and separate ownership';
 END IF;
END $hosted_guard$;
GRANT phase_c_score_reader, phase_c_payload_reader, phase_d_scope_reader TO postgres WITH INHERIT TRUE, SET TRUE;
-- Existing and default Supabase function ACLs may include browser roles. Do not
-- expose any of the private projections or scope helpers via those roles.
REVOKE EXECUTE ON FUNCTION public.phase_d_scoring_claims(), public.phase_c_owned_score_proof(text),
 public.phase_c_request_payload(text,bigint,integer,bigint), public.phase_d_approved_request_effects(text,integer),
 public.phase_d_score_inventory_reference(text), public.phase_d_score_inventory(text),
 public.phase_d_request_scoring_scope(), public.phase_d_owned_scoped_effects(text,integer),
 public.phase_d_require_score_lineage(), public.phase_d_require_request_evidence(),
 public.phase_d_require_scoped_evidence_lineage() FROM PUBLIC, anon, authenticated, service_role, ai_gateway;
-- Restore only F7 scoring readers which the numbered local foundation supplies.
GRANT SELECT ON public."TrainingPolicyEvidence",public."TrainingAssessmentContext",public."TrainingEvidenceReview",
 public."TrainingEvidenceState",public."TrainingEvidenceEvent",public."ActivityTrainingPolicy",
 public."TrainingScoreRuleLink",public."ParticipationListVersion",public."ActivityAwardCandidate",
 public."ActivityScoreAwardClaim",public."ParticipationConfirmationReplay" TO app_runtime;
DO $readers$
DECLARE n text; relation_kind text;
BEGIN
 FOREACH n IN ARRAY ARRAY['TrainingEvidenceReview','TrainingEvidenceState','TrainingEvidenceEvent',
  'ActivityTrainingPolicy','TrainingScoreRuleLink','ParticipationListVersion','ActivityAwardCandidate',
  'ActivityScoreAwardClaim','ParticipationConfirmationReplay'] LOOP
  SELECT c.relkind::text INTO STRICT relation_kind FROM pg_class c
    JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND c.relname=n;
  IF relation_kind IN ('r','p') THEN
   EXECUTE format('CREATE POLICY shared_requests_hosted_reader ON public.%I FOR SELECT TO app_runtime USING (true)',n);
   RAISE NOTICE 'Hosted reader: % (relkind %) uses table policy',n,relation_kind;
  ELSIF relation_kind IN ('v','m') THEN
   -- Views receive the SELECT grant above; keep their existing definition and underlying access semantics.
   RAISE NOTICE 'Hosted reader: % (relkind %) uses SELECT grant only',n,relation_kind;
  ELSE
   RAISE EXCEPTION 'Unexpected hosted reader relation kind % for %',relation_kind,n;
  END IF;
 END LOOP;
END $readers$;
-- Hosted 034 has the insert policy but not the local 039 lock reconciliation.
-- A row-lock remains a read of verified evidence, not permission to update it.
CREATE POLICY shared_requests_hosted_review_lock ON public."TrainingPolicyEvidence" FOR UPDATE TO app_runtime
 USING (status='verified' AND EXISTS (
 SELECT FROM public."TrainingEvidenceState" AS state JOIN public."TrainingEvidenceReview" AS review
 ON review.review_id::text=split_part("TrainingPolicyEvidence".evidence_ref,':',2)
 WHERE state.record_id::text=split_part("TrainingPolicyEvidence".occurrence_key,':',2)
 AND state.student_user_id="TrainingPolicyEvidence".student_user_id
 AND state.semester_id="TrainingPolicyEvidence".semester_id AND state.policy_key="TrainingPolicyEvidence".policy_key
 AND state.activity_id IS NOT DISTINCT FROM "TrainingPolicyEvidence".activity_id
 AND review.actor_user_id="TrainingPolicyEvidence".verified_by_user_id
 AND review.receipt IS NULL AND review.expires_at>statement_timestamp()
 AND (review.semester_id,review.policy_key,review.interpretation_revision)=
 (state.semester_id,state.policy_key,state.interpretation_revision))) WITH CHECK (false);
DO $check$
BEGIN
  IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name='045_shared_publisher_runtime')
    OR NOT EXISTS (SELECT FROM pg_proc p
      WHERE p.oid='public.phase_d_require_score_lineage()'::regprocedure
      AND p.prosecdef AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname='postgres')
      AND regexp_replace(p.prosrc,'[[:space:]]','','g') =
          regexp_replace($baseline$DECLARE
  origin_role text := current_setting('role');
BEGIN
  IF origin_role='none' THEN origin_role := session_user; END IF;
  IF origin_role NOT IN ('app_runtime','phase_c_requests') THEN RETURN NULL; END IF;
  IF NEW.recognition_id IS NOT NULL AND origin_role='phase_c_requests' AND EXISTS (
    SELECT FROM public."RecognitionEntitlement" m
    JOIN public."Recognition" n ON n.recognition_id=NEW.recognition_id
    JOIN public."ManagedRequest" h ON h.owner_id=n.student_user_id AND h.kind='external_recognition'
    JOIN public."ManagedRequestDecision" d USING (request_id)
    WHERE m.score_id=NEW.score_id AND h.status='approved' AND h.current_revision=d.revision
      AND d.outcome='approved' AND d.effect_ref='recognition:'||n.recognition_id::text
      AND d.reviewer_id=NEW.awarded_by_user_id
      AND public.phase_d_live_manager(d.reviewer_id,'appeal.review')
      AND public.phase_d_live_manager(d.reviewer_id,'score.submit')
  ) THEN RETURN NULL; END IF;
  IF NEW.participation_id IS NOT NULL AND EXISTS (
    SELECT FROM public."ActivityScoreAwardClaim" c
    JOIN public."TrainingScoreRuleLink" m USING (activity_id,score_id)
    JOIN public."ActivityTrainingPolicy" b USING (activity_id)
    WHERE c.score_id=NEW.score_id AND b.mode='required_numeric_base'
      AND (m.semester_id,m.policy_key,m.interpretation_revision,m.rule_key)=
          (b.semester_id,b.policy_key,b.interpretation_revision,b.base_rule_key)
      AND (c.policy_version_id,c.criterion_id,c.semester_id)=(b.policy_version_id,b.criterion_id,b.semester_id)
      AND ((origin_role='app_runtime' AND c.origin='participation'
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'attendance.record')
        AND EXISTS (SELECT FROM public."ParticipationListVersion" v
          JOIN public."Participation" p ON p.participation_id=NEW.participation_id
          WHERE v.activity_id=c.activity_id AND v.confirmed_by_user_id=NEW.awarded_by_user_id
            AND v.confirmed_at=NEW.awarded_at AND v.scoring_semester_id=c.semester_id
            AND v.snapshot->'participants' @> jsonb_build_array(jsonb_build_object('student',
                jsonb_build_object('studentNumber',c.student_id,'registrationId',p.registration_id::text)))))
      OR (origin_role='phase_c_requests' AND c.origin='internal_appeal'
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'score.submit')
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'appeal.review')
        AND EXISTS (SELECT FROM public."ManagedRequest" h JOIN public."ManagedRequestDecision" d USING (request_id)
          WHERE h.owner_id=c.student_id AND h.activity_id=c.activity_id AND h.kind='activity_score_appeal'
            AND h.status='approved' AND d.outcome='approved' AND d.revision=h.current_revision
            AND d.reviewer_id=NEW.awarded_by_user_id AND d.effect_ref='activity-base:'||NEW.score_id::text)))
  ) THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Restricted scoring requires approved effect lineage' USING ERRCODE='42501';
END$baseline$,'[[:space:]]','','g'))
    OR NOT EXISTS (SELECT FROM pg_trigger
      WHERE tgrelid='public."TrainingScore"'::regclass AND tgname='phase_d_score_lineage'
      AND tgfoid='public.phase_d_require_score_lineage()'::regprocedure
      AND tgdeferrable AND tginitdeferred AND tgenabled='O') THEN
    RAISE EXCEPTION 'Unexpected numeric scoring lineage baseline';
  END IF;
END
$check$;
CREATE OR REPLACE FUNCTION public.phase_d_require_score_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
DECLARE
  origin_role text := current_setting('role');
  v_signed_claim jsonb := public.phase_d_scoring_claims();
BEGIN
  IF origin_role='none' THEN origin_role := session_user; END IF;
  IF origin_role NOT IN ('app_runtime','phase_c_requests') THEN RETURN NULL; END IF;
  IF NEW.recognition_id IS NOT NULL AND EXISTS (
    SELECT FROM public."RecognitionEntitlement" m
    JOIN public."Recognition" n ON n.recognition_id=NEW.recognition_id
    JOIN public."ManagedRequest" h ON h.owner_id=n.student_user_id AND h.kind='external_recognition'
    JOIN public."ManagedRequestDecision" d USING (request_id)
    WHERE m.score_id=NEW.score_id AND h.status='approved' AND h.current_revision=d.revision
      AND d.outcome='approved' AND d.effect_ref='recognition:'||n.recognition_id::text
      AND d.reviewer_id=NEW.awarded_by_user_id
      AND (origin_role<>'app_runtime' OR (v_signed_claim->>'operation'='request_approve'
        AND v_signed_claim->>'request'=h.request_id::text AND v_signed_claim->>'assignment'=d.assignment_id::text
        AND v_signed_claim->>'revision'=d.revision::text AND v_signed_claim->>'actor'=d.reviewer_id
        AND v_signed_claim->>'student'=h.owner_id AND v_signed_claim->>'semester'=h.semester_id::text))
      AND public.phase_d_live_manager(d.reviewer_id,'appeal.review')
      AND public.phase_d_live_manager(d.reviewer_id,'score.submit')
  ) THEN RETURN NULL; END IF;
  IF NEW.participation_id IS NOT NULL AND EXISTS (
    SELECT FROM public."ActivityScoreAwardClaim" c
    JOIN public."TrainingScoreRuleLink" m USING (activity_id,score_id)
    JOIN public."ActivityTrainingPolicy" b USING (activity_id)
    WHERE c.score_id=NEW.score_id AND b.mode='required_numeric_base'
      AND (m.semester_id,m.policy_key,m.interpretation_revision,m.rule_key)=
          (b.semester_id,b.policy_key,b.interpretation_revision,b.base_rule_key)
      AND (c.policy_version_id,c.criterion_id,c.semester_id)=(b.policy_version_id,b.criterion_id,b.semester_id)
      AND ((origin_role='app_runtime' AND c.origin='participation'
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'attendance.record')
        AND EXISTS (SELECT FROM public."ParticipationListVersion" v
          JOIN public."Participation" p ON p.participation_id=NEW.participation_id
          WHERE v.activity_id=c.activity_id AND v.confirmed_by_user_id=NEW.awarded_by_user_id
            AND v.confirmed_at=NEW.awarded_at AND v.scoring_semester_id=c.semester_id
            AND v.snapshot->'participants' @> jsonb_build_array(jsonb_build_object('student',
                jsonb_build_object('studentNumber',c.student_id,'registrationId',p.registration_id::text)))))
      OR (c.origin='internal_appeal'
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'score.submit')
        AND public.phase_d_live_manager(NEW.awarded_by_user_id,'appeal.review')
        AND EXISTS (SELECT FROM public."ManagedRequest" h JOIN public."ManagedRequestDecision" d USING (request_id)
          WHERE h.owner_id=c.student_id AND h.activity_id=c.activity_id AND h.kind='activity_score_appeal'
            AND h.status='approved' AND d.outcome='approved' AND d.revision=h.current_revision
            AND d.reviewer_id=NEW.awarded_by_user_id AND d.effect_ref='activity-base:'||NEW.score_id::text
            AND (origin_role<>'app_runtime' OR (v_signed_claim->>'operation'='request_approve'
        AND v_signed_claim->>'request'=h.request_id::text AND v_signed_claim->>'assignment'=d.assignment_id::text
        AND v_signed_claim->>'revision'=d.revision::text AND v_signed_claim->>'actor'=d.reviewer_id
        AND v_signed_claim->>'student'=h.owner_id AND v_signed_claim->>'semester'=h.semester_id::text)))))
  ) THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Restricted scoring requires approved effect lineage' USING ERRCODE='42501';
END
$$;
DO $check$
BEGIN
  IF EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('app_runtime','phase_c_requests','ai_gateway')
    AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
      OR has_function_privilege(r.oid,'public.phase_d_require_score_lineage()'::regprocedure,'EXECUTE'))) THEN
    RAISE EXCEPTION 'Unexpected restricted role or function privilege';
  END IF;
END
$check$;

-- Shared workflow grants. No destructive history privileges.
GRANT SELECT, INSERT ON public."ManagedRequest", public."ManagedRequestRevision",
 public."ManagedRequestAssignment", public."ManagedRequestEvidence",
 public."ManagedRequestRevisionEvidence", public."RequestReplayReceipt",
 public."RequestNoticeCorrelation" TO app_runtime;
GRANT UPDATE (status,version,current_revision,withdrawn_at,next_routing_at,routing_failures)
 ON public."ManagedRequest" TO app_runtime;
GRANT UPDATE (ended_at,end_reason) ON public."ManagedRequestAssignment" TO app_runtime;
GRANT SELECT, INSERT ON public."RequestEvidenceStage" TO app_runtime;
GRANT UPDATE (consumed_at,payload) ON public."RequestEvidenceStage" TO app_runtime;
GRANT INSERT ON public."ManagedRequestEvidencePayload" TO app_runtime;
GRANT SELECT (evidence_id) ON public."ManagedRequestEvidencePayload" TO app_runtime;
DO $workflow$
DECLARE n text; seq text;
BEGIN
 FOREACH n IN ARRAY ARRAY['ManagedRequest','ManagedRequestRevision','ManagedRequestAssignment',
 'ManagedRequestEvidence','ManagedRequestRevisionEvidence','RequestReplayReceipt','RequestNoticeCorrelation'] LOOP
  EXECUTE format('CREATE POLICY shared_requests_workflow ON public.%I TO app_runtime USING (true) WITH CHECK (true)',n);
 END LOOP;
 FOR seq IN SELECT DISTINCT s.relname FROM pg_class s JOIN pg_namespace ns ON ns.oid=s.relnamespace
  JOIN pg_depend d ON d.objid=s.oid AND d.deptype IN ('a','i') JOIN pg_class t ON t.oid=d.refobjid
  WHERE ns.nspname='public' AND s.relkind='S' AND t.relnamespace=ns.oid AND t.relname IN
  ('ManagedRequest','ManagedRequestRevision','ManagedRequestAssignment','ManagedRequestEvidence',
   'ManagedRequestRevisionEvidence','RequestReplayReceipt','RequestNoticeCorrelation','RequestEvidenceStage','ManagedRequestEvidencePayload') LOOP
  EXECUTE format('GRANT USAGE ON SEQUENCE public.%I TO app_runtime',seq);
 END LOOP;
END $workflow$;
-- Do not trust the old unsigned owner setting on the shared login.
CREATE POLICY shared_requests_stage_owner ON public."RequestEvidenceStage" TO app_runtime
 USING (owner_id=(SELECT CASE WHEN c->>'operation'='evidence_stage' THEN c->>'actor' END
                   FROM (SELECT public.phase_d_scoring_claims() AS c) signed))
 WITH CHECK (owner_id=(SELECT CASE WHEN c->>'operation'='evidence_stage' THEN c->>'actor' END
                   FROM (SELECT public.phase_d_scoring_claims() AS c) signed));
-- Reuse the existing bounded payload reader and MAC verifier. No new runtime role/key.
-- Shared runtime is the only supported payload reader after coordinated cutover.
GRANT EXECUTE ON FUNCTION public.phase_d_scoring_claims() TO phase_c_payload_reader;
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
 AND (session_user='app_runtime' AND EXISTS (
 SELECT FROM (SELECT public.phase_d_scoring_claims() AS c) signed
 WHERE c->>'operation'='evidence_read' AND c->>'actor'=$1 AND c->>'request'=$2::text
 AND c->>'revision'=$3::text AND c->>'evidence'=$4::text));
$$;
REVOKE ALL ON FUNCTION public.phase_c_request_payload(text,bigint,integer,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.phase_c_request_payload(text,bigint,integer,bigint) TO app_runtime;
-- The legacy metadata path never reads storage_key or bytes.
GRANT SELECT (appeal_id,evidence_id,mime_type,size_bytes,uploaded_at) ON public."AppealEvidence" TO app_runtime;
CREATE POLICY shared_requests_payload_insert ON public."ManagedRequestEvidencePayload" FOR INSERT TO app_runtime WITH CHECK (true);
CREATE POLICY shared_requests_payload_id ON public."ManagedRequestEvidencePayload" FOR SELECT TO app_runtime USING (true);
-- PostgreSQL needs a column UPDATE grant for FOR UPDATE. Block actual key changes.
GRANT UPDATE (user_id) ON public."Manager" TO app_runtime;
CREATE TRIGGER shared_requests_manager_key_lock_only BEFORE UPDATE OF user_id ON public."Manager"
 FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();

-- Complete F10 workflow privileges: exact operations, no DELETE/TRUNCATE or history UPDATE.
GRANT SELECT,INSERT ON public."RequestInformationPrompt",public."ManagedRequestDecision" TO app_runtime;
GRANT UPDATE (closure,closed_at,reply_revision,reply) ON public."RequestInformationPrompt" TO app_runtime;
GRANT USAGE ON SEQUENCE public."RequestInformationPrompt_prompt_id_seq" TO app_runtime;
CREATE POLICY shared_requests_prompt_workflow ON public."RequestInformationPrompt" TO app_runtime USING (true) WITH CHECK (true);
CREATE POLICY shared_requests_decision_read ON public."ManagedRequestDecision" FOR SELECT TO app_runtime USING (true);
CREATE POLICY shared_requests_decision_insert ON public."ManagedRequestDecision" FOR INSERT TO app_runtime WITH CHECK (true);
-- Lock only the payload identity, not the bytes. Existing immutable payload is not updated by this candidate.
GRANT UPDATE (evidence_id) ON public."ManagedRequestEvidencePayload" TO app_runtime;
CREATE POLICY shared_requests_payload_lock ON public."ManagedRequestEvidencePayload" FOR UPDATE TO app_runtime USING (true) WITH CHECK (false);
CREATE TRIGGER shared_requests_payload_key_lock_only BEFORE UPDATE ON public."ManagedRequestEvidencePayload"
 FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update();
GRANT SELECT ON public."Recognition",public."RecognitionRequestDetail" TO app_runtime;
GRANT INSERT ON public."Appeal",public."Recognition",public."RecognitionRequestDetail",public."RecognitionEntitlement" TO app_runtime;
GRANT USAGE ON SEQUENCE public."Appeal_appeal_id_seq",public."Recognition_recognition_id_seq" TO app_runtime;
-- Existing F7 UPDATE grants on Activity/Registration already permit row locks.
-- Participation has a writable invalidated_at column; TrainingPolicyEvidence has existing lock-only grant.
CREATE OR REPLACE FUNCTION public.phase_d_request_scoring_scope() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS claim)
  SELECT claim FROM signed
  WHERE current_user IN ('app_runtime','phase_c_requests') AND (
    (claim->>'operation' IN ('student_subject','owned_score') AND claim->>'actor' = claim->>'student')
    OR (claim->>'operation' IN ('request_read','request_approve') AND EXISTS (
      SELECT FROM public."ManagedRequest" h JOIN public."ManagedRequestAssignment" a USING (request_id)
      WHERE h.request_id = (signed.claim->>'request')::bigint AND h.owner_id = signed.claim->>'student'
        AND h.semester_id = (signed.claim->>'semester')::integer AND h.current_revision = (signed.claim->>'revision')::integer
        AND h.version = (signed.claim->>'version')::integer
        AND a.assignment_id = (signed.claim->>'assignment')::bigint AND a.ended_at IS NULL
        AND a.manager_id = signed.claim->>'actor'
        AND h.status IN ('pending_review','under_review','additional_information_required')
        AND public.phase_d_live_manager(a.manager_id,'appeal.review')
        AND (signed.claim->>'operation' = 'request_read' OR
          (h.status IN ('under_review','additional_information_required')
            AND public.phase_d_live_manager(a.manager_id,'score.submit')))
    )))
$$;
GRANT EXECUTE ON FUNCTION public.phase_d_request_scoring_scope() TO app_runtime;
CREATE POLICY shared_requests_scoped_evidence_lock ON public."TrainingPolicyEvidence" FOR UPDATE TO app_runtime
 USING (student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')) WITH CHECK (false);
CREATE POLICY shared_requests_request_state_insert ON public."TrainingEvidenceState" FOR INSERT TO app_runtime
 WITH CHECK (activity_id IS NULL AND student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 AND semester_id::text=(SELECT public.phase_d_request_scoring_scope()->>'semester')
 AND (SELECT public.phase_d_request_scoring_scope()->>'operation')='request_approve');
CREATE POLICY shared_requests_request_state_update ON public."TrainingEvidenceState" FOR UPDATE TO app_runtime
 USING (activity_id IS NULL AND student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 AND semester_id::text=(SELECT public.phase_d_request_scoring_scope()->>'semester')
 AND (SELECT public.phase_d_request_scoring_scope()->>'operation')='request_approve')
 WITH CHECK (activity_id IS NULL AND student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 AND semester_id::text=(SELECT public.phase_d_request_scoring_scope()->>'semester')
 AND (SELECT public.phase_d_request_scoring_scope()->>'operation')='request_approve');
CREATE POLICY shared_requests_request_event ON public."TrainingEvidenceEvent" FOR INSERT TO app_runtime WITH CHECK (
 EXISTS (SELECT FROM public."TrainingEvidenceState" st JOIN public."TrainingEvidenceReview" r ON r.review_id="TrainingEvidenceEvent".review_id
 CROSS JOIN LATERAL (SELECT public.phase_d_request_scoring_scope() AS c) signed
 WHERE st.record_id="TrainingEvidenceEvent".record_id AND st.activity_id IS NULL AND r.activity_id IS NULL AND r.faculty_id IS NOT NULL
 AND r.semester_id=st.semester_id AND r.actor_user_id="TrainingEvidenceEvent".actor_user_id
 AND c->>'operation'='request_approve' AND c->>'student'=st.student_user_id AND c->>'semester'=st.semester_id::text
 AND c->>'actor'=r.actor_user_id));
CREATE POLICY shared_requests_recognition_insert ON public."RecognitionEntitlement" FOR INSERT TO app_runtime WITH CHECK (
 student_id=(SELECT public.phase_d_request_scoring_scope()->>'student') AND (SELECT public.phase_d_request_scoring_scope()->>'operation')='request_approve');
CREATE OR REPLACE FUNCTION public.phase_d_require_request_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
DECLARE
  origin_role text := current_setting('role');
  v_signed_claim jsonb := public.phase_d_scoring_claims();
BEGIN
  IF origin_role='none' THEN origin_role := session_user; END IF;
  IF (origin_role='phase_c_requests' OR (origin_role='app_runtime' AND (v_signed_claim->>'operation'='request_approve' OR EXISTS (SELECT FROM public."TrainingEvidenceReview" rr WHERE rr.review_id=NEW.review_id AND rr.confirmation_key LIKE 'requests-uc33:%')))) AND NOT EXISTS (
    SELECT FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceReview" r ON r.review_id=NEW.review_id
    JOIN public."ManagedRequest" h ON h.owner_id=s.student_user_id AND h.semester_id=s.semester_id
    JOIN public."ManagedRequestDecision" d USING (request_id)
    JOIN public."ManagedRequestAssignment" a
      ON (a.request_id,a.assignment_id,a.manager_id)=(d.request_id,d.assignment_id,d.reviewer_id)
    WHERE s.record_id=NEW.record_id AND h.kind='non_activity_score_appeal' AND h.status='approved'
      AND d.outcome='approved' AND d.revision=h.current_revision AND d.reviewer_id=NEW.actor_user_id
      AND a.faculty_id=r.faculty_id AND a.end_reason='decision'
      AND d.effect_ref='training-evidence:'||NEW.record_id::text||':'||NEW.revision::text
      AND r.confirmation_key='requests-uc33:'||NEW.review_id::text AND r.receipt IS NOT NULL
      AND (origin_role='phase_c_requests' OR (v_signed_claim->>'operation'='request_approve'
        AND v_signed_claim->>'request'=h.request_id::text AND v_signed_claim->>'assignment'=a.assignment_id::text
        AND v_signed_claim->>'revision'=d.revision::text AND v_signed_claim->>'actor'=d.reviewer_id
        AND v_signed_claim->>'student'=h.owner_id AND v_signed_claim->>'semester'=h.semester_id::text))
  ) THEN RAISE EXCEPTION 'Restricted Request evidence requires its approved decision' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE FUNCTION public.phase_d_require_scoped_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  v_signed_claim jsonb;
BEGIN
  IF current_user NOT IN ('app_runtime','phase_c_requests') OR NOT row_security_active(TG_RELID) THEN RETURN NULL; END IF;
  v_signed_claim := public.phase_d_scoring_claims();
  IF current_user='app_runtime' AND v_signed_claim->>'operation' IS DISTINCT FROM 'request_approve' AND NOT EXISTS (SELECT FROM public."TrainingEvidenceReview" r WHERE r.review_id::text=split_part(NEW.evidence_ref,':',2) AND r.confirmation_key LIKE 'requests-uc33:%') THEN RETURN NULL; END IF;
  IF v_signed_claim->>'operation' IS DISTINCT FROM 'request_approve' OR NOT EXISTS (
    SELECT FROM public."TrainingEvidenceEvent" e
    JOIN public."ManagedRequestDecision" d
      ON d.effect_ref = 'training-evidence:' || e.record_id || ':' || e.revision
    WHERE e.evidence_id = NEW.evidence_id AND e.actor_user_id = NEW.verified_by_user_id
      AND d.outcome = 'approved' AND d.request_id = (v_signed_claim->>'request')::bigint
      AND d.assignment_id = (v_signed_claim->>'assignment')::bigint AND d.revision = (v_signed_claim->>'revision')::integer
      AND d.reviewer_id = v_signed_claim->>'actor'
  ) THEN
    RAISE EXCEPTION 'Scoped policy evidence requires the matching approved Request effect' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$$;


-- Scope verifier: keep the existing key, transaction, backend, role and expiry checks.
-- Only the native F7 batch scope can exceed the historical 2 KiB limit.
DO $strict_verifier$
DECLARE ddl text; updated text;
BEGIN
 SELECT pg_get_functiondef('public.phase_d_scoring_claims()'::regprocedure) INTO STRICT ddl;
 IF strpos(ddl,'length(message) NOT BETWEEN 2 AND 2048')=0 OR strpos(ddl,'claims := message::jsonb;')=0 THEN
  RAISE EXCEPTION 'Unexpected scoring verifier source';
 END IF;
 updated:=replace(ddl,'length(message) NOT BETWEEN 2 AND 2048','octet_length(message) NOT BETWEEN 2 AND 4194304');
 updated:=replace(updated,'claims := message::jsonb;',$extra$claims := message::jsonb;
  IF octet_length(message)>2048 AND claims->>'operation' IS DISTINCT FROM 'staff_scoring' THEN RETURN NULL; END IF;
  IF claims->>'operation' IN ('staff_scoring','staff_report') AND jsonb_typeof(claims->'students') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;$extra$);
 EXECUTE updated;
END $strict_verifier$;

-- One signed subject set. Definer projections check verified bytes; live Request RLS still uses its existing assignment check.
CREATE FUNCTION public.phase_d_read_subjects() RETURNS text[]
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS c)
 SELECT CASE
  WHEN c->>'operation' IN ('staff_scoring','staff_report') THEN ARRAY(SELECT jsonb_array_elements_text(c->'students'))
  WHEN c->>'operation' IN ('assessment','student_subject','owned_score','request_read','request_approve') THEN ARRAY[c->>'student']
  ELSE ARRAY[]::text[] END FROM signed
$$;
REVOKE ALL ON FUNCTION public.phase_d_read_subjects() FROM PUBLIC, anon, authenticated, service_role, ai_gateway;
GRANT EXECUTE ON FUNCTION public.phase_d_read_subjects() TO app_runtime,phase_c_requests,phase_c_score_reader,phase_d_scope_reader;
GRANT EXECUTE ON FUNCTION public.phase_d_scoring_claims() TO phase_c_score_reader;
DROP POLICY IF EXISTS app_runtime_read ON public."TrainingPolicyEvidence";
CREATE POLICY app_runtime_read ON public."TrainingPolicyEvidence" FOR SELECT TO app_runtime USING (
 CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation') IN ('staff_scoring','staff_report')
  THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
  ELSE student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student') END);
CREATE POLICY shared_requests_private_read_guard ON public."TrainingPolicyEvidence" AS RESTRICTIVE FOR SELECT TO app_runtime USING (
 CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation') IN ('staff_scoring','staff_report')
  THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
  ELSE student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student') END);
DROP POLICY IF EXISTS app_runtime_read ON public."TrainingAssessmentContext";
CREATE POLICY app_runtime_read ON public."TrainingAssessmentContext" FOR SELECT TO app_runtime USING (
 CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='staff_report'
  THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='assessment'
  THEN student_user_id=(SELECT public.phase_d_scoring_claims()->>'student')
   AND semester_id::text=(SELECT public.phase_d_scoring_claims()->>'semester')
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='owned_score'
  THEN student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 ELSE false END);
CREATE POLICY shared_requests_private_read_guard ON public."TrainingAssessmentContext" AS RESTRICTIVE FOR SELECT TO app_runtime USING (
 CASE WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='staff_report'
  THEN student_user_id IN (SELECT unnest(public.phase_d_read_subjects()))
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='assessment'
  THEN student_user_id=(SELECT public.phase_d_scoring_claims()->>'student')
   AND semester_id::text=(SELECT public.phase_d_scoring_claims()->>'semester')
 WHEN (SELECT public.phase_d_scoring_claims()->>'operation')='owned_score'
  THEN student_user_id=(SELECT public.phase_d_request_scoring_scope()->>'student')
 ELSE false END);
CREATE OR REPLACE FUNCTION public.phase_d_score_inventory_reference(student text) RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
 SELECT CASE WHEN session_user NOT IN ('app_runtime','phase_c_requests')
  OR student=ANY(public.phase_d_read_subjects()) THEN public.phase_d_score_inventory(student) END
$$;
-- Preserve the existing completeness and approved-effect projections, but reject unsigned/foreign subject calls.
DO $strict_projections$
DECLARE ddl text;
BEGIN
 SELECT pg_get_functiondef('public.phase_c_owned_score_proof(text)'::regprocedure) INTO STRICT ddl;
 IF strpos(ddl,'h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved''))')=0 THEN
  RAISE EXCEPTION 'Unexpected owned proof source'; END IF;
 ddl:=replace(ddl,'h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved''))',
  'h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved'')) WHERE session_user NOT IN (''app_runtime'',''phase_c_requests'') OR student=ANY(public.phase_d_read_subjects())');
 EXECUTE ddl;
 SELECT pg_get_functiondef('public.phase_d_approved_request_effects(text,integer)'::regprocedure) INTO STRICT ddl;
 IF strpos(ddl,'WHERE h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved'')')=0 THEN
  RAISE EXCEPTION 'Unexpected approved-effect projection source'; END IF;
 ddl:=replace(ddl,'WHERE h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved'')',
  'WHERE h.owner_id=student AND (h.status=''approved'' OR d.outcome=''approved'') AND (session_user NOT IN (''app_runtime'',''phase_c_requests'') OR (student=ANY(public.phase_d_read_subjects()) AND public.phase_d_scoring_claims()->>''operation'' IN (''owned_score'',''staff_report'')))');
 EXECUTE ddl;
END $strict_projections$;

-- Role retirement is an explicit coordinated cutover, not a cluster-wide side effect.
-- Ensure the hosted default ACL cannot reopen private reads or writes.
DO $boundary$
DECLARE r text; n text; f regprocedure;
BEGIN
 IF has_column_privilege('app_runtime','public."ManagedRequestEvidencePayload"','payload','SELECT')
 OR has_any_column_privilege('app_runtime','public."ManagedRequestDecision"','UPDATE')
 OR has_table_privilege('app_runtime','public."ManagedRequestDecision"','DELETE,TRUNCATE,TRIGGER')
 OR has_schema_privilege('app_runtime','phase_d_scope','USAGE')
 OR has_table_privilege('app_runtime','phase_d_scope.signing_key','SELECT') THEN
   RAISE EXCEPTION 'Unexpected shared runtime private ACL';
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','ai_gateway'] LOOP
  FOREACH n IN ARRAY ARRAY['TrainingPolicyEvidence','TrainingAssessmentContext','ManagedRequestEvidencePayload','RequestEvidenceStage'] LOOP
   IF has_any_column_privilege(r,format('public.%I',n),'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(r,format('public.%I',n),'DELETE,TRUNCATE,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected private relation privileges for % on %',r,n;
   END IF;
  END LOOP;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['public.phase_d_scoring_claims()','public.phase_d_read_subjects()',
  'public.phase_d_approved_request_effects(text,integer)','public.phase_d_score_inventory_reference(text)',
  'public.phase_c_owned_score_proof(text)','public.phase_c_request_payload(text,bigint,integer,bigint)']::regprocedure[] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','ai_gateway'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected private function EXECUTE for % on %',r,f; END IF;
  END LOOP;
 END LOOP;
END $boundary$;
REVOKE phase_c_score_reader, phase_c_payload_reader, phase_d_scope_reader FROM postgres GRANTED BY postgres;
INSERT INTO public.schema_migrations(name) VALUES ('046_shared_requests_runtime');
COMMIT;
