-- A2: immutable declarative policy storage and protected semester-bound reads.
-- Hosted companion. Install after the hosted 046 Shared Requests migration.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

DO $publisher_role$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Expected the hosted migration owner';
  END IF;
  IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name = '046_shared_requests_runtime') THEN
    RAISE EXCEPTION 'Trusted training policy publication requires 046';
  END IF;
  IF to_regrole('training_policy_publisher') IS NULL THEN
    CREATE ROLE training_policy_publisher NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'training_policy_publisher'
      AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE 'training_policy_publisher'::regrole::oid IN (roleid, member)) THEN
    RAISE EXCEPTION 'Unexpected training policy publisher role';
  END IF;
END
$publisher_role$;
GRANT training_policy_publisher TO postgres WITH INHERIT TRUE, SET TRUE;
GRANT CREATE ON SCHEMA public TO training_policy_publisher;

ALTER TABLE public."TrainingPolicy"
  ADD COLUMN publication_receipt jsonb,
  ADD CONSTRAINT training_policy_publication_receipt_shape CHECK (publication_receipt IS NULL OR ((
    jsonb_typeof(publication_receipt) = 'object'
    AND publication_receipt->>'policyKey' = policy_key
    AND definition->>'schemaVersion' = 'training-policy-schema-1'
    AND definition->>'evaluator' = 'training-policy-declarative-1'
    AND publication_receipt->>'canonicalization' = 'training-policy-c14n-1'
    AND publication_receipt->>'schemaVersion' = 'training-policy-schema-1'
    AND publication_receipt->>'evaluator' = 'training-policy-declarative-1'
    AND publication_receipt->>'packageDigest' ~ '^[a-f0-9]{64}$'
    AND length(btrim(publication_receipt->>'publicationRef')) BETWEEN 1 AND 500
    AND length(btrim(publication_receipt->>'approvalRef')) BETWEEN 1 AND 500
    AND length(btrim(publication_receipt->>'approvalAuthorityRef')) BETWEEN 1 AND 500
    AND length(btrim(publication_receipt->>'approvedByUserId')) BETWEEN 1 AND 500
    AND length(btrim(publication_receipt->>'publishedByUserId')) BETWEEN 1 AND 500
    AND length(btrim(publication_receipt->>'populationRef')) BETWEEN 1 AND 100
    AND publication_receipt->>'effectiveFromSemesterId' ~ '^[1-9][0-9]{0,9}$'
    AND publication_receipt->>'approvedAt' IS NOT NULL
    AND publication_receipt->>'publishedAt' IS NOT NULL
  ) IS TRUE));
CREATE UNIQUE INDEX training_policy_admitted_publication_ref
  ON public."TrainingPolicy" ((publication_receipt->>'publicationRef')) WHERE publication_receipt IS NOT NULL;
REVOKE SELECT ON public."TrainingPolicy" FROM PUBLIC, phase_c_publisher, phase_c_requests;
GRANT SELECT (policy_key,definition,created_at) ON public."TrainingPolicy" TO phase_c_publisher, phase_c_requests;

-- Hosted receipt boundary BEGIN
REVOKE SELECT ON public."TrainingPolicy" FROM anon, authenticated, service_role, ai_gateway;
-- Hosted receipt boundary END
ALTER TABLE public."TrainingPolicySection"
  ADD COLUMN storage_profile smallint NOT NULL DEFAULT 0,
  DROP CONSTRAINT "TrainingPolicySection_section_key_check",
  DROP CONSTRAINT "TrainingPolicySection_category_check",
  DROP CONSTRAINT "TrainingPolicySection_check",
  ADD CONSTRAINT training_policy_section_storage CHECK (CASE storage_profile
    WHEN 0 THEN CASE WHEN section_key ~ '^[1-6][.][0-9]+([.][0-9]+)?$'
      THEN category BETWEEN 1 AND 6 AND split_part(section_key,'.',1)::smallint = category ELSE false END
    WHEN 1 THEN category > 0 AND length(section_key) <= 100 AND section_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    ELSE false END);

-- This NOLOGIN role owns the read projection. Its identity is reserved by the write
-- guards, but 047 assigns no write privilege, membership or callable write routine.
GRANT USAGE ON SCHEMA public TO training_policy_publisher;
GRANT SELECT (policy_key,publication_receipt) ON public."TrainingPolicy" TO training_policy_publisher;
GRANT SELECT ON public."SemesterTrainingPolicy" TO training_policy_publisher;
GRANT SELECT (semester_id,starts_at,ends_at) ON public."Semester" TO training_policy_publisher;
GRANT SELECT (actor_user_id,entity_type,entity_id,action,after_values,occurred_at)
  ON public."AuditLog" TO training_policy_publisher;

CREATE POLICY training_policy_publication_read ON public."TrainingPolicy"
  FOR SELECT TO training_policy_publisher USING (true);
