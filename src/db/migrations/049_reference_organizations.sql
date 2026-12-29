-- Migration 049: organizations become editable reference data (specs/011-admin-reference-data, decisions D-2, D-5, D-5a).
-- Additive: the existing name column is unchanged (other code and Function 7 read it); name_vi/name_en are added next to
-- it and new code shows localizedName() (vi → en → code → name). Faculty is not folded into Organization: a faculty
-- organization links to its "Faculty" row through the nullable unique faculty_id, so eligibleFaculties keeps its ids.
-- The type CHECK keeps the four legacy values (Function 7 finds the student affairs office by 'student_affairs_office')
-- and adds the brief's new ones for new rows. Data is filled by migrations 050 and 051.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

ALTER TABLE public."Organization"
    ADD COLUMN code TEXT NULL CHECK (code IS NULL OR code ~ '^[A-Z0-9_-]{1,30}$'),
    ADD COLUMN name_vi TEXT NULL CHECK (name_vi IS NULL OR btrim(name_vi) <> ''),
    ADD COLUMN name_en TEXT NULL CHECK (name_en IS NULL OR btrim(name_en) <> ''),
    ADD COLUMN faculty_id TEXT NULL REFERENCES public."Faculty"(faculty_id),
    ADD COLUMN version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL;
CREATE UNIQUE INDEX organization_code_unique ON public."Organization" (code) WHERE code IS NOT NULL;
CREATE UNIQUE INDEX organization_faculty_unique ON public."Organization" (faculty_id) WHERE faculty_id IS NOT NULL;

-- Widen the type CHECK (its name differs between installations, so find it by its expression).
DO $types$
DECLARE constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT c.conname FROM pg_constraint c
        WHERE c.conrelid = 'public."Organization"'::regclass AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) LIKE '%student_affairs_office%'
    LOOP
        EXECUTE format('ALTER TABLE public."Organization" DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END;
$types$;
ALTER TABLE public."Organization" ADD CONSTRAINT organization_type_check CHECK (type IN (
    'club', 'faculty', 'department', 'student_affairs_office',
    'office', 'union', 'association', 'center', 'external'));
-- A faculty link only on a faculty organization.
ALTER TABLE public."Organization" ADD CONSTRAINT organization_faculty_link_type
    CHECK (faculty_id IS NULL OR type = 'faculty');

-- ---------------------------------------------------------------------------------------------------------------
-- The tree has no cycle and is at most 4 levels deep (a root is level 1). Checked when a parent is set or changed:
-- the new parent's ancestors must not include the row, and the row's level plus the height of its subtree stays ≤ 4.
-- ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.reference_organization_tree() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $tree$
DECLARE
    ancestor_depth INT;
    cycle BOOLEAN;
    subtree_height INT;
BEGIN
    IF NEW.parent_organization_id IS NULL THEN
        ancestor_depth := 0;
        cycle := FALSE;
    ELSE
        WITH RECURSIVE up(id, depth, path) AS (
            SELECT o.organization_id, 1, ARRAY[o.organization_id] FROM public."Organization" o
            WHERE o.organization_id = NEW.parent_organization_id
            UNION ALL
            SELECT p.parent_organization_id, up.depth + 1, up.path || p.parent_organization_id
            FROM up JOIN public."Organization" p ON p.organization_id = up.id
            WHERE p.parent_organization_id IS NOT NULL AND NOT p.parent_organization_id = ANY(up.path)
        )
        SELECT max(depth), bool_or(id = NEW.organization_id) INTO ancestor_depth, cycle FROM up;
    END IF;
    IF cycle THEN
        RAISE EXCEPTION 'ORGANIZATION_CYCLE: an organization cannot be placed under itself or its descendants' USING ERRCODE = '23514';
    END IF;

    WITH RECURSIVE down(id, height, path) AS (
        SELECT NEW.organization_id, 0, ARRAY[NEW.organization_id]
        UNION ALL
        SELECT c.organization_id, down.height + 1, down.path || c.organization_id
        FROM down JOIN public."Organization" c ON c.parent_organization_id = down.id
        WHERE NOT c.organization_id = ANY(down.path)
    )
    SELECT max(height) INTO subtree_height FROM down;
    IF ancestor_depth + 1 + subtree_height > 4 THEN
        RAISE EXCEPTION 'ORGANIZATION_TOO_DEEP: the organization tree is at most 4 levels deep' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$tree$;
REVOKE ALL ON FUNCTION public.reference_organization_tree() FROM PUBLIC;
CREATE TRIGGER organization_tree_rules AFTER INSERT OR UPDATE OF parent_organization_id ON public."Organization"
    FOR EACH ROW EXECUTE FUNCTION public.reference_organization_tree();

-- Local databases provisioned before this release (db/local-foundation-runtime.sql already ran): app_runtime may create,
-- edit, move and remove organizations (ReferenceDataRepository); the identifier stays lock-only. A fresh volume gets the
-- same access from local-foundation-runtime.sql, which runs after the plan. The hosted database has no such trigger and
-- already grants app_runtime full access, so this block does nothing there.
DO $local_runtime$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."Organization"'::regclass AND tgname = 'local_foundation_lock_only') THEN
        RETURN;
    END IF;
    GRANT INSERT (name, type, is_active, parent_organization_id, code, name_vi, name_en, faculty_id, updated_by),
      UPDATE (name, type, is_active, parent_organization_id, code, name_vi, name_en, faculty_id, version, updated_at, updated_by),
      DELETE ON public."Organization" TO app_runtime;
    GRANT USAGE ON SEQUENCE public."Organization_organization_id_seq" TO app_runtime;
    CREATE OR REPLACE TRIGGER local_foundation_lock_only
      BEFORE UPDATE OF organization_id ON public."Organization" FOR EACH STATEMENT
      EXECUTE FUNCTION public.local_foundation_deny_update();
END;
$local_runtime$;

-- Supabase: the browser roles get default privileges on new objects. They never reach reference data directly.
DO $browser_roles$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.reference_organization_tree() FROM anon, authenticated;
    END IF;
END;
$browser_roles$;

INSERT INTO public.schema_migrations (name) VALUES ('049_reference_organizations');
COMMIT;
