-- One session holds this release lock across the files' individual commits.
-- The historical files create unqualified objects in public. By omitting
-- pg_catalog explicitly, PostgreSQL still searches it first for lookups.
SET search_path = public;
SET lock_timeout = '10s';
DO $target$
BEGIN
  IF (inet_server_addr() IS NOT NULL AND NOT (inet_server_addr() <<= '127.0.0.0/8'::inet
      OR inet_server_addr() = '::1'::inet))
    OR to_regnamespace('supabase_migrations') IS NOT NULL
    OR EXISTS (SELECT FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    RAISE EXCEPTION 'The numbered release plan requires a local non-hosted database';
  END IF;
  IF NOT pg_try_advisory_lock(417300, 1) THEN
    RAISE EXCEPTION 'Another numbered release session holds the migration lock';
  END IF;
  IF to_regclass('public."Activity"') IS NULL OR to_regclass('public."Student"') IS NULL
    OR to_regclass('public."RegistrationSession"') IS NULL THEN
    RAISE EXCEPTION 'Unsupported numbered database baseline: missing base schema';
  END IF;
END
$target$;

CREATE TEMP TABLE release_plan (
  step integer GENERATED ALWAYS AS IDENTITY,
  name text PRIMARY KEY,
  phase text NOT NULL CHECK (phase IN ('base','core','ai','superseded','profile','extension')),
  origins text NOT NULL CHECK (origins IN ('both','f7','dev','new')),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$')
);
\copy release_plan(name,phase,origins,digest) FROM 'plan.tsv' WITH (FORMAT text, DELIMITER '|')
CREATE TEMP TABLE release_ledger (name text PRIMARY KEY, applied_at timestamptz);
CREATE TEMP TABLE release_context (stage text NOT NULL, origin text, ai_enabled boolean,
  early_floor boolean DEFAULT false);
INSERT INTO release_context(stage) VALUES (:'plan_stage');

SELECT to_regclass('public.schema_migrations') IS NOT NULL AS existing_ledger,
  to_regclass('public.numbered_migration_plans') IS NOT NULL AS existing_release,
  :'plan_mode' = 'apply' AND :'plan_stage' = 'all' AS save_release \gset
\if :existing_ledger
INSERT INTO release_ledger SELECT name, applied_at FROM public.schema_migrations;
\endif
-- Compare the parsed check with a reference built by this server, including
-- validation and the constrained column. Recheck after execution before v31.
CREATE TEMP TABLE expected_floor (floor text CHECK (
  floor IS NULL OR (btrim(floor) = floor AND floor <> '' AND char_length(floor) <= 20)));
CREATE FUNCTION pg_temp.check_room_floor() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_attribute a JOIN pg_constraint c ON c.conrelid = a.attrelid
    WHERE a.attrelid = 'public."Room"'::regclass AND a.attname = 'floor'
      AND NOT a.attisdropped AND NOT a.attnotnull AND a.atttypid = 'text'::regtype
      AND c.conname = 'room_floor_text' AND c.contype = 'c' AND c.convalidated
      AND c.conkey = ARRAY[a.attnum] AND pg_get_expr(c.conbin,c.conrelid) =
        (SELECT pg_get_expr(conbin,conrelid) FROM pg_constraint WHERE conrelid = 'pg_temp.expected_floor'::regclass)
  ) THEN
    RAISE EXCEPTION 'Room floor postcondition failed';
  END IF;
END $$;

\if :existing_release
DO $receipt$
BEGIN
  IF NOT EXISTS (SELECT FROM public.numbered_migration_plans WHERE version = 'd3.1-v1')
    OR EXISTS (SELECT FROM public.numbered_migration_plans
      WHERE version <> 'd3.1-v1' AND version !~ '^d3[.]2-v([2-9]|1[0-9]|2[0-9]|3[012])$'
        AND version !~ '^d3[.]2-shared-v([6-9]|10)$') THEN
    RAISE EXCEPTION 'Unsupported numbered migration plan history';
  END IF;
END
$receipt$;