CREATE POLICY training_policy_publication_read ON public."SemesterTrainingPolicy"
  FOR SELECT TO training_policy_publisher USING (true);
CREATE POLICY training_policy_publication_read ON public."Semester"
  FOR SELECT TO training_policy_publisher USING (true);
CREATE POLICY training_policy_seal_read ON public."AuditLog" FOR SELECT TO training_policy_publisher
  USING (action IN ('training_policy.catalogue_publish_v1','training_policy.semester_bind_v1'));

CREATE FUNCTION public.guard_training_policy_catalogue_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  declarative boolean;
  parent_definition jsonb;
BEGIN
  IF TG_TABLE_NAME = 'TrainingPolicy' THEN
    IF NEW.publication_receipt IS NOT NULL OR
      NEW.definition->>'schemaVersion' = 'training-policy-schema-1' OR
      NEW.definition->>'evaluator' = 'training-policy-declarative-1' THEN
      IF current_user <> 'training_policy_publisher' OR NEW.publication_receipt IS NULL THEN
        RAISE EXCEPTION 'Declarative catalogue admission requires protected publication' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- The parent constraint ties a receipt to these markers. Legacy writers only
  -- need their pre-047 access to the policy definition.
  SELECT definition, definition->>'schemaVersion' IS NOT DISTINCT FROM 'training-policy-schema-1'
    INTO parent_definition, declarative FROM public."TrainingPolicy" WHERE policy_key = NEW.policy_key;
  IF NOT FOUND OR (declarative AND current_user <> 'training_policy_publisher') THEN
    RAISE EXCEPTION 'Declarative policy writes require a protected writer' USING ERRCODE = '42501';
  END IF;
  IF declarative THEN
    IF (TG_TABLE_NAME = 'SemesterTrainingPolicy') IS DISTINCT FROM EXISTS (
      SELECT FROM public."AuditLog" WHERE entity_type = 'TrainingPolicy' AND entity_id = NEW.policy_key
        AND action = 'training_policy.catalogue_publish_v1'
    ) THEN
      RAISE EXCEPTION 'Catalogue children must precede the seal and bindings must follow it' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'TrainingPolicySection' THEN
    IF (NEW.storage_profile = 1) IS DISTINCT FROM declarative THEN
      RAISE EXCEPTION 'Section storage profile does not match its policy' USING ERRCODE = '23514';
    END IF;
    IF NEW.storage_profile = 1 AND NOT EXISTS (SELECT FROM jsonb_array_elements(parent_definition->'categories') c
        WHERE c->'category' = to_jsonb(NEW.category)) THEN
      RAISE EXCEPTION 'Section category is outside its admitted policy' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.guard_training_policy_seal_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Policy catalogues, bindings and seals are immutable' USING ERRCODE = '42501';
  END IF;
  IF NEW.action IN ('training_policy.catalogue_publish_v1','training_policy.semester_bind_v1')
    AND current_user <> 'training_policy_publisher' THEN
    RAISE EXCEPTION 'Policy seals require a protected writer' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

