-- Run after the deploy baseline, Activity Registration migration, and legacy Discovery migration.
-- This exercises migration 032 against populated legacy values and then reruns it.
\set ON_ERROR_STOP on

DELETE FROM "ActivityEligibleYear" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "ActivitySchedule" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "Activity" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "User" WHERE user_id='activity-migration-fixture';
DELETE FROM "Semester" WHERE semester_id=9901;
DELETE FROM "Organization" WHERE name='Activity migration regression fixture';

INSERT INTO "Organization" (name,type) VALUES ('Activity migration regression fixture','club') RETURNING organization_id \gset
INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at)
VALUES (9901,'2026/1','2026-09-01','2027-01-15');
INSERT INTO "User" (user_id,email,password_hash,full_name)
VALUES ('activity-migration-fixture','activity-migration-fixture@example.invalid','fixture-hash','Migration Fixture');

ALTER TABLE "ActivitySchedule" ALTER COLUMN location DROP NOT NULL;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_from INT, ADD COLUMN IF NOT EXISTS eligible_year_through INT, ADD COLUMN IF NOT EXISTS min_sessions_required INT;
ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_discovery_topic_check;
ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_topic_check;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS format TEXT, ADD COLUMN IF NOT EXISTS campus TEXT, ADD COLUMN IF NOT EXISTS room TEXT, ADD COLUMN IF NOT EXISTS online_access_url TEXT;
INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id)
VALUES ('ACT_MIGRATION_FIXTURE',:organization_id,'Migration fixture',4,9901,12,now()-interval '1 day',now()+interval '7 days','published','activity-migration-fixture');
UPDATE "Activity" SET topic='A',eligible_year_from=2023,eligible_year_through=2025,min_sessions_required=2
WHERE activity_id='ACT_MIGRATION_FIXTURE';
INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location,format,campus,room,online_access_url,capacity)
VALUES ('ACT_MIGRATION_FIXTURE',now()+interval '8 days',now()+interval '8 days 2 hours',NULL,'hybrid','Linh Trung','B201','https://example.invalid/meeting',NULL);

\ir ../migrations/20261202103200_activity_discovery_group11_alignment.sql
\ir ../migrations/20261202103300_activity_eligible_year_runtime_access.sql
\ir ../migrations/20261202103200_activity_discovery_group11_alignment.sql

DO $$
DECLARE a RECORD; years INT[]; legacy_count INT;
BEGIN
  SELECT topic,min_attended_sessions,scoring_semester_id,semester_id INTO a
    FROM "Activity" WHERE activity_id='ACT_MIGRATION_FIXTURE';
  SELECT array_agg(enrollment_year ORDER BY enrollment_year) INTO years
    FROM "ActivityEligibleYear" WHERE activity_id='ACT_MIGRATION_FIXTURE';
  IF a.topic <> 'a' OR a.min_attended_sessions <> 2 OR years <> ARRAY[2023,2024,2025] OR a.scoring_semester_id <> a.semester_id THEN
    RAISE EXCEPTION 'Activity legacy values were not preserved: %, %, %, %',a.topic,a.min_attended_sessions,years,a.scoring_semester_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "ActivitySchedule" WHERE activity_id='ACT_MIGRATION_FIXTURE' AND access_mode='hybrid' AND access_link='https://example.invalid/meeting' AND location='Linh Trung, B201') THEN
    RAISE EXCEPTION 'Legacy schedule access/location values were not preserved';
  END IF;
  SELECT count(*) INTO legacy_count FROM information_schema.columns
    WHERE table_schema='public' AND ((table_name='Activity' AND column_name IN ('eligible_year_from','eligible_year_through','min_sessions_required')) OR (table_name='ActivitySchedule' AND column_name IN ('format','campus','room','online_access_url')));
  IF legacy_count <> 0 THEN RAISE EXCEPTION 'Legacy duplicate columns remain: %',legacy_count; END IF;
  IF NOT has_table_privilege('app_runtime','public."ActivityEligibleYear"','SELECT') THEN RAISE EXCEPTION 'app_runtime lacks ActivityEligibleYear SELECT'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public."ActivityEligibleYear"'::regclass) THEN RAISE EXCEPTION 'RLS is not enabled for ActivityEligibleYear'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ActivityEligibleYear' AND policyname='app_runtime_full_access') THEN RAISE EXCEPTION 'app_runtime RLS policy is missing'; END IF;
END $$;

UPDATE "Activity" SET capacity=NULL WHERE activity_id='ACT_MIGRATION_FIXTURE';
DO $$ BEGIN
  IF (SELECT capacity FROM "Activity" WHERE activity_id='ACT_MIGRATION_FIXTURE') IS NOT NULL THEN RAISE EXCEPTION 'Unlimited capacity was rejected'; END IF;
END $$;

DELETE FROM "ActivityEligibleYear" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "ActivitySchedule" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "Activity" WHERE activity_id='ACT_MIGRATION_FIXTURE';
DELETE FROM "User" WHERE user_id='activity-migration-fixture';
DELETE FROM "Semester" WHERE semester_id=9901;
DELETE FROM "Organization" WHERE organization_id=:organization_id;
