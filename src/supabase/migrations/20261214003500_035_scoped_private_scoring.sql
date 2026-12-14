BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE SCHEMA phase_d_scope;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA phase_d_scope;
CREATE TABLE phase_d_scope.signing_key (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  secret bytea NOT NULL CHECK (octet_length(secret) = 32)
);
REVOKE ALL ON SCHEMA phase_d_scope FROM PUBLIC;

DO $owner$
DECLARE
  crypto_schema name;
BEGIN
  IF to_regrole('phase_d_scope_reader') IS NULL THEN
    CREATE ROLE phase_d_scope_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'phase_d_scope_reader'
      AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member <> 'postgres'::regrole::oid
      AND 'phase_d_scope_reader'::regrole::oid IN (roleid, member)) THEN
    RAISE EXCEPTION 'Unexpected private scoring verifier role';
  END IF;
  SELECT n.nspname INTO STRICT crypto_schema FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto';
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO phase_d_scope_reader', crypto_schema);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %I.hmac(bytea,bytea,text) TO phase_d_scope_reader', crypto_schema);
END
$owner$;
GRANT USAGE ON SCHEMA public, phase_d_scope TO phase_d_scope_reader;
GRANT SELECT ON phase_d_scope.signing_key TO phase_d_scope_reader;

-- Custom GUCs only carry signed bytes. Verify the MAC before parsing claims.
-- The key is unavailable to either application login, including through this routine.
CREATE FUNCTION public.phase_d_scoring_claims() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  message text := current_setting('myhcmus.scoring_scope', true);
  signature text := current_setting('myhcmus.scoring_scope_mac', true);
  secret_key bytea;
  crypto_schema name;
  verified boolean;
  claims jsonb;
BEGIN
  IF session_user NOT IN ('app_runtime', 'phase_c_requests')
    OR message IS NULL OR length(message) NOT BETWEEN 2 AND 2048
    OR signature IS NULL OR signature !~ '^[a-f0-9]{64}$'
    OR pg_current_xact_id_if_assigned() IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT secret INTO secret_key FROM phase_d_scope.signing_key WHERE singleton;
  IF secret_key IS NULL THEN RETURN NULL; END IF;
  SELECT n.nspname INTO STRICT crypto_schema FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto';
  EXECUTE format(
    'SELECT %1$I.hmac(%1$I.hmac($1,$2,''sha256''),$2,''sha256'') = %1$I.hmac($3,$2,''sha256'')',
    crypto_schema) INTO verified USING convert_to(message,'UTF8'), secret_key, decode(signature,'hex');
  IF NOT verified THEN RETURN NULL; END IF;

  claims := message::jsonb;
  IF claims->>'purpose' IS DISTINCT FROM 'myhcmus-private-scoring-v1'
    OR claims->>'database' IS DISTINCT FROM current_database()
    OR claims->>'role' IS DISTINCT FROM session_user::text
    OR claims->>'pid' IS DISTINCT FROM pg_backend_pid()::text
    OR claims->>'transaction' IS DISTINCT FROM pg_current_xact_id_if_assigned()::text
    OR coalesce((claims->>'expires')::bigint,0) <= extract(epoch FROM statement_timestamp()) THEN
    RETURN NULL;
  END IF;
  RETURN claims;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_scoring_claims() FROM PUBLIC;
GRANT phase_d_scope_reader TO postgres WITH SET TRUE;
GRANT CREATE ON SCHEMA public TO phase_d_scope_reader;
REVOKE EXECUTE ON FUNCTION public.phase_d_scoring_claims() FROM anon, authenticated, ai_gateway;
ALTER FUNCTION public.phase_d_scoring_claims() OWNER TO phase_d_scope_reader;
GRANT EXECUTE ON FUNCTION public.phase_d_scoring_claims() TO app_runtime, phase_c_requests;

-- The application issues a reviewer claim after its existing live authority
-- checks. Recheck the pinned request and exact assignment at each statement.
CREATE FUNCTION public.phase_d_request_scoring_scope() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS claim)
  SELECT claim FROM signed
  WHERE current_user = 'phase_c_requests' AND (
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
REVOKE ALL ON FUNCTION public.phase_d_request_scoring_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.phase_d_request_scoring_scope() TO phase_c_requests;

-- Retain the independent owner inventory from 031. On the dev RLS path,
-- the dedicated Request service can compare only a signed, matching subject.
CREATE OR REPLACE FUNCTION public.phase_d_score_inventory_reference(student text) RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
  SELECT CASE WHEN session_user <> 'phase_c_requests'
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = '"TrainingPolicyEvidence"'::regclass)
    OR public.phase_d_scoring_claims()->>'student' = student
  THEN public.phase_d_score_inventory(student) END;
$$;

