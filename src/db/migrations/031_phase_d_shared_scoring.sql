BEGIN;

-- Compare the visible inventory with the migration owner's inventory in one statement.
-- The only input is the already authorized student, and the result reveals no row data.
CREATE OR REPLACE FUNCTION public.phase_d_score_inventory(student text) RETURNS bigint[]
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  WITH states AS MATERIALIZED (
    SELECT record_id FROM public."TrainingEvidenceState" WHERE student_user_id=student
  ), events AS MATERIALIZED (
    SELECT e.review_id FROM public."TrainingEvidenceEvent" e JOIN states USING (record_id)
  ), scores AS MATERIALIZED (
    SELECT score_id FROM public."TrainingScore" t
    LEFT JOIN public."Participation" p USING (participation_id)
    LEFT JOIN public."Registration" r USING (registration_id)
    LEFT JOIN public."Recognition" n USING (recognition_id)
    WHERE r.user_id=student OR n.student_user_id=student
  )
  SELECT ARRAY[
    (SELECT count(*) FROM states),
    (SELECT count(*) FROM events),
    (SELECT count(*) FROM public."TrainingEvidenceReview" r WHERE r.review_id IN (SELECT review_id FROM events)),
    (SELECT count(*) FROM public."TrainingPolicyEvidence" WHERE student_user_id=student),
    (SELECT count(*) FROM public."ActivityScoreAwardClaim" WHERE student_id=student),
    (SELECT count(*) FROM public."ActivityAwardCandidate" WHERE student_id=student),
    (SELECT count(*) FROM scores),
    (SELECT count(*) FROM public."TrainingScoreRuleLink" JOIN scores USING (score_id)),
    (SELECT count(*) FROM public."RecognitionEntitlement" m WHERE m.student_id=student OR m.score_id IN (SELECT score_id FROM scores)),
    (SELECT count(*) FROM public."ScoreChange" JOIN scores USING (score_id)),
    (SELECT count(*) FROM public."ScoreAdjustment" JOIN scores USING (score_id)),
    (SELECT count(*) FROM public."Appeal" WHERE submitted_by_user_id=student),
    (SELECT count(*) FROM public."Recognition" WHERE student_user_id=student),
    (SELECT count(*) FROM public."RecognitionRequestDetail" d JOIN public."Appeal" a USING (appeal_id)
      WHERE a.submitted_by_user_id=student),
    (SELECT count(*) FROM public."Participation" JOIN public."Registration" USING (registration_id) WHERE user_id=student),
    (SELECT count(*) FROM public."Registration" WHERE user_id=student)
  ];
