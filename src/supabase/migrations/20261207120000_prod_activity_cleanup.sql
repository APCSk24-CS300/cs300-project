-- Remove fixture labels from production activity records without losing the
-- activity and registration data that has already been created around them.
-- The description editor already supports bold, italic, underline and paragraph breaks.
BEGIN;

CREATE TEMP TABLE _activity_id_rename (
  old_id text PRIMARY KEY,
  new_id text NOT NULL UNIQUE
) ON COMMIT DROP;

INSERT INTO _activity_id_rename(old_id, new_id)
SELECT activity_id,
       regexp_replace(activity_id, 'MOCK[-_]*', '', 'gi')
FROM public."Activity"
WHERE activity_id ILIKE '%MOCK%'
   OR description ILIKE '%[SYNTHETIC TEST ACTIVITY]%';

DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM _activity_id_rename WHERE new_id = '') THEN
    RAISE EXCEPTION 'Activity ID cleanup produced an empty identifier';
  END IF;
  IF EXISTS (
    SELECT 1 FROM _activity_id_rename m
    JOIN public."Activity" a ON a.activity_id = m.new_id
    WHERE m.new_id <> m.old_id
      AND NOT EXISTS (SELECT 1 FROM _activity_id_rename existing WHERE existing.old_id = a.activity_id)
  ) THEN
    RAISE EXCEPTION 'Activity ID cleanup collides with an existing non-fixture identifier';
  END IF;
END $check$;

-- IDs are part of composite keys on registrations and schedules too. Temporarily
-- use update cascades inside this transaction, then restore each exact original
-- constraint definition before commit so the schema behavior does not change.
CREATE TEMP TABLE _activity_fk_definitions (
  schema_name text NOT NULL,
  table_name text NOT NULL,
  constraint_name text NOT NULL,
  original_definition text NOT NULL,
  PRIMARY KEY (schema_name, table_name, constraint_name)
) ON COMMIT DROP;

DO $cascade$
DECLARE ref record; definition text; rewritten text;
BEGIN
  FOR ref IN
    SELECT DISTINCT fk.oid AS constraint_oid, fk.conname AS constraint_name,
           child_ns.nspname AS schema_name, child.relname AS table_name,
           parent.relname AS parent_table
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
    JOIN unnest(fk.conkey) WITH ORDINALITY child_key(attnum, ord) ON true
    JOIN unnest(fk.confkey) WITH ORDINALITY parent_key(attnum, ord) ON parent_key.ord = child_key.ord
    JOIN pg_attribute child_col ON child_col.attrelid = child.oid AND child_col.attnum = child_key.attnum
    JOIN pg_attribute parent_col ON parent_col.attrelid = parent.oid AND parent_col.attnum = parent_key.attnum
    WHERE fk.contype = 'f'
      AND parent_ns.nspname = 'public'
      AND parent.relname IN ('Activity', 'Registration', 'ActivitySchedule')
      AND parent_col.attname = 'activity_id' AND child_col.attname = 'activity_id'
      AND child_ns.nspname = 'public'
  LOOP
    definition := pg_get_constraintdef(ref.constraint_oid);
    IF position(' ON UPDATE ' IN definition) = 0 THEN
      INSERT INTO _activity_fk_definitions(schema_name, table_name, constraint_name, original_definition)
      VALUES (ref.schema_name, ref.table_name, ref.constraint_name, definition);
      IF position(' ON DELETE ' IN definition) > 0 THEN
        rewritten := replace(definition, ' ON DELETE ', ' ON UPDATE CASCADE ON DELETE ');
      ELSIF position(' DEFERRABLE' IN definition) > 0 THEN
        rewritten := replace(definition, ' DEFERRABLE', ' ON UPDATE CASCADE DEFERRABLE');
      ELSE
        rewritten := definition || ' ON UPDATE CASCADE';
      END IF;
      EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', ref.schema_name, ref.table_name, ref.constraint_name);
      EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', ref.schema_name, ref.table_name, ref.constraint_name, rewritten);
    END IF;
  END LOOP;
END $cascade$;

-- The FK cascades above propagate the new IDs through every linked row.
UPDATE public."Activity" a
SET activity_id = m.new_id
FROM _activity_id_rename m
WHERE a.activity_id = m.old_id AND m.old_id <> m.new_id;

DO $restore$
DECLARE ref record;
BEGIN
  FOR ref IN SELECT * FROM _activity_fk_definitions LOOP
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', ref.schema_name, ref.table_name, ref.constraint_name);
    EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', ref.schema_name, ref.table_name, ref.constraint_name, ref.original_definition);
  END LOOP;
END $restore$;

-- Notification targets store activity IDs as text rather than foreign keys.
UPDATE public."Notification" n
SET target_id = m.new_id
FROM _activity_id_rename m
WHERE n.target_type = 'activity' AND n.target_id = m.old_id AND m.old_id <> m.new_id;

DELETE FROM public."Activity"
WHERE activity_id IN (SELECT old_id FROM _activity_id_rename WHERE old_id <> new_id);

-- Strip fixture markers from plain descriptions and any saved rich document text.
UPDATE public."Activity"
SET description = regexp_replace(
      regexp_replace(description, '\[SYNTHETIC TEST ACTIVITY\][[:space:]]*', '', 'gi'),
      '\[MOCK ACTIVITY\][[:space:]]*', '', 'gi'
    ),
    description_doc = CASE WHEN description_doc IS NULL THEN NULL ELSE
      replace(replace(description_doc::text, '[SYNTHETIC TEST ACTIVITY]', ''), '[MOCK ACTIVITY]', '')::jsonb END
WHERE description ILIKE '%[SYNTHETIC TEST ACTIVITY]%'
   OR description ILIKE '%[MOCK ACTIVITY]%'
   OR description_doc::text ILIKE '%[SYNTHETIC TEST ACTIVITY]%'
   OR description_doc::text ILIKE '%[MOCK ACTIVITY]%';

COMMIT;