-- Both forks used v14 and v15. Admit a receipt only when the canonical SQL
-- for that version is already recorded and predates its completion.
DO $release_lineage$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      (14,'043_required_topic_ab_sessions'), (14,'044_set_policy_topic_ab_mandatory'),
      (15,'047_reference_programs_calendars'), (15,'048_reference_locations'),
      (15,'049_reference_organizations'), (15,'050_reference_seed'), (15,'051_reference_backfill'),
      (16,'052_ai_flag_history'), (16,'053_ai_admin_monitoring'),
      (17,'054_ai_student_lookups'),
      (18,'055_ai_student_limits'),
      (19,'056_activity_discovery_fold'),
      (20,'047_trusted_training_policy_publication'), (21,'048_rule_bound_training_evidence'),
      (22,'049_f7_declarative_scoring_effects'), (23,'050_c4_request_scoring_effects'),
      (24,'052_training_score_lifecycle'), (25,'053_complete_training_score_lifecycle'),
      (26,'054_verification_notice_runtime'), (27,'055_evidence_cleanup_writer_barrier'),
      (28,'057_student_semester_references'), (29,'058_official_base_lineage'), (30,'059_activity_lifecycle_evidence'),
      (31,'057_room_floor'), (32,'060_school_wide_official_base')
    ) AS release(version,name)
    JOIN public.numbered_migration_plans receipt ON receipt.version = 'd3.2-v' || release.version
    LEFT JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v' || (release.version - 1)
    LEFT JOIN release_ledger applied USING (name)
    WHERE applied.applied_at IS NULL OR receipt.completed_at IS NULL OR prior.completed_at IS NULL
      OR applied.applied_at > receipt.completed_at OR prior.completed_at > receipt.completed_at
      OR (receipt.origin,receipt.ai_enabled,receipt.dispositions)
        IS DISTINCT FROM (prior.origin,prior.ai_enabled,prior.dispositions)
  ) THEN
    RAISE EXCEPTION 'Incompatible numbered release receipt or forked v14-v32 history';
  END IF;
END
$release_lineage$;
-- Extension SQL commits individually before the receipt loop. A stopped
-- PR220 run needs its original joint receipt to prove the exceptional order.
DO $floor_order$
DECLARE
  floor_time timestamptz;
  student_time timestamptz;
  base_time timestamptz;
  lifecycle_time timestamptz;
BEGIN
  SELECT applied_at INTO floor_time FROM release_ledger WHERE name='057_room_floor';
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM pg_temp.check_room_floor();
  IF EXISTS (
    SELECT FROM public.numbered_migration_plans current_plan
    LEFT JOIN public.numbered_migration_plans prior ON prior.version =
      CASE current_plan.version WHEN 'd3.2-v2' THEN 'd3.1-v1'
        ELSE 'd3.2-v' || (substring(current_plan.version FROM '[0-9]+$')::int - 1) END
    WHERE current_plan.version ~ '^d3[.]2-v([2-9]|1[0-9]|2[0-9]|3[012])$' AND (prior.completed_at IS NULL
      OR current_plan.completed_at IS NULL OR current_plan.completed_at < prior.completed_at
      OR (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)
         IS DISTINCT FROM (prior.origin,prior.ai_enabled,prior.dispositions))
  ) THEN
    RAISE EXCEPTION 'Incomplete room floor receipt chain';
  END IF;
  SELECT applied_at INTO student_time FROM release_ledger WHERE name='057_student_semester_references';
  SELECT applied_at INTO base_time FROM release_ledger WHERE name='058_official_base_lineage';
  SELECT applied_at INTO lifecycle_time FROM release_ledger WHERE name='059_activity_lifecycle_evidence';
  IF floor_time IS NULL OR NOT isfinite(floor_time) OR NOT EXISTS (
    SELECT FROM release_ledger WHERE name='055_evidence_cleanup_writer_barrier' AND applied_at < floor_time
  ) THEN
    RAISE EXCEPTION 'Invalid floor ledger chronology';
  END IF;
  -- The runner writes the receipt suffix after extension SQL.
  IF EXISTS (SELECT FROM public.numbered_migration_plans
    WHERE version IN ('d3.2-v27','d3.2-v28','d3.2-v29','d3.2-v30','d3.2-v31','d3.2-v32')
      AND (NOT isfinite(completed_at) OR completed_at > statement_timestamp()
        OR completed_at = floor_time)) THEN
    RAISE EXCEPTION 'Invalid room floor receipt timestamp';
  END IF;
  IF student_time IS NULL OR floor_time < student_time THEN
    -- An interrupted fork without its joint receipt cannot prove the
    -- alternative lineage. Finish it with its own runner before upgrading.
    IF NOT EXISTS (SELECT FROM public.numbered_migration_plans WHERE version='d3.2-v28'
        AND student_time < completed_at)
      OR EXISTS (
        SELECT FROM release_ledger l JOIN release_plan p USING (name)
        WHERE p.step < (SELECT step FROM release_plan WHERE name='057_student_semester_references')
          AND (l.applied_at IS NULL OR l.applied_at >= floor_time))
      OR EXISTS (SELECT FROM public.numbered_migration_plans WHERE version='d3.2-v27'
        AND completed_at BETWEEN floor_time AND student_time)
      OR (base_time IS NOT NULL AND (student_time IS NULL OR base_time <= student_time OR
        NOT EXISTS (SELECT FROM public.numbered_migration_plans WHERE version='d3.2-v28' AND completed_at < base_time)))
      OR (lifecycle_time IS NOT NULL AND lifecycle_time <= base_time) THEN
      RAISE EXCEPTION 'Incompatible early room floor history';
    END IF;
    UPDATE release_context SET early_floor = true;
  ELSIF (student_time < base_time AND base_time < lifecycle_time AND lifecycle_time < floor_time) IS NOT TRUE THEN
    RAISE EXCEPTION 'Incompatible canonical room floor history';
  END IF;
