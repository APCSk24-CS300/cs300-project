-- REVIEWED ROLLBACK for migrations 047-051 (specs/011-admin-reference-data, decision D-4). NOT part of any migration
-- plan, never run by Docker or migrate.sh. Local databases only; on the hosted database the rollback is a restore or a
-- separately reviewed forward fix (db/README.md, "Hosted deployment").
--   psql -h localhost -U <owner> -d myHCMUS -v ON_ERROR_STOP=1 -f db/rollback/011_admin_reference_data_rollback.sql
-- It refuses to run when anything outside the reference data already depends on it (a session with a room, a student
-- or an activity with a program, an activity on an organization created by 051, a membership of such an organization),
-- because removing it would lose real data. Organization names, codes and faculty links added by 049/051 are dropped.
-- Afterwards the database matches release d3.2-v13 again and `sh db/migrate.sh` would re-apply 047-051.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

DO $guard$
DECLARE created BIGINT[];
BEGIN
    IF to_regnamespace('supabase_migrations') IS NOT NULL OR EXISTS (SELECT FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
        RAISE EXCEPTION 'This rollback is for local databases only; restore or forward-fix the hosted database';
    END IF;
    IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE name = '051_reference_backfill') THEN
        RAISE EXCEPTION 'Migrations 047-051 are not (all) applied here';
    END IF;
    SELECT array_agg(split_part(target, ' ', 1)::BIGINT) INTO created FROM public."ReferenceMigrationReport"
    WHERE migration = '051_reference_backfill' AND kind = 'organization' AND outcome = 'created';
    IF EXISTS (SELECT FROM public."ActivitySchedule" s WHERE s.room_id IS NOT NULL
               AND NOT EXISTS (SELECT FROM public."ReferenceMigrationReport" r WHERE r.kind = 'location' AND r.outcome = 'mapped' AND r.source = s.location)) THEN
        RAISE EXCEPTION 'Sessions use rooms that the backfill did not set: roll forward instead';
    END IF;
    IF EXISTS (SELECT FROM public."ActivityEligibleProgram") THEN
        RAISE EXCEPTION 'Activities are restricted by program: roll forward instead';
    END IF;
    IF EXISTS (SELECT FROM public."Student" s WHERE s.program_id IS NOT NULL
               AND NOT EXISTS (SELECT FROM public."ReferenceMigrationReport" r WHERE r.kind = 'student_program' AND r.outcome = 'mapped' AND r.source = s.user_id)) THEN
        RAISE EXCEPTION 'Students have programs that the backfill did not set: roll forward instead';
    END IF;
    IF EXISTS (SELECT FROM public."Activity" a WHERE a.organization_id = ANY(COALESCE(created, '{}')))
       OR EXISTS (SELECT FROM public."OrganizationMember" m WHERE m.organization_id = ANY(COALESCE(created, '{}')))
       OR EXISTS (SELECT FROM public."Organization" o WHERE o.parent_organization_id = ANY(COALESCE(created, '{}'))
                  AND NOT o.organization_id = ANY(COALESCE(created, '{}'))) THEN
        RAISE EXCEPTION 'Organizations created by 051 are in use: roll forward instead';
    END IF;
    IF EXISTS (SELECT FROM public."Organization" o WHERE o.type IN ('office', 'union', 'association', 'center', 'external')
               AND NOT o.organization_id = ANY(COALESCE(created, '{}'))) THEN
        RAISE EXCEPTION 'Organizations with the new types exist besides those created by 051: roll forward instead';
    END IF;
END;
$guard$;

-- 051: report, functions, created organizations, student programs, session rooms.
DELETE FROM public."Organization" o USING public."ReferenceMigrationReport" r
WHERE r.migration = '051_reference_backfill' AND r.kind = 'organization' AND r.outcome = 'created'
  AND o.organization_id = split_part(r.target, ' ', 1)::BIGINT AND o.parent_organization_id IS NOT NULL;
DELETE FROM public."Organization" o USING public."ReferenceMigrationReport" r
WHERE r.migration = '051_reference_backfill' AND r.kind = 'organization' AND r.outcome = 'created'
  AND o.organization_id = split_part(r.target, ' ', 1)::BIGINT;
UPDATE public."Student" SET program_id = NULL WHERE program_id IS NOT NULL;
UPDATE public."ActivitySchedule" SET room_id = NULL WHERE room_id IS NOT NULL;
DROP FUNCTION public.reference_match_room(TEXT);
DROP FUNCTION public.reference_fold(TEXT);
DROP TABLE public."ReferenceMigrationReport";

-- 049: organization columns, rules and the original type CHECK.
DROP TRIGGER organization_tree_rules ON public."Organization";
DROP FUNCTION public.reference_organization_tree();
ALTER TABLE public."Organization" DROP CONSTRAINT organization_faculty_link_type, DROP CONSTRAINT organization_type_check;
ALTER TABLE public."Organization" ADD CONSTRAINT "Organization_type_check"
    CHECK (type IN ('club', 'faculty', 'department', 'student_affairs_office'));
ALTER TABLE public."Organization" DROP COLUMN code, DROP COLUMN name_vi, DROP COLUMN name_en, DROP COLUMN faculty_id,
    DROP COLUMN version, DROP COLUMN created_at, DROP COLUMN updated_at, DROP COLUMN updated_by;

-- 048 and 050 (locations).
ALTER TABLE public."ActivitySchedule" DROP COLUMN room_id;
DROP TABLE public."Room", public."Building", public."Campus";

-- 047 and 050 (programs and calendars) and the permission.
ALTER TABLE public."Student" DROP COLUMN program_id;
DROP TABLE public."ActivityEligibleProgram", public."ProgramCalendar", public."Term", public."TermCalendar", public."AcademicYear", public."Program";
DROP FUNCTION public.reference_term_rules();
DROP FUNCTION public.reference_check_calendar(INT);
DELETE FROM public."UserPermission" WHERE permission_id = (SELECT permission_id FROM public."Permission" WHERE code = 'reference.manage');
DELETE FROM public."RolePermission" WHERE permission_id = (SELECT permission_id FROM public."Permission" WHERE code = 'reference.manage');
DELETE FROM public."RoleAllowedPermission" WHERE permission_code = 'reference.manage';
DELETE FROM public."Permission" WHERE code = 'reference.manage';

-- Ledger and release receipt.
DELETE FROM public.schema_migrations WHERE name IN ('047_reference_programs_calendars', '048_reference_locations',
    '049_reference_organizations', '050_reference_seed', '051_reference_backfill');
DELETE FROM public.numbered_migration_plans WHERE version = 'd3.2-v15';

COMMIT;