CREATE FUNCTION public.phase_d_assessment_write_scope(student text, semester integer, verifier text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS claim)
  SELECT EXISTS (SELECT FROM signed
    JOIN LATERAL public.certified_faculty_for(ARRAY[student],semester) fact ON fact.faculty_id = claim->>'faculty'
    JOIN LATERAL public.manager_faculty_for(claim->>'actor') assignment ON assignment.active AND assignment.faculty_id = fact.faculty_id
    WHERE current_user = 'app_runtime' AND claim->>'operation' = 'assessment'
      AND claim->>'student' = student AND claim->>'semester' = semester::text
      AND (verifier IS NULL OR claim->>'actor' = verifier)
      AND public.phase_d_live_manager(claim->>'actor','score.submit'))
$$;
REVOKE ALL ON FUNCTION public.phase_d_assessment_write_scope(text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.phase_d_assessment_write_scope(text,integer,text) TO app_runtime;

GRANT INSERT (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
  ON public."AuditLog" TO phase_d_scope_reader;
GRANT USAGE ON SEQUENCE public."AuditLog_audit_id_seq" TO phase_d_scope_reader;
CREATE FUNCTION public.phase_d_record_assessment_audit(student text, semester integer,
  explanation text, previous jsonb, recorded jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  claim jsonb := public.phase_d_scoring_claims();
BEGIN
  IF session_user <> 'app_runtime' OR claim->>'operation' IS DISTINCT FROM 'assessment'
    OR claim->>'student' IS DISTINCT FROM student OR claim->>'semester' IS DISTINCT FROM semester::text
    OR recorded->>'verifiedBy' IS DISTINCT FROM claim->>'actor'
    OR recorded->>'facultyId' IS DISTINCT FROM claim->>'faculty'
    OR nullif(btrim(explanation),'') IS NULL THEN
    RAISE EXCEPTION 'Assessment audit scope is unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public."AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
    VALUES (claim->>'actor','TrainingAssessmentContext',
      '[' || to_json(student)::text || ',' || to_json(semester::text)::text || ']',
      CASE WHEN previous IS NULL THEN 'training.context.publish' ELSE 'training.context.correct' END,
      explanation,previous,recorded);
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_record_assessment_audit(text,integer,text,jsonb,jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.phase_d_record_assessment_audit(text,integer,text,jsonb,jsonb)
  FROM anon, authenticated, ai_gateway;
ALTER FUNCTION public.phase_d_record_assessment_audit(text,integer,text,jsonb,jsonb) OWNER TO phase_d_scope_reader;
GRANT EXECUTE ON FUNCTION public.phase_d_record_assessment_audit(text,integer,text,jsonb,jsonb) TO app_runtime;

-- Prevent an orphan private payload from committing even if an approved
-- transaction inserts it and omits the guarded lifecycle event.
CREATE FUNCTION public.phase_d_require_scoped_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  claim jsonb;
BEGIN
  IF current_user <> 'phase_c_requests' OR NOT row_security_active(TG_RELID) THEN RETURN NULL; END IF;
  claim := public.phase_d_scoring_claims();
  IF claim->>'operation' IS DISTINCT FROM 'request_approve' OR NOT EXISTS (
    SELECT FROM public."TrainingEvidenceEvent" e
    JOIN public."ManagedRequestDecision" d
      ON d.effect_ref = 'training-evidence:' || e.record_id || ':' || e.revision
    WHERE e.evidence_id = NEW.evidence_id AND e.actor_user_id = NEW.verified_by_user_id
      AND d.outcome = 'approved' AND d.request_id = (claim->>'request')::bigint
      AND d.assignment_id = (claim->>'assignment')::bigint AND d.revision = (claim->>'revision')::integer
      AND d.reviewer_id = claim->>'actor'
  ) THEN
    RAISE EXCEPTION 'Scoped policy evidence requires the matching approved Request effect' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_require_scoped_evidence_lineage() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER phase_d_scoped_evidence_lineage AFTER INSERT ON public."TrainingPolicyEvidence"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.phase_d_require_scoped_evidence_lineage();

CREATE POLICY phase_d_scoped_request_evidence_read ON public."TrainingPolicyEvidence"
  FOR SELECT TO phase_c_requests USING (student_user_id = (SELECT public.phase_d_request_scoring_scope()->>'student'));
-- PostgreSQL requires an UPDATE policy for SELECT FOR SHARE. The existing
-- statement triggers still deny actual updates by this role.
CREATE POLICY phase_d_scoped_request_evidence_lock ON public."TrainingPolicyEvidence"
  FOR UPDATE TO phase_c_requests USING (student_user_id = (SELECT public.phase_d_request_scoring_scope()->>'student'))
  WITH CHECK (false);
CREATE POLICY phase_d_scoped_request_evidence_insert ON public."TrainingPolicyEvidence"
  FOR INSERT TO phase_c_requests WITH CHECK (activity_id IS NULL AND status = 'verified' AND EXISTS (
    SELECT FROM (SELECT public.phase_d_request_scoring_scope() AS claim) scope
    JOIN public."ManagedRequest" h ON h.request_id = (scope.claim->>'request')::bigint AND h.kind = 'non_activity_score_appeal'
    WHERE scope.claim->>'operation' = 'request_approve' AND scope.claim->>'student' = student_user_id
      AND scope.claim->>'semester' = "TrainingPolicyEvidence".semester_id::text AND scope.claim->>'actor' = verified_by_user_id
  ));

CREATE POLICY phase_d_scoped_assessment_insert ON public."TrainingAssessmentContext"
  FOR INSERT TO app_runtime WITH CHECK (public.phase_d_assessment_write_scope(student_user_id,semester_id,verified_by_user_id));
CREATE POLICY phase_d_scoped_assessment_update ON public."TrainingAssessmentContext"
  FOR UPDATE TO app_runtime USING (public.phase_d_assessment_write_scope(student_user_id,semester_id,NULL))
  WITH CHECK (public.phase_d_assessment_write_scope(student_user_id,semester_id,verified_by_user_id));
CREATE POLICY phase_d_owned_assessment_read ON public."TrainingAssessmentContext"
  FOR SELECT TO phase_c_requests USING (EXISTS (
    SELECT FROM (SELECT public.phase_d_request_scoring_scope() AS claim) scope
    WHERE claim->>'operation' = 'owned_score' AND claim->>'student' = student_user_id
  ));

-- Route the owned dev read through the existing restricted scoring inventory.
-- Grant the protected decision projection only through a subject-checked wrapper.
GRANT EXECUTE ON FUNCTION public.phase_d_approved_request_effects(text,integer) TO phase_d_scope_reader;
CREATE FUNCTION public.phase_d_owned_scoped_effects(student text, semester integer)
RETURNS TABLE(kind text,"semesterId" text,"activityId" text,reviewer text,"effectRef" text,basis jsonb,complete boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH signed AS MATERIALIZED (SELECT public.phase_d_scoring_claims() AS claim)
  SELECT result.* FROM signed
  CROSS JOIN LATERAL public.phase_d_approved_request_effects(student,semester) result
  WHERE session_user = 'phase_c_requests' AND claim->>'operation' = 'owned_score'
    AND claim->>'actor' = student AND claim->>'student' = student
$$;
REVOKE ALL ON FUNCTION public.phase_d_owned_scoped_effects(text,integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.phase_d_owned_scoped_effects(text,integer)
  FROM anon, authenticated, ai_gateway;
ALTER FUNCTION public.phase_d_owned_scoped_effects(text,integer) OWNER TO phase_d_scope_reader;
REVOKE phase_d_scope_reader FROM postgres GRANTED BY postgres;
REVOKE CREATE ON SCHEMA public FROM phase_d_scope_reader;
GRANT EXECUTE ON FUNCTION public.phase_d_owned_scoped_effects(text,integer) TO phase_c_requests;

CREATE FUNCTION public.phase_d_dev_authority_lock_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user = 'app_runtime' THEN
    RAISE EXCEPTION 'This authority grant is for row locks only' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_dev_authority_lock_only() FROM PUBLIC;

DO $dev_access$
DECLARE item record;
BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'public."TrainingAssessmentContext"'::regclass) THEN
    GRANT SELECT (student_user_id, semester_id, discipline, disability, suspended, expelled, verified_at)
      ON public."TrainingAssessmentContext" TO phase_c_requests;
    GRANT SELECT (user_id, is_active, must_change_password) ON public."User" TO app_runtime;
    GRANT SELECT (user_id, faculty_id) ON public."Student" TO app_runtime;
    GRANT SELECT ON public."Role", public."RoleAllowedPermission", public."Permission", public."UserRole",
      public."UserPermission", public."Semester", public."SemesterTrainingPolicy", public."Faculty" TO app_runtime;
    GRANT SELECT (organization_id,type,is_active) ON public."Organization" TO app_runtime;
    GRANT SELECT (membership_id,organization_id,user_id,starts_at,ends_at) ON public."OrganizationMember" TO app_runtime;
    FOR item IN SELECT * FROM (VALUES ('User','user_id'), ('UserRole','role_id'), ('Role','role_id'),
      ('UserPermission','permission_id'), ('Permission','permission_id'),
      ('RoleAllowedPermission','permission_code')) AS keys(relation,column_name)
    LOOP
      EXECUTE format('CREATE TRIGGER phase_d_dev_authority_lock_only BEFORE UPDATE OF %I ON public.%I
        FOR EACH STATEMENT EXECUTE FUNCTION public.phase_d_dev_authority_lock_only()', item.column_name, item.relation);
      EXECUTE format('GRANT UPDATE (%I) ON public.%I TO app_runtime', item.column_name, item.relation);
    END LOOP;
  END IF;
END
$dev_access$;

INSERT INTO public.schema_migrations(name) VALUES ('035_scoped_private_scoring');
COMMIT;