DO $publication_triggers$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule','SemesterTrainingPolicy'] LOOP
    EXECUTE format('CREATE TRIGGER a_training_policy_admission BEFORE INSERT ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.guard_training_policy_catalogue_v1()', item);
    EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER a_training_policy_admission', item);
  END LOOP;
  FOREACH item IN ARRAY ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule','SemesterTrainingPolicy','AuditLog'] LOOP
    EXECUTE format('CREATE TRIGGER training_policy_no_truncate BEFORE TRUNCATE ON public.%I
      FOR EACH STATEMENT EXECUTE FUNCTION public.guard_training_policy_seal_v1()', item);
    EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER training_policy_no_truncate', item);
  END LOOP;
END
$publication_triggers$;
CREATE TRIGGER a_training_policy_audit_seal BEFORE INSERT ON public."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION public.guard_training_policy_seal_v1();
ALTER TABLE public."AuditLog" ENABLE ALWAYS TRIGGER a_training_policy_audit_seal;
ALTER TABLE public."TrainingPolicy" ENABLE ALWAYS TRIGGER training_policy_immutable;
ALTER TABLE public."TrainingPolicySection" ENABLE ALWAYS TRIGGER training_section_immutable;
ALTER TABLE public."TrainingPolicyRule" ENABLE ALWAYS TRIGGER training_rule_immutable;
ALTER TABLE public."SemesterTrainingPolicy" ENABLE ALWAYS TRIGGER function7_check_semester_training_policy;
ALTER TABLE public."AuditLog" ENABLE ALWAYS TRIGGER audit_log_no_change;

-- Audit rows are evidence of these operations. Reject previously inserted lookalikes
-- before reserving the action names, especially for origins with broad audit INSERT.
DO $audit_precondition$
BEGIN
  IF EXISTS (SELECT FROM public."AuditLog"
      WHERE action IN ('training_policy.catalogue_publish_v1','training_policy.semester_bind_v1')) THEN
    RAISE EXCEPTION 'Existing data uses a reserved policy seal action';
  END IF;
END
$audit_precondition$;
CREATE UNIQUE INDEX training_policy_audit_seal_entity ON public."AuditLog" (action,entity_id)
  WHERE action IN ('training_policy.catalogue_publish_v1','training_policy.semester_bind_v1');

CREATE FUNCTION public.read_training_policy_binding_seal_v1(term_id integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog SET timezone = 'UTC' AS $$
  SELECT a.after_values->'binding'
  FROM public."SemesterTrainingPolicy" b
  JOIN public."TrainingPolicy" p USING (policy_key)
  JOIN public."Semester" s USING (semester_id)
  JOIN public."Semester" f ON f.semester_id = (p.publication_receipt->>'effectiveFromSemesterId')::integer
  JOIN public."AuditLog" a ON a.entity_type = 'SemesterTrainingPolicy' AND a.entity_id = b.semester_id::text
    AND a.action = 'training_policy.semester_bind_v1'
  WHERE b.semester_id = term_id AND p.publication_receipt IS NOT NULL AND a.occurred_at = b.published_at
    AND isfinite(s.starts_at) AND isfinite(s.ends_at) AND isfinite(f.starts_at) AND isfinite(f.ends_at)
    AND f.starts_at <= s.starts_at AND f.starts_at <= f.ends_at AND s.starts_at <= s.ends_at
    AND b.interpretation_revision = p.publication_receipt->>'evaluator'
    AND b.approval_ref = p.publication_receipt->>'approvalRef'
    AND b.approved_by_user_id = p.publication_receipt->>'approvedByUserId'
    AND b.approved_at = (p.publication_receipt->>'approvedAt')::timestamptz
    AND b.approved_at <= (p.publication_receipt->>'publishedAt')::timestamptz
    AND b.published_at >= (p.publication_receipt->>'publishedAt')::timestamptz
    AND (p.publication_receipt->>'designatedSemesterId' IS NULL OR
      p.publication_receipt->>'designatedSemesterId' = b.semester_id::text)
    AND (CASE WHEN b.initialized_current THEN (b.published_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      BETWEEN s.starts_at AND s.ends_at
      ELSE b.published_at < (s.starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') END)
    AND a.after_values->'binding' @> jsonb_build_object(
      'semesterId',b.semester_id::text,'policyKey',b.policy_key,'interpretationRevision',b.interpretation_revision,
      'packageDigest',p.publication_receipt->>'packageDigest','populationRef',p.publication_receipt->>'populationRef',
      'publicationRef',p.publication_receipt->>'publicationRef','bindingRef',b.publication_ref,'boundAt',b.published_at,
      'approvedByUserId',b.approved_by_user_id,'approvalRef',b.approval_ref,'assignedByUserId',a.actor_user_id,
      'mode',CASE WHEN b.initialized_current THEN 'current' ELSE 'prospective' END)
    AND EXISTS (SELECT FROM public."AuditLog" publication WHERE publication.entity_type = 'TrainingPolicy'
      AND publication.entity_id = p.policy_key AND publication.action = 'training_policy.catalogue_publish_v1'
      AND publication.actor_user_id = p.publication_receipt->>'publishedByUserId'
      AND publication.after_values = p.publication_receipt
      AND publication.occurred_at = (p.publication_receipt->>'publishedAt')::timestamptz)
$$;

REVOKE ALL ON FUNCTION public.guard_training_policy_catalogue_v1(), public.guard_training_policy_seal_v1(),
  public.read_training_policy_binding_seal_v1(integer) FROM PUBLIC, anon, authenticated, service_role, ai_gateway;
ALTER FUNCTION public.read_training_policy_binding_seal_v1(integer) OWNER TO training_policy_publisher;
GRANT EXECUTE ON FUNCTION public.read_training_policy_binding_seal_v1(integer) TO app_runtime;

DO $hosted_boundary$
DECLARE
  outsider text;
BEGIN
  FOREACH outsider IN ARRAY ARRAY['anon','authenticated','service_role','ai_gateway'] LOOP
    IF has_column_privilege(outsider,'public."TrainingPolicy"','publication_receipt','SELECT') THEN
      RAISE EXCEPTION 'Unexpected hosted receipt access for %',outsider;
    END IF;
    IF has_function_privilege(outsider,'public.read_training_policy_binding_seal_v1(integer)','EXECUTE') THEN
      RAISE EXCEPTION 'Unexpected hosted policy seal read for %',outsider;
    END IF;
  END LOOP;
END
$hosted_boundary$;
REVOKE CREATE ON SCHEMA public FROM training_policy_publisher;
REVOKE training_policy_publisher FROM postgres GRANTED BY postgres;

INSERT INTO public.schema_migrations(name) VALUES ('047_trusted_training_policy_publication');
COMMIT;