$$;
REVOKE ALL ON FUNCTION public.phase_d_score_inventory(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.phase_d_score_inventory_reference(student text) RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
  SELECT public.phase_d_score_inventory(student);
$$;
REVOKE ALL ON FUNCTION public.phase_d_score_inventory_reference(text) FROM PUBLIC;

-- No direct grants on Requests, their evidence, or their payloads for app_runtime.
CREATE OR REPLACE FUNCTION public.phase_d_approved_request_effects(student text, semester integer)
RETURNS TABLE(kind text,"semesterId" text,"activityId" text,reviewer text,"effectRef" text,basis jsonb,complete boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
  SELECT h.kind::text,h.semester_id::text,h.activity_id,d.reviewer_id,d.effect_ref,
    d.basis - ARRAY['verificationBasis','evidenceIds','recordChange','occurrenceVerification',
      'entitlementBasis','ruleSelectionBasis','before','beforeProof'],
    coalesce(h.status='approved' AND d.outcome='approved' AND d.disposition='approved'
      AND d.revision=h.current_revision AND a.end_reason='decision' AND a.ended_at IS NOT NULL
      AND EXISTS (SELECT FROM public."AuditLog" log
        WHERE log.entity_type='ManagedRequest' AND log.entity_id=h.request_id::text AND log.action='request.approve'
          AND log.actor_user_id=d.reviewer_id AND log.after_values->>'effectRef'=d.effect_ref),false)
  FROM public."ManagedRequest" h LEFT JOIN public."ManagedRequestDecision" d USING (request_id)
  LEFT JOIN public."ManagedRequestAssignment" a
    ON (a.request_id,a.assignment_id,a.manager_id)=(d.request_id,d.assignment_id,d.reviewer_id)
  WHERE h.owner_id=student AND (h.status='approved' OR d.outcome='approved')
    AND (h.semester_id=semester OR h.kind='external_recognition')
  ORDER BY h.request_id;
$$;
REVOKE ALL ON FUNCTION public.phase_d_approved_request_effects(text,integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.phase_d_live_manager(actor text, permission text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT (SELECT count(*) FROM public."UserRole" WHERE user_id=actor)=1 AND EXISTS (
    SELECT FROM public."User" u JOIN public."UserRole" ur USING (user_id)
    JOIN public."Role" r USING (role_id) JOIN public."UserPermission" up USING (user_id)
    JOIN public."Permission" p USING (permission_id)
    JOIN public."RoleAllowedPermission" ceiling ON ceiling.role_id=r.role_id AND ceiling.permission_code=p.code
    WHERE u.user_id=actor AND u.is_active IS NOT FALSE AND NOT u.must_change_password
      AND r.code='manager' AND p.code=permission
  );
$$;
REVOKE ALL ON FUNCTION public.phase_d_live_manager(text,text) FROM PUBLIC;

-- A restricted score insert is valid only with the lineage created by its normal
-- writer in the same transaction. Historical scores are left in place.
CREATE OR REPLACE FUNCTION public.phase_d_require_score_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
DECLARE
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
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_require_score_lineage() FROM PUBLIC;
DROP TRIGGER IF EXISTS phase_d_score_lineage ON public."TrainingScore";
CREATE CONSTRAINT TRIGGER phase_d_score_lineage AFTER INSERT ON public."TrainingScore"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.phase_d_require_score_lineage();

CREATE OR REPLACE FUNCTION public.phase_d_require_activity_configuration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
DECLARE
  origin_role text := current_setting('role');
BEGIN
  IF origin_role='none' THEN origin_role := session_user; END IF;
  IF origin_role='app_runtime' AND NOT EXISTS (
    SELECT FROM public."ActivityTrainingPolicy" b JOIN public."AuditLog" a
      ON a.entity_type='ActivityTrainingPolicy' AND a.entity_id=b.activity_id
      AND a.actor_user_id=b.approved_by_user_id AND a.action='training.activity.publish'
      AND a.after_values->>'publication_ref'=b.publication_ref
    WHERE b.activity_id=NEW.activity_id AND b.policy_version_id=NEW.policy_version_id
      AND b.mode='required_numeric_base'
  ) THEN RAISE EXCEPTION 'Restricted Activity base requires an audited policy binding' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_require_activity_configuration() FROM PUBLIC;
DROP TRIGGER IF EXISTS phase_d_activity_configuration ON public."ActivityScore";
CREATE CONSTRAINT TRIGGER phase_d_activity_configuration AFTER INSERT ON public."ActivityScore"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.phase_d_require_activity_configuration();

CREATE OR REPLACE FUNCTION public.phase_d_require_request_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public SET row_security = off AS $$
DECLARE
  origin_role text := current_setting('role');
BEGIN
  IF origin_role='none' THEN origin_role := session_user; END IF;
  IF origin_role='phase_c_requests' AND NOT EXISTS (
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
  ) THEN RAISE EXCEPTION 'Restricted Request evidence requires its approved decision' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_require_request_evidence() FROM PUBLIC;
DROP TRIGGER IF EXISTS phase_d_request_evidence_lineage ON public."TrainingEvidenceEvent";
CREATE CONSTRAINT TRIGGER phase_d_request_evidence_lineage AFTER INSERT ON public."TrainingEvidenceEvent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.phase_d_require_request_evidence();

CREATE OR REPLACE FUNCTION public.phase_d_policy_evidence_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user IN ('app_runtime','phase_c_requests') AND (
    TG_OP<>'INSERT' OR NEW.status<>'verified' OR
    NEW.evidence_ref !~ '^function7-review:[0-9a-f-]{36}:rows:[0-9,]+$' OR
    NOT public.phase_d_live_manager(NEW.verified_by_user_id,'score.submit') OR
    NOT EXISTS (
      SELECT FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceReview" r
        ON r.review_id::text=split_part(NEW.evidence_ref,':',2)
      WHERE s.record_id::text=split_part(NEW.occurrence_key,':',2)
        AND NEW.occurrence_key ~ '^function7:[0-9a-f-]{36}:[1-9][0-9]*$'
        AND s.student_user_id=NEW.student_user_id AND s.semester_id=NEW.semester_id AND s.policy_key=NEW.policy_key
        AND s.activity_id IS NOT DISTINCT FROM NEW.activity_id AND r.activity_id IS NOT DISTINCT FROM NEW.activity_id
        AND r.actor_user_id=NEW.verified_by_user_id AND r.semester_id=s.semester_id
        AND r.policy_key=s.policy_key AND r.interpretation_revision=s.interpretation_revision
        AND r.receipt IS NULL AND r.expires_at>statement_timestamp()
    )
  ) THEN RAISE EXCEPTION 'Restricted policy evidence requires an authorized review' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_policy_evidence_guard() FROM PUBLIC;
CREATE OR REPLACE TRIGGER phase_c_manual_evidence_insert BEFORE INSERT ON public."TrainingPolicyEvidence"
  FOR EACH ROW EXECUTE FUNCTION public.phase_d_policy_evidence_guard();
CREATE OR REPLACE TRIGGER phase_c_manual_evidence_lock_only BEFORE UPDATE ON public."TrainingPolicyEvidence"
  FOR EACH STATEMENT EXECUTE FUNCTION public.phase_d_policy_evidence_guard();

CREATE OR REPLACE FUNCTION public.phase_d_apply_local_runtime() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  item record;
  runtime text;
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('app_runtime','phase_c_requests') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'Phase D scoring requires restricted service roles';
  END IF;

  GRANT SELECT ON public."TrainingEvidenceReview",public."TrainingPolicyEvidence",public."TrainingScoreRuleLink",public."ActivitySchedule",
    public."Recognition",public."RecognitionEntitlement" TO phase_c_requests;
  GRANT INSERT ON public."TrainingEvidenceReview",public."TrainingEvidenceState",public."TrainingEvidenceEvent",
    public."TrainingPolicyEvidence",public."TrainingScore",public."TrainingScoreRuleLink",public."ActivityScoreAwardClaim",
    public."Appeal",public."Recognition",public."RecognitionRequestDetail",public."RecognitionEntitlement" TO phase_c_requests;
  GRANT UPDATE (current_revision) ON public."TrainingEvidenceState" TO phase_c_requests;
  GRANT UPDATE (confirmation_key,request_fingerprint,receipt) ON public."TrainingEvidenceReview" TO phase_c_requests;
  GRANT USAGE ON SEQUENCE public."Appeal_appeal_id_seq",public."Recognition_recognition_id_seq",
    public."TrainingScore_score_id_seq",public."TrainingPolicyEvidence_evidence_id_seq" TO phase_c_requests;

  FOR item IN SELECT * FROM (VALUES ('Semester','semester_id'),('ScoringPolicyVersion','policy_version_id'),
    ('ActivityScore','policy_version_id'),('Participation','participation_id'),('TrainingPolicyEvidence','evidence_id'),
    ('ManagedRequestEvidencePayload','evidence_id'),
    ('TrainingScore','score_id'),('ScoreChange','change_id'),('ScoreAdjustment','adjustment_id'),('Appeal','appeal_id'))
    AS locks(name,column_name)
  LOOP
    EXECUTE format('GRANT UPDATE (%I) ON public.%I TO phase_c_requests',item.column_name,item.name);
    EXECUTE format('CREATE OR REPLACE TRIGGER phase_d_request_lock_only BEFORE UPDATE ON public.%I
      FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_publisher_lock_only()',item.name);
  END LOOP;

  IF EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN
    GRANT INSERT ON public."TrainingScore",public."TrainingScoreRuleLink",public."ActivityScoreAwardClaim",
      public."ActivityScore",public."ActivityTrainingPolicy" TO app_runtime;
    GRANT USAGE ON SEQUENCE public."TrainingScore_score_id_seq" TO app_runtime;
    GRANT SELECT ON public."RecognitionEntitlement" TO app_runtime;
    GRANT UPDATE (policy_version_id) ON public."ActivityScore",public."ScoringPolicyVersion" TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.phase_d_approved_request_effects(text,integer) TO app_runtime;
    FOR item IN SELECT * FROM (VALUES ('ActivityScore'),('ScoringPolicyVersion')) AS locks(name) LOOP
      EXECUTE format('CREATE OR REPLACE TRIGGER phase_d_runtime_lock_only BEFORE UPDATE ON public.%I
        FOR EACH STATEMENT EXECUTE FUNCTION public.phase_c_deny_semester_update()',item.name);
    END LOOP;
    DROP POLICY IF EXISTS phase_d_activity_binding ON public."ActivityTrainingPolicy";
    CREATE POLICY phase_d_activity_binding ON public."ActivityTrainingPolicy" FOR INSERT TO app_runtime
      WITH CHECK (public.phase_d_live_manager(approved_by_user_id,'activity.manage') AND EXISTS (
        SELECT FROM public."ActivityManage" a WHERE a.activity_id="ActivityTrainingPolicy".activity_id
          AND a.user_id=approved_by_user_id));
    DROP POLICY IF EXISTS phase_d_activity_review_write ON public."TrainingEvidenceReview";
    CREATE POLICY phase_d_activity_review_write ON public."TrainingEvidenceReview" TO app_runtime
      USING (activity_id IS NOT NULL) WITH CHECK (activity_id IS NOT NULL AND
        public.phase_d_live_manager(actor_user_id,'score.submit') AND EXISTS (
          SELECT FROM public."ActivityManage" a WHERE a.activity_id="TrainingEvidenceReview".activity_id
            AND a.user_id=actor_user_id));
    DROP POLICY IF EXISTS phase_d_activity_state_write ON public."TrainingEvidenceState";
    CREATE POLICY phase_d_activity_state_write ON public."TrainingEvidenceState" TO app_runtime
      USING (activity_id IS NOT NULL) WITH CHECK (activity_id IS NOT NULL AND occurrence_ref IS NULL);
    DROP POLICY IF EXISTS phase_d_activity_event_write ON public."TrainingEvidenceEvent";
    CREATE POLICY phase_d_activity_event_write ON public."TrainingEvidenceEvent" FOR INSERT TO app_runtime WITH CHECK (
      EXISTS (SELECT FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceReview" r
        ON r.review_id="TrainingEvidenceEvent".review_id AND r.activity_id=s.activity_id
        WHERE s.record_id="TrainingEvidenceEvent".record_id AND r.actor_user_id="TrainingEvidenceEvent".actor_user_id
          AND public.phase_d_live_manager(r.actor_user_id,'score.submit') AND EXISTS (
            SELECT FROM public."ActivityManage" a WHERE (a.activity_id,a.user_id)=(r.activity_id,r.actor_user_id))));
  END IF;

  FOR runtime IN SELECT rolname FROM pg_roles WHERE rolname IN ('app_runtime','phase_c_requests') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.phase_d_score_inventory(text),
      public.phase_d_score_inventory_reference(text),public.phase_d_live_manager(text,text) TO %I',runtime);
  END LOOP;
  FOR item IN SELECT * FROM (VALUES ('TrainingEvidenceReview'),('TrainingEvidenceState'),('TrainingEvidenceEvent'),
    ('TrainingScoreRuleLink'),('RecognitionEntitlement'))
    AS relations(name)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS phase_d_requests_read ON public.%I',item.name);
    EXECUTE format('CREATE POLICY phase_d_requests_read ON public.%I FOR SELECT TO phase_c_requests USING (true)',item.name);
  END LOOP;
  DROP POLICY IF EXISTS phase_c_workflow ON public."TrainingEvidenceState";
  DROP POLICY IF EXISTS phase_c_workflow ON public."TrainingEvidenceEvent";
  DROP POLICY IF EXISTS phase_d_requests_state_insert ON public."TrainingEvidenceState";
  CREATE POLICY phase_d_requests_state_insert ON public."TrainingEvidenceState" FOR INSERT TO phase_c_requests
    WITH CHECK (activity_id IS NULL AND occurrence_ref IS NULL);
  DROP POLICY IF EXISTS phase_d_requests_state_update ON public."TrainingEvidenceState";
  CREATE POLICY phase_d_requests_state_update ON public."TrainingEvidenceState" FOR UPDATE TO phase_c_requests
    USING (activity_id IS NULL) WITH CHECK (activity_id IS NULL);
  DROP POLICY IF EXISTS phase_d_requests_event ON public."TrainingEvidenceEvent";
  CREATE POLICY phase_d_requests_event ON public."TrainingEvidenceEvent" FOR INSERT TO phase_c_requests WITH CHECK (
    EXISTS (SELECT FROM public."TrainingEvidenceState" s JOIN public."TrainingEvidenceReview" r
      ON r.review_id="TrainingEvidenceEvent".review_id AND r.semester_id=s.semester_id
      WHERE s.record_id="TrainingEvidenceEvent".record_id AND s.activity_id IS NULL AND r.activity_id IS NULL
        AND r.faculty_id IS NOT NULL AND r.actor_user_id="TrainingEvidenceEvent".actor_user_id
        AND public.phase_d_live_manager(r.actor_user_id,'appeal.review') AND public.phase_d_live_manager(r.actor_user_id,'score.submit')));
  DROP POLICY IF EXISTS phase_d_requests_review_write ON public."TrainingEvidenceReview";
  CREATE POLICY phase_d_requests_review_write ON public."TrainingEvidenceReview" TO phase_c_requests
    USING (faculty_id IS NOT NULL) WITH CHECK (activity_id IS NULL AND faculty_id IS NOT NULL
      AND public.phase_d_live_manager(actor_user_id,'appeal.review') AND public.phase_d_live_manager(actor_user_id,'score.submit'));
  DROP POLICY IF EXISTS phase_d_requests_rule_link ON public."TrainingScoreRuleLink";
  CREATE POLICY phase_d_requests_rule_link ON public."TrainingScoreRuleLink" FOR INSERT TO phase_c_requests WITH CHECK (true);
  DROP POLICY IF EXISTS phase_d_requests_recognition ON public."RecognitionEntitlement";
  CREATE POLICY phase_d_requests_recognition ON public."RecognitionEntitlement" FOR INSERT TO phase_c_requests WITH CHECK (true);
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN
    DROP POLICY IF EXISTS phase_d_runtime_recognition ON public."RecognitionEntitlement";
    CREATE POLICY phase_d_runtime_recognition ON public."RecognitionEntitlement" FOR SELECT TO app_runtime USING (true);
    DROP POLICY IF EXISTS phase_d_runtime_rule_link ON public."TrainingScoreRuleLink";
    CREATE POLICY phase_d_runtime_rule_link ON public."TrainingScoreRuleLink" FOR INSERT TO app_runtime WITH CHECK (true);
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_apply_local_runtime() FROM PUBLIC;
SELECT public.phase_d_apply_local_runtime();

INSERT INTO public.schema_migrations(name) VALUES ('031_phase_d_shared_scoring') ON CONFLICT DO NOTHING;
COMMIT;
