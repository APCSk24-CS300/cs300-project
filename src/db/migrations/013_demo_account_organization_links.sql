-- Link existing demo identities to the researched units without changing accounts or permission grants.
-- Fresh local databases without DEMO-* accounts skip those links.
BEGIN;
DO $links$
DECLARE office_id bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE user_id='DEMO-STUDENT') THEN
    IF NOT EXISTS (
      SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id=ur.role_id
      WHERE ur.user_id='DEMO-STUDENT' AND r.code='student'
    ) THEN RAISE EXCEPTION 'DEMO-STUDENT lacks the student role'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "Faculty" WHERE faculty_id='SEED-FAC-IT' AND name='Khoa Công nghệ Thông tin') THEN
      RAISE EXCEPTION 'Run the HCMUS organization dataset migration first';
    END IF;
    UPDATE "Student" SET faculty_id='SEED-FAC-IT',major_id=NULL
    WHERE user_id='DEMO-STUDENT' AND faculty_id='BOOTSTRAP-FACULTY' AND major_id='BOOTSTRAP-MAJOR';
    IF NOT FOUND AND NOT EXISTS (
      SELECT 1 FROM "Student" WHERE user_id='DEMO-STUDENT' AND faculty_id='SEED-FAC-IT' AND major_id IS NULL
    ) THEN RAISE EXCEPTION 'DEMO-STUDENT has an unexpected academic profile'; END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM "User" WHERE user_id='DEMO-MANAGER') THEN
    IF NOT EXISTS (
      SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.role_id=ur.role_id
      WHERE ur.user_id='DEMO-MANAGER' AND r.code='manager'
    ) THEN RAISE EXCEPTION 'DEMO-MANAGER lacks the manager role'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "Manager" WHERE user_id='DEMO-MANAGER') THEN
      RAISE EXCEPTION 'DEMO-MANAGER lacks a manager profile';
    END IF;
    SELECT organization_id INTO STRICT office_id FROM "Organization"
    WHERE name='Student Affairs Office' AND is_active;
    IF NOT EXISTS (
      SELECT 1 FROM "OrganizationMember"
      WHERE user_id='DEMO-MANAGER' AND organization_id=office_id AND ends_at IS NULL
    ) THEN
      INSERT INTO "OrganizationMember"(organization_id,user_id,responsibility,starts_at)
      VALUES(office_id,'DEMO-MANAGER','Activity Coordinator',now());
    END IF;
  END IF;
END $links$;
INSERT INTO schema_migrations(name) VALUES ('013_demo_account_organization_links') ON CONFLICT DO NOTHING;
COMMIT;
