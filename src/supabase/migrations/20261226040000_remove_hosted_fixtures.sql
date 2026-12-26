-- Remove the hosted rehearsal dataset introduced by the demo account,
-- activity, policy and reference-seed migrations.
BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE fixture_users ON COMMIT DROP AS
SELECT user_id
FROM public."User"
WHERE (user_id, email) IN (
  ('DEMO-ADMIN', 'admin@example.invalid'),
  ('DEMO-MANAGER', 'manager1@example.invalid'),
  ('DEMO-STUDENT', 'student1@example.invalid'),
  ('INITIAL-ADMIN', 'admin@example.com'),
  ('INITIAL-MANAGER', 'manager@example.com'),
  ('INITIAL-STUDENT', 'student@example.com')
);

CREATE TEMP TABLE fixture_activities ON COMMIT DROP AS
SELECT activity_id
FROM public."Activity"
WHERE created_by_user_id IN (SELECT user_id FROM fixture_users)
  AND regexp_replace(activity_id, '^MOCK-', '') IN (
    'a_orientation_2026', 'academic_communication_2026', 'psychology_workshop_2026',
    'fire_safety_2026', 'first_aid_2026', 'zero_plus_2026', 'labor_law_2026',
    'journal_hub_2026', 'coding_challenge_2026', 'it_volunteer_team_2026',
    'mua_he_xanh_2026', 'hcmus_cup_2026', 'student_5_good_awards_2026',
    'unlock_rules_2026', 'ADDITIONAL-01', 'ADDITIONAL-02', 'ADDITIONAL-03',
    'ADDITIONAL-04', 'ADDITIONAL-05', 'ADDITIONAL-06', 'POLICY-EDGE-01',
    'POLICY-EDGE-02', 'POLICY-EDGE-03', 'POLICY-EDGE-04', 'POLICY-EDGE-05',
    'POLICY-EDGE-06', 'POLICY-EDGE-07', 'POLICY-EDGE-08', 'POLICY-EDGE-09', 'POLICY-EDGE-10'
  );

CREATE TEMP TABLE fixture_registrations ON COMMIT DROP AS
SELECT registration_id FROM public."Registration"
WHERE activity_id IN (SELECT activity_id FROM fixture_activities)
   OR user_id IN (SELECT user_id FROM fixture_users);

-- Some older registration notices store the activity key, while others
-- store a registration number. Include both formats and the original prefixed keys.
CREATE TEMP TABLE fixture_notifications ON COMMIT DROP AS
SELECT notification_id FROM public."Notification"
WHERE recipient_user_id IN (SELECT user_id FROM fixture_users)
   OR activity_id IN (SELECT activity_id FROM fixture_activities)
   OR (
     target_type IN ('activity', 'registration', 'waiting_list')
     AND regexp_replace(target_id, '^MOCK-', '') IN (
       SELECT regexp_replace(activity_id, '^MOCK-', '') FROM fixture_activities
     )
   )
   OR (
     target_type IN ('registration', 'waiting_list')
     AND target_id IN (SELECT registration_id::text FROM fixture_registrations)
   );

DELETE FROM public."NotificationDelivery" WHERE notification_id IN (SELECT notification_id FROM fixture_notifications);
DELETE FROM public."Notification" WHERE notification_id IN (SELECT notification_id FROM fixture_notifications);
DELETE FROM public."Registration" WHERE registration_id IN (SELECT registration_id FROM fixture_registrations);

DELETE FROM public."ActivityFollow"
WHERE activity_id IN (SELECT activity_id FROM fixture_activities)
   OR user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."ActivityManage"
WHERE activity_id IN (SELECT activity_id FROM fixture_activities)
   OR user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."ActivitySchedule" WHERE activity_id IN (SELECT activity_id FROM fixture_activities);
DELETE FROM public."Activity" WHERE activity_id IN (SELECT activity_id FROM fixture_activities);

CREATE TEMP TABLE fixture_ai_requests ON COMMIT DROP AS
SELECT request_id FROM public."AiRequestLog"
WHERE user_id IN (SELECT user_id FROM fixture_users)
   OR activity_id IN (SELECT activity_id FROM fixture_activities);

DELETE FROM public."AiToolCall" WHERE request_id IN (SELECT request_id FROM fixture_ai_requests);
DELETE FROM public."AiFlag" WHERE request_id IN (SELECT request_id FROM fixture_ai_requests);
DELETE FROM public."AiRequestLog" WHERE request_id IN (SELECT request_id FROM fixture_ai_requests);

-- Remove the rehearsal audit rows under the migration owner's table lock.
-- Restore the append-only trigger before releasing the lock.
ALTER TABLE public."AuditLog" DISABLE TRIGGER audit_log_no_change;
DELETE FROM public."AuditLog" WHERE actor_user_id IN (SELECT user_id FROM fixture_users);
ALTER TABLE public."AuditLog" ENABLE TRIGGER audit_log_no_change;
DELETE FROM public."ReferenceMigrationReport"
WHERE migration = '051_reference_backfill'
  AND (
    (kind = 'activity_term' AND split_part(source, ' (', 1) IN (SELECT activity_id FROM fixture_activities))
    OR (kind = 'student_program' AND source IN (SELECT user_id FROM fixture_users))
    OR (kind = 'student_program' AND source = '1 other student(s)'
        AND 'INITIAL-STUDENT' IN (SELECT user_id FROM fixture_users))
    OR (kind = 'location' AND source IN (
      'HCMUS Nguyễn Văn Cừ Campus, workshop room A01',
      'HCMUS workshop room A01',
      'Room A01, HCMUS Nguyễn Văn Cừ Campus, 227 Nguyễn Văn Cừ',
      'Room B02, HCMUS Linh Trung Campus, Khu đô thị ĐHQG-HCM'
    ))
  );

-- These rooms and buildings were inferred from rehearsal session locations.
CREATE TEMP TABLE fixture_buildings ON COMMIT DROP AS
SELECT b.building_id, b.code
FROM public."Building" b JOIN public."Campus" c USING (campus_id)
WHERE b.version = 1 AND (c.code, b.code, b.name_en) IN (
  ('NVC', 'A', 'Building A'), ('LT', 'B', 'Building B')
);

DELETE FROM public."Room" r USING fixture_buildings b
WHERE r.building_id = b.building_id AND r.version = 1
  AND (b.code, r.code, r.name_en) IN (('A', 'A01', 'Room A01'), ('B', 'B02', 'Room B02'));

DELETE FROM public."Building" b
WHERE b.building_id IN (SELECT building_id FROM fixture_buildings)
  AND NOT EXISTS (SELECT 1 FROM public."Room" r WHERE r.building_id = b.building_id);

DELETE FROM public."RefreshToken" WHERE user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."OrganizationMember" WHERE user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."UserRole" WHERE user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."Student" WHERE user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."Manager" WHERE user_id IN (SELECT user_id FROM fixture_users);
DELETE FROM public."Administrator" WHERE user_id IN (SELECT user_id FROM fixture_users);

-- Preserve surviving role assignments if their original grantor is removed.
ALTER TABLE public."UserRole"
  ALTER COLUMN granted_by_user_id DROP NOT NULL,
  DROP CONSTRAINT "UserRole_granted_by_user_id_fkey",
  ADD CONSTRAINT "UserRole_granted_by_user_id_fkey"
    FOREIGN KEY (granted_by_user_id) REFERENCES public."User"(user_id) ON DELETE SET NULL;

DELETE FROM public."User" WHERE user_id IN (SELECT user_id FROM fixture_users);

COMMIT;
