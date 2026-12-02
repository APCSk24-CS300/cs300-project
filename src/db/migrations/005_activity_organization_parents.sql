-- Migration 005 (data): the parents of the seeded organizations (specs/007-activity-management D-082).
-- PROVISIONAL mapping, matched by name; task T136 confirms it with the team. A later correction is a new migration, never an
-- edit of this file once it is pushed. Only rows with no parent are set, so a change made later is never overwritten.
-- Seed files are not changed. Run after migration 004 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'Organization' AND column_name = 'parent_organization_id') THEN
        RAISE EXCEPTION 'Run migration 004_activity_organization_hierarchy first: "Organization".parent_organization_id does not exist';
    END IF;
END $$;

-- Parents of the seeded organizations. PROVISIONAL mapping (D-082, task T136 confirms it). Matched by name, only where
-- no parent is set yet, so a later change made through the database is never overwritten by a second run.
UPDATE "Organization" c
SET parent_organization_id = p.organization_id
FROM (VALUES
    ('Faculty of Mathematics and Computer Science', 'Student Affairs Office'),
    ('Computer Science Club', 'Faculty of Mathematics and Computer Science'),
    ('Robotics and AI Club', 'Faculty of Mathematics and Computer Science'),
    ('Career Services Center', 'Student Affairs Office'),
    ('Student Union', 'Student Affairs Office'),
    ('Student Volunteer Network', 'Student Affairs Office'),
    ('University Sports Club', 'Student Affairs Office'),
    ('International Student Club', 'Student Affairs Office'),
    ('Academic Skills Club', 'Student Affairs Office'),
    ('Arts and Culture Club', 'Student Affairs Office'),
    ('Business and Economics Club', 'Student Affairs Office'),
    ('English Speaking Club', 'Student Affairs Office'),
    ('Environmental Research Group', 'Student Affairs Office'),
    ('Green Campus Club', 'Student Affairs Office'),
    ('Photography Club', 'Student Affairs Office')
) m(child, parent)
JOIN "Organization" p ON p.name = m.parent
WHERE c.name = m.child AND c.parent_organization_id IS NULL AND c.organization_id <> p.organization_id;

-- Recorded in the same transaction as the changes above (constitution Principle VII).
INSERT INTO schema_migrations (name) VALUES ('005_activity_organization_parents') ON CONFLICT (name) DO NOTHING;

COMMIT;