END $floor_order$;
UPDATE release_context c SET origin = r.origin, ai_enabled = r.ai_enabled
  FROM public.numbered_migration_plans r WHERE r.version = 'd3.1-v1';
\endif

DO $baseline$
DECLARE
  context record;
  actual text[];
  base text[];
  f7 text[];
  dev text[];
  missing_base boolean;
  gap boolean;
  ai_present boolean := to_regclass('public.ai_activity_public_v') IS NOT NULL;
BEGIN
  SELECT * INTO context FROM release_context;
  SELECT ARRAY(SELECT name FROM release_ledger ORDER BY name),
    ARRAY(SELECT name FROM release_plan WHERE phase = 'base' ORDER BY name),
    ARRAY(SELECT name FROM release_plan WHERE origins IN ('both','f7') ORDER BY name),
    ARRAY(SELECT name FROM release_plan WHERE origins IN ('both','dev') ORDER BY name)
    INTO actual, base, f7, dev;
  IF EXISTS (SELECT FROM release_ledger l LEFT JOIN release_plan p USING (name) WHERE p.name IS NULL) THEN
    RAISE EXCEPTION 'Unsupported numbered database baseline: unrecognized applied migration';
  END IF;

  IF context.stage = 'base' THEN
    IF context.origin IS NOT NULL OR EXISTS (SELECT FROM release_plan p JOIN release_ledger l USING (name)
      WHERE p.phase <> 'base') OR actual <> base[1:cardinality(actual)] THEN
      RAISE EXCEPTION 'Unsupported numbered database baseline for the fresh discovery boundary';
    END IF;
    UPDATE release_context SET origin = 'fresh', ai_enabled = false;
    RETURN;
  END IF;

  IF NOT base <@ actual OR NOT EXISTS (SELECT FROM public."Permission" WHERE code = 'activity.discovery.read') THEN
    RAISE EXCEPTION 'Unsupported numbered database baseline: finish the discovery bootstrap first';
  END IF;
  IF NOT ('012_ai_policy_knowledge' = ANY(actual))
    AND (to_regclass('public."TrainingPolicySectionText"') IS NOT NULL
      OR to_regclass('public.ai_training_section_v') IS NOT NULL) THEN
    RAISE EXCEPTION 'Policy knowledge exists without the numbered 012 record. Review existing section text before upgrade.';
  END IF;
  IF ai_present <> (to_regrole('ai_gateway') IS NOT NULL)
    OR (ai_present AND (to_regclass('public."AiKnowledgeChunk"') IS NULL OR
      to_regclass('public.ai_my_registration_v') IS NULL OR to_regclass('public.ai_my_score_v') IS NULL)) THEN
    RAISE EXCEPTION 'Unsupported partial local AI baseline';
  END IF;

  IF context.origin IS NULL THEN
    UPDATE release_context SET origin = CASE actual
      WHEN base THEN 'fresh' WHEN f7 THEN 'f7' WHEN dev THEN 'dev' END, ai_enabled = ai_present;
    IF NOT FOUND OR (SELECT origin IS NULL FROM release_context) THEN
      RAISE EXCEPTION 'Unsupported numbered database baseline: expected fresh, 41-entry F7/F10, or 43-entry dev';
    END IF;
    SELECT * INTO context FROM release_context;
  ELSIF context.ai_enabled <> ai_present THEN
    RAISE EXCEPTION 'The local AI baseline changed during this release';
  END IF;

  SELECT CASE context.origin WHEN 'fresh' THEN NOT (base <@ actual)
    WHEN 'f7' THEN NOT (f7 <@ actual) WHEN 'dev' THEN NOT (dev <@ actual)
    ELSE true END INTO missing_base;
  IF missing_base OR EXISTS (
    SELECT FROM release_plan p JOIN release_ledger l USING (name)
    WHERE p.phase IN ('superseded','profile') AND context.origin <> 'dev'
      OR p.phase = 'ai' AND NOT context.ai_enabled AND context.origin <> 'dev'
  ) THEN
    RAISE EXCEPTION 'The applied ledger does not match its recorded numbered baseline';
  END IF;

  -- Compare the two 057s in their proven order without changing execution or the ledger.
  WITH pending_steps AS (
    SELECT CASE WHEN context.early_floor AND p.name='057_room_floor'
      THEN (SELECT step FROM release_plan WHERE name='057_student_semester_references') - 0.5
      ELSE p.step END AS step, p.name, l.name IS NOT NULL AS applied FROM release_plan p LEFT JOIN release_ledger l USING (name)
    WHERE (p.phase IN ('core','extension') OR (p.phase = 'ai' AND context.ai_enabled))
      AND NOT (context.origin <> 'fresh' AND p.origins IN ('both', context.origin))
  )
  SELECT EXISTS (SELECT FROM pending_steps later JOIN pending_steps earlier ON earlier.step < later.step
    WHERE later.applied AND NOT earlier.applied
      -- The original Shared Runtime plans ran after 038 without the DEV AI extension.
      AND NOT (earlier.name IN ('039_ai_activity_policy_binding','040_activity_published_points',
          '041_ai_handbook_policy_knowledge','042_ai_confirmed_section_policy')
        AND later.name <> '057_room_floor' AND later.step > (SELECT step FROM release_plan WHERE name = '042_ai_confirmed_section_policy'))) INTO gap;
  IF gap THEN
    RAISE EXCEPTION 'Numbered release history has a gap in the planned execution order';
  END IF;
  IF EXISTS (SELECT FROM release_ledger dev CROSS JOIN release_ledger scoring
    WHERE dev.name = '056_activity_discovery_fold' AND scoring.name = '047_trusted_training_policy_publication'
      AND scoring.applied_at < dev.applied_at) THEN
    RAISE EXCEPTION 'Forked numbered migration history: scoring predates dev Discovery';
  END IF;
