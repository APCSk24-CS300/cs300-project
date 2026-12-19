-- Delete two test activities and every database row transitively owned by them, if they exist lol.
-- Foreign keys are temporarily made cascading within this transaction, then
-- restored to their original definitions before commit.
BEGIN;

CREATE TEMP TABLE _activity_delete_targets (
  activity_id text PRIMARY KEY
) ON COMMIT DROP;

INSERT INTO _activity_delete_targets(activity_id)
SELECT a.activity_id
FROM public."Activity" a
WHERE a.activity_id IN ('ACT-146D914F', 'ACT-DC327066');

CREATE TEMP TABLE _activity_fk_definitions (
  schema_name text NOT NULL,
  table_name text NOT NULL,
  constraint_name text NOT NULL,
  original_definition text NOT NULL,
  PRIMARY KEY (schema_name, table_name, constraint_name)
) ON COMMIT DROP;

-- Discover all descendant tables by walking foreign keys outward from Activity.
-- Add ON DELETE CASCADE only to those foreign keys, for this transaction only.
DO $cascade$
DECLARE ref record; definition text; rewritten text;
BEGIN
  -- This migration may be replayed after either or both targets were removed.
  -- Avoid changing foreign keys when there is nothing left to delete.
  IF NOT EXISTS (SELECT 1 FROM _activity_delete_targets) THEN
    RETURN;
  END IF;

  FOR ref IN
    WITH RECURSIVE fk_edges AS (
      SELECT fk.oid AS constraint_oid, fk.conrelid AS child_oid, fk.confrelid AS parent_oid
      FROM pg_constraint fk
      WHERE fk.contype = 'f'
    ), reachable(oid) AS (
      SELECT 'public."Activity"'::regclass::oid
      UNION
      SELECT edge.child_oid
      FROM fk_edges edge
      JOIN reachable parent ON parent.oid = edge.parent_oid
    )
    SELECT DISTINCT fk.oid AS constraint_oid, fk.conname AS constraint_name,
           child_ns.nspname AS schema_name, child.relname AS table_name
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
    WHERE fk.contype = 'f'
      AND child_ns.nspname = 'public'
      AND parent_ns.nspname = 'public'
      AND parent.oid IN (SELECT oid FROM reachable)
    ORDER BY child_ns.nspname, child.relname, fk.conname
  LOOP
    definition := pg_get_constraintdef(ref.constraint_oid);
    IF position(' ON DELETE CASCADE' IN definition) = 0 THEN
      INSERT INTO _activity_fk_definitions(schema_name, table_name, constraint_name, original_definition)
      VALUES (ref.schema_name, ref.table_name, ref.constraint_name, definition);

      IF position(' ON DELETE ' IN definition) > 0 THEN
        rewritten := regexp_replace(
          definition,
          ' ON DELETE (NO ACTION|RESTRICT|CASCADE|SET NULL|SET DEFAULT)',
          ' ON DELETE CASCADE',
          'i'
        );
      ELSIF position(' DEFERRABLE' IN definition) > 0 THEN
        rewritten := replace(definition, ' DEFERRABLE', ' ON DELETE CASCADE DEFERRABLE');
      ELSE
        rewritten := definition || ' ON DELETE CASCADE';
      END IF;

      EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', ref.schema_name, ref.table_name, ref.constraint_name);
      EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', ref.schema_name, ref.table_name, ref.constraint_name, rewritten);
    END IF;
  END LOOP;
END $cascade$;

-- Notification targets can refer to registrations only through text columns,
-- so remove those rows explicitly before deleting their registrations.
DELETE FROM public."Notification" n
WHERE n.target_type IN ('registration', 'waiting_list')
  AND n.target_id IN (
    SELECT r.registration_id::text
    FROM public."Registration" r
    JOIN _activity_delete_targets t USING (activity_id)
  );

DELETE FROM public."Activity" a
USING _activity_delete_targets t
WHERE a.activity_id = t.activity_id;

-- Restore the original FK actions before committing; the temporary cascade
-- behavior is not left in the production schema.
DO $restore$
DECLARE ref record;
BEGIN
  FOR ref IN SELECT * FROM _activity_fk_definitions LOOP
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', ref.schema_name, ref.table_name, ref.constraint_name);
    EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', ref.schema_name, ref.table_name, ref.constraint_name, ref.original_definition);
  END LOOP;
END $restore$;

COMMIT;
