-- Link existing demo identities to the researched units without changing accounts or permission grants.
-- Fresh local databases without DEMO-* accounts skip those links.
BEGIN;
DO $links$
DECLARE office_id bigint;
BEGIN
  IF (NOT EXISTS (SELECT 1 FROM "User" WHERE user_id='DEMO-STUDENT')
      OR EXISTS (SELECT 1 FROM "Student" WHERE user_id='DEMO-STUDENT'
                 AND faculty_id='SEED-FAC-IT' AND major_id IS NULL)
      OR EXISTS (
        SELECT 1 FROM "Student" s JOIN "Major" m USING (major_id)
        WHERE s.user_id='DEMO-STUDENT' AND s.faculty_id='SEED-FAC-IT'
          AND m.faculty_id='SEED-FAC-IT'
          AND m.name='Advanced Program in Computer Science'
      ))
     AND (NOT EXISTS (SELECT 1 FROM "User" WHERE user_id='DEMO-MANAGER')
      OR EXISTS (
        SELECT 1 FROM "OrganizationMember" om
        JOIN "Organization" o USING (organization_id)
        WHERE om.user_id='DEMO-MANAGER' AND o.name='Student Affairs Office'
          AND o.is_active AND om.ends_at IS NULL
      )) THEN
    RAISE NOTICE 'Demo account organization links are already applied; skipping';
    RETURN;
  END IF;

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
    ) AND NOT EXISTS (
      SELECT 1 FROM "Student" s JOIN "Major" m USING (major_id)
      WHERE s.user_id='DEMO-STUDENT' AND s.faculty_id='SEED-FAC-IT'
        AND m.faculty_id='SEED-FAC-IT'
        AND m.name='Advanced Program in Computer Science'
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
COMMIT;
