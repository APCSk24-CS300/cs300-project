BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Reference DDL uses the same definitions for installation and comparison.
DO $migration$
DECLARE
  activity_ddl constant text := $ddl$
    ALTER TABLE %I."Activity"
      ADD COLUMN training_policy_key text,
      ADD COLUMN training_section_key text,
      ADD COLUMN section_classification text NOT NULL DEFAULT 'unclassified'
        CHECK (section_classification IN ('unclassified','proposed','confirmed')),
      ADD COLUMN section_classification_reason text,
      ADD CONSTRAINT activity_training_section_fk FOREIGN KEY (training_policy_key, training_section_key)
        REFERENCES public."TrainingPolicySection"(policy_key, section_key) MATCH FULL,
      ADD CONSTRAINT activity_training_section_classification CHECK (
        (training_section_key IS NULL AND section_classification = 'unclassified') OR
        (training_section_key IS NOT NULL AND section_classification <> 'unclassified'
          AND section_classification_reason IS NOT NULL AND length(btrim(section_classification_reason)) > 0)
      )
  $ddl$;
  topic_ddl constant text := $ddl$
    CREATE TABLE %I."ActivityTopicCredit" (
      activity_id text NOT NULL REFERENCES public."Activity"(activity_id),
      enrollment_year integer NOT NULL CHECK (enrollment_year > 0),
      orientation_stage text NOT NULL CHECK (orientation_stage IN ('start_of_year','final_year')),
      academic_year text NOT NULL CHECK (academic_year ~ '^[0-9]{4}-[0-9]{4}$'),
      topic text NOT NULL CHECK (topic IN ('a','b')),
      evidence_ref text NOT NULL CHECK (btrim(evidence_ref) <> ''),
      PRIMARY KEY (activity_id, enrollment_year, orientation_stage, academic_year, topic)
    )
  $ddl$;
  extension_columns constant text[] := ARRAY['training_policy_key','training_section_key',
    'section_classification','section_classification_reason'];
  extension_constraints constant text[] := ARRAY['activity_training_section_fk',
    'activity_training_section_classification','Activity_section_classification_check'];
  actual regclass;
  expected regclass;
  activity_columns integer;
  relation text;
  columns text[];
  constraints text[];
  indexes text[];
  column_signature constant text := $query$
    SELECT jsonb_agg(jsonb_build_array(attname, atttypid, atttypmod, attnotnull,
      attidentity, attgenerated, attcollation, pg_get_expr(adbin, adrelid)) ORDER BY attname)
    FROM pg_attribute LEFT JOIN pg_attrdef ON adrelid = attrelid AND adnum = attnum
    WHERE attrelid = $1 AND attnum > 0 AND NOT attisdropped AND ($2 IS NULL OR attname = ANY($2))
  $query$;
  constraint_signature constant text := $query$
    SELECT jsonb_agg(jsonb_build_array(conname, contype, convalidated, condeferrable,
      condeferred, pg_get_constraintdef(oid)) ORDER BY conname)
    FROM pg_constraint c WHERE conrelid = $1 AND ($2 IS NULL OR conname = ANY($2)
      OR EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.conrelid
        AND a.attnum = ANY(c.conkey) AND a.attname = ANY($3)))
  $query$;
  index_signature constant text := $query$
    SELECT jsonb_agg(jsonb_build_array(indisvalid, indisready, indislive, indisprimary, indisunique,
      replace(pg_get_indexdef(i.indexrelid), 'd3_expected_activity.', 'public.')) ORDER BY c.relname)
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE indrelid = $1 AND ($2 IS NULL OR c.relname = ANY($2))
  $query$;
  actual_signature jsonb;
  expected_signature jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name = '019_function7_training_policy') THEN
    RAISE EXCEPTION 'Activity policy reconciliation requires the 019 catalogue';
  END IF;

  SELECT count(*) INTO activity_columns FROM pg_attribute
    WHERE attrelid = 'public."Activity"'::regclass AND NOT attisdropped AND attname = ANY(extension_columns);
  IF activity_columns = 0 AND to_regclass('public."ActivityTopicCredit"') IS NULL
    AND to_regclass('public.activity_training_section') IS NULL
    AND NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."Activity"'::regclass
      AND conname = ANY(extension_constraints)) THEN
    IF EXISTS (SELECT FROM public.schema_migrations WHERE name = '010_training_policy_sections') THEN
      RAISE EXCEPTION 'The applied dev 010 Activity schema is missing';
    END IF;
    EXECUTE format(activity_ddl, 'public');
    CREATE INDEX activity_training_section ON public."Activity"(training_policy_key, training_section_key);
    EXECUTE format(topic_ddl, 'public');
  ELSIF activity_columns <> cardinality(extension_columns)
    OR to_regclass('public."ActivityTopicCredit"') IS NULL
    OR to_regclass('public.activity_training_section') IS NULL THEN
    RAISE EXCEPTION 'Partial Activity policy schema requires owner reconciliation';
  END IF;

  CREATE SCHEMA d3_expected_activity;
  CREATE TABLE d3_expected_activity."Activity" (activity_id text PRIMARY KEY);
  EXECUTE format(activity_ddl, 'd3_expected_activity');
  CREATE INDEX activity_training_section ON d3_expected_activity."Activity"(training_policy_key, training_section_key);
  EXECUTE format(topic_ddl, 'd3_expected_activity');

  FOREACH relation IN ARRAY ARRAY['Activity','ActivityTopicCredit'] LOOP
    actual := format('public.%I', relation)::regclass;
    expected := format('d3_expected_activity.%I', relation)::regclass;
    IF (SELECT relkind <> 'r' FROM pg_class WHERE oid = actual) THEN
      RAISE EXCEPTION 'Incompatible Activity policy relation %', relation;
    END IF;
    columns := CASE WHEN relation = 'Activity' THEN extension_columns END;
    constraints := CASE WHEN relation = 'Activity' THEN extension_constraints END;
    indexes := CASE WHEN relation = 'Activity' THEN ARRAY['activity_training_section']
      ELSE ARRAY['ActivityTopicCredit_pkey'] END;
    EXECUTE column_signature INTO actual_signature USING actual, columns;
    EXECUTE column_signature INTO expected_signature USING expected, columns;
    IF actual_signature IS DISTINCT FROM expected_signature THEN
      RAISE EXCEPTION 'Incompatible Activity policy columns on %', relation;
    END IF;
    EXECUTE constraint_signature INTO actual_signature USING actual, constraints, columns;
    EXECUTE constraint_signature INTO expected_signature USING expected, constraints, columns;
    IF actual_signature IS DISTINCT FROM expected_signature THEN
      RAISE EXCEPTION 'Incompatible Activity policy constraints on %', relation;
    END IF;
    EXECUTE index_signature INTO actual_signature USING actual, indexes;
    EXECUTE index_signature INTO expected_signature USING expected, indexes;
    IF actual_signature IS DISTINCT FROM expected_signature OR actual_signature IS NULL THEN
      RAISE EXCEPTION 'Incompatible Activity policy index on %', relation;
    END IF;
  END LOOP;

  DROP TABLE d3_expected_activity."ActivityTopicCredit", d3_expected_activity."Activity";
  DROP SCHEMA d3_expected_activity;
END
$migration$;

INSERT INTO public.schema_migrations(name) VALUES ('033_activity_policy_sections_reconciliation');
COMMIT;