END
$baseline$;

CREATE FUNCTION pg_temp.migration_is_pending(migration_name text) RETURNS boolean
LANGUAGE sql AS $$
  SELECT NOT EXISTS (SELECT FROM release_ledger WHERE name = migration_name)
    AND EXISTS (SELECT FROM release_plan p CROSS JOIN release_context c
      WHERE p.name = migration_name AND (p.phase <> 'ai' OR c.ai_enabled));
$$;

CREATE FUNCTION pg_temp.check_migration_recorded(migration_name text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name = migration_name) THEN
    RAISE EXCEPTION 'Executed migration did not record its ledger entry: %', migration_name;
  END IF;
  INSERT INTO release_ledger(name) VALUES (migration_name);
END
$$;

-- 026 legitimately recreates this view. Protect customized ownership, security
-- options and grants, and let PostgreSQL's non-cascading DROP enforce dependents.
CREATE FUNCTION pg_temp.check_activity_view_replacement() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class c WHERE oid = 'public.ai_activity_public_v'::regclass
    AND relkind = 'v' AND relowner = current_user::regrole AND reloptions IS NULL
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      WHERE a.grantee <> c.relowner AND (a.grantee <> 'ai_gateway'::regrole
        OR a.privilege_type <> 'SELECT' OR a.is_grantable))
    AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = c.oid AND attacl IS NOT NULL)) THEN
    RAISE EXCEPTION 'Unsupported Activity AI view ownership, options or grants for numbered 026';
  END IF;
END
$$;

CREATE TEMP TABLE expected_policy (policy_key text, definition jsonb);
CREATE TEMP TABLE expected_section (policy_key text, section_key text, category smallint);
CREATE TEMP TABLE expected_rule (policy_key text, rule_key text, section_key text, metadata jsonb);
\ir catalogue.sql

