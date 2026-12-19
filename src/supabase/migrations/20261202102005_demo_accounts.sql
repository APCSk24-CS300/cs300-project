-- Example accounts for hosted demos. Password: demo2026.
-- Keep bootstrap identities intact and do not change an existing account's password.
BEGIN;
INSERT INTO "User" (user_id,is_active,email,password_hash,full_name) VALUES
 ('DEMO-STUDENT',TRUE,'student1@example.invalid','$2b$10$svMVk8E2mTLmHgC3z27AoeeQ1BrKbVzZfz5i6uopwAKYoukRi9TIq','Demo Student'),
 ('DEMO-MANAGER',TRUE,'manager1@example.invalid','$2b$10$svMVk8E2mTLmHgC3z27AoeeQ1BrKbVzZfz5i6uopwAKYoukRi9TIq','Demo Activity Manager'),
 ('DEMO-ADMIN',TRUE,'admin@example.invalid','$2b$10$svMVk8E2mTLmHgC3z27AoeeQ1BrKbVzZfz5i6uopwAKYoukRi9TIq','Demo Administrator')
ON CONFLICT DO NOTHING;
INSERT INTO "Student" (user_id,major_id,faculty_id,enrollment_year)
SELECT user_id,'BOOTSTRAP-MAJOR','BOOTSTRAP-FACULTY',2024 FROM "User"
WHERE email='student1@example.invalid' ON CONFLICT DO NOTHING;
INSERT INTO "Manager" (user_id,position_title)
SELECT user_id,'Activity Coordinator' FROM "User"
WHERE email='manager1@example.invalid' ON CONFLICT DO NOTHING;
INSERT INTO "Administrator" (user_id,office_name,position_title)
SELECT user_id,'Student Affairs Office','Demo Administrator' FROM "User"
WHERE email='admin@example.invalid' ON CONFLICT DO NOTHING;
INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id)
SELECT u.user_id,r.role_id,'INITIAL-ADMIN' FROM "User" u JOIN "Role" r ON
 (u.email='student1@example.invalid' AND r.code='student') OR
 (u.email='manager1@example.invalid' AND r.code='manager') OR
 (u.email='admin@example.invalid' AND r.code='administrator')
ON CONFLICT DO NOTHING;
INSERT INTO "ActivityManage" (activity_id,user_id)
SELECT a.activity_id,u.user_id FROM "Activity" a CROSS JOIN "User" u
WHERE u.email='manager1@example.invalid' AND (a.activity_id LIKE 'ACT-M%' OR a.activity_id LIKE 'act-%')
ON CONFLICT DO NOTHING;
COMMIT;
