-- Migration 004: organization hierarchy and the scope of a manager (specs/007-activity-management D-053, D-054, D-055).
-- Adds Organization.parent_organization_id and OrganizationMember.scope_level, and back-fills the level of active manager
-- memberships. No parent is set here: the parents of the seeded organizations come from migration 005.
-- Run after migrations 001 to 003 (normally run by db/migrate.sh). Safe to run more than once.

BEGIN;

-- ---------------------------------------------------------------------------------------------------------------
-- Organization hierarchy and the scope of a manager (spec D-053, D-054, D-082).
-- Organization.type already holds club, faculty, department and student_affairs_office; only the parent link is new.
-- OrganizationMember gets the scope level (club, faculty, office); a membership without one grants no management scope.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS parent_organization_id BIGINT NULL REFERENCES "Organization"(organization_id);
ALTER TABLE "OrganizationMember" ADD COLUMN IF NOT EXISTS scope_level TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organization_not_own_parent') THEN
        ALTER TABLE "Organization" ADD CONSTRAINT organization_not_own_parent
            CHECK (parent_organization_id IS NULL OR parent_organization_id <> organization_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organization_member_scope_level') THEN
        ALTER TABLE "OrganizationMember" ADD CONSTRAINT organization_member_scope_level
            CHECK (scope_level IS NULL OR scope_level IN ('club', 'faculty', 'office'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS organization_parent ON "Organization" (parent_organization_id);

-- Back-fill: an active membership of a manager account gets the level of its organization type. Only rows without a level.
UPDATE "OrganizationMember" m
SET scope_level = CASE o.type WHEN 'club' THEN 'club' WHEN 'student_affairs_office' THEN 'office' ELSE 'faculty' END
FROM "Organization" o
WHERE o.organization_id = m.organization_id AND m.scope_level IS NULL AND m.ends_at IS NULL
  AND EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE ur.user_id = m.user_id AND r.code = 'manager');

-- Recorded in the same transaction as the changes above (constitution Principle VII).
INSERT INTO schema_migrations (name) VALUES ('004_activity_organization_hierarchy') ON CONFLICT (name) DO NOTHING;

COMMIT;