CREATE FUNCTION pg_temp.check_policy_catalogue() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  key constant text := 'hcmus-1028-2020-v1';
BEGIN
  IF (SELECT count(*) FROM expected_policy) <> 1 OR (SELECT count(*) FROM expected_section) <> 29
    OR (SELECT count(*) FROM expected_rule) <> 74 THEN
    RAISE EXCEPTION 'The pinned catalogue reference is incomplete';
  END IF;
  IF (SELECT definition FROM public."TrainingPolicy" WHERE policy_key = key) IS DISTINCT FROM
    (SELECT definition FROM expected_policy WHERE policy_key = key)
    OR EXISTS (SELECT FROM public."TrainingPolicy" p WHERE p.policy_key = key
      AND to_jsonb(p)->>'publication_receipt' IS NOT NULL)
    OR EXISTS (SELECT FROM public."TrainingPolicySection" s WHERE s.policy_key = key
      AND coalesce(to_jsonb(s)->>'storage_profile','0') <> '0')
    OR EXISTS ((SELECT * FROM expected_section EXCEPT SELECT policy_key,section_key,category
        FROM public."TrainingPolicySection" WHERE policy_key = key)
      UNION ALL (SELECT policy_key,section_key,category FROM public."TrainingPolicySection" WHERE policy_key = key
        EXCEPT SELECT * FROM expected_section))
    OR EXISTS ((SELECT * FROM expected_rule EXCEPT SELECT * FROM public."TrainingPolicyRule" WHERE policy_key = key)
      UNION ALL (SELECT * FROM public."TrainingPolicyRule" WHERE policy_key = key EXCEPT SELECT * FROM expected_rule)) THEN
    RAISE EXCEPTION 'The existing immutable 019 policy catalogue differs from its pinned reference';
  END IF;
END
$$;

SELECT EXISTS (SELECT FROM release_ledger WHERE name = '019_function7_training_policy') AS existing_catalogue \gset
\if :existing_catalogue
DO $$ BEGIN PERFORM pg_temp.check_policy_catalogue(); END $$;
\endif

\if :save_release
BEGIN;
CREATE TABLE IF NOT EXISTS public.numbered_migration_plans (
  version text PRIMARY KEY,
  origin text NOT NULL CHECK (origin IN ('fresh','f7','dev')),
  ai_enabled boolean NOT NULL,
  completed_at timestamptz,
  dispositions jsonb NOT NULL DEFAULT '{}'::jsonb
);
REVOKE ALL ON public.numbered_migration_plans FROM PUBLIC;
INSERT INTO public.numbered_migration_plans(version, origin, ai_enabled)
  SELECT 'd3.1-v1', origin, ai_enabled FROM release_context ON CONFLICT (version) DO NOTHING;

-- The old Shared Runtime runner reused v6-v10. Archive its receipts before
-- applying missing DEV SQL so interruption cannot make the two histories ambiguous.
DO $shared_history$
BEGIN
  IF EXISTS (SELECT FROM release_ledger WHERE name = '039_private_scoring_rls_reconciliation')
    AND NOT EXISTS (SELECT FROM release_ledger WHERE name = '042_ai_confirmed_section_policy')
    AND EXISTS (SELECT FROM public.numbered_migration_plans WHERE version ~ '^d3[.]2-v([6-9]|10)$') THEN
    IF EXISTS (SELECT FROM public.numbered_migration_plans WHERE version ~ '^d3[.]2-(shared-v|v1[1-9]$)')
      OR EXISTS (
        SELECT FROM (VALUES (6,'039_private_scoring_rls_reconciliation'), (7,'043_backend_rbac_authority'),
          (8,'044_scoring_policy_activation'), (9,'045_shared_publisher_runtime'),
          (10,'046_shared_requests_runtime')) AS shared(version, name)
        JOIN public.numbered_migration_plans current_plan ON current_plan.version = 'd3.2-v' || shared.version
        LEFT JOIN public.numbered_migration_plans prior ON prior.version = 'd3.2-v' || (shared.version - 1)
        LEFT JOIN release_ledger l ON l.name = shared.name
        WHERE l.name IS NULL OR current_plan.completed_at IS NULL OR prior.completed_at IS NULL
          OR current_plan.completed_at < prior.completed_at
          OR (current_plan.origin,current_plan.ai_enabled,current_plan.dispositions)
            IS DISTINCT FROM (prior.origin,prior.ai_enabled,prior.dispositions)) THEN
      RAISE EXCEPTION 'Incompatible Shared Runtime plan history';
    END IF;
    UPDATE public.numbered_migration_plans SET version = replace(version, 'd3.2-v', 'd3.2-shared-v')
      WHERE version ~ '^d3[.]2-v([6-9]|10)$';
  END IF;
END
$shared_history$;
COMMIT;
\endif
