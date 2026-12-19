-- Activity Discovery reconciliation with Functional Group 11's canonical Activity schema.
-- Apply after activity_schema.sql. Safe to rerun; legacy values are copied before legacy columns are removed.
BEGIN;

-- Activity Management normally creates this table first. Keep Discovery safe on installations
-- that received the earlier Discovery migration before Group 11's schema was available.
CREATE TABLE IF NOT EXISTS "ActivityEligibleYear" (
  activity_id TEXT NOT NULL REFERENCES "Activity"(activity_id),
  enrollment_year INT NOT NULL CHECK (enrollment_year > 0),
  PRIMARY KEY (activity_id,enrollment_year)
);

DO $$
DECLARE bad TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='Activity' AND column_name='eligible_year_from')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='Activity' AND column_name='eligible_year_through') THEN
    SELECT string_agg(activity_id, ', ') INTO bad FROM "Activity"
      WHERE (eligible_year_from IS NULL) <> (eligible_year_through IS NULL);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'Cannot convert open-ended legacy eligibility year ranges; resolve activities first: %', bad; END IF;
    SELECT string_agg(activity_id, ', ') INTO bad FROM "Activity"
      WHERE eligible_year_from IS NOT NULL AND (eligible_year_from < 1 OR eligible_year_through < eligible_year_from OR eligible_year_through - eligible_year_from > 100);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'Invalid or excessively large legacy eligibility ranges; resolve activities first: %', bad; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='Activity' AND column_name='min_sessions_required')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='Activity' AND column_name='min_attended_sessions') THEN
    SELECT string_agg(activity_id, ', ') INTO bad FROM "Activity"
      WHERE min_sessions_required IS NOT NULL AND min_attended_sessions IS NOT NULL AND min_sessions_required <> min_attended_sessions;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'Conflicting minimum attendance values; resolve activities first: %', bad; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ActivitySchedule' AND column_name='format')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ActivitySchedule' AND column_name='access_mode') THEN
    SELECT string_agg(schedule_id::text, ', ') INTO bad FROM "ActivitySchedule"
      WHERE format IS NOT NULL AND access_mode IS NOT NULL AND access_mode <> 'offline' AND format <> access_mode;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'Conflicting schedule access modes; resolve sessions first: %', bad; END IF;
  END IF;
END $$;

ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'neither';
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_from INT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_through INT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS min_sessions_required INT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS min_attended_sessions INT;
ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_discovery_topic_check;
ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_topic_check;
UPDATE "Activity" SET topic=lower(topic) WHERE topic IN ('A','B');
UPDATE "Activity" SET min_attended_sessions=min_sessions_required WHERE min_attended_sessions IS NULL AND min_sessions_required IS NOT NULL;
DO $$ DECLARE r RECORD; y INT; BEGIN
  FOR r IN SELECT activity_id,eligible_year_from,eligible_year_through FROM "Activity" WHERE eligible_year_from IS NOT NULL LOOP
    FOR y IN r.eligible_year_from..r.eligible_year_through LOOP
      INSERT INTO "ActivityEligibleYear"(activity_id,enrollment_year) VALUES (r.activity_id,y) ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;
END $$;
ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS activity_discovery_year_check;
ALTER TABLE "Activity" DROP COLUMN IF EXISTS eligible_year_from;
ALTER TABLE "Activity" DROP COLUMN IF EXISTS eligible_year_through;
ALTER TABLE "Activity" DROP COLUMN IF EXISTS min_sessions_required;
ALTER TABLE "Activity" ADD CONSTRAINT activity_topic_check CHECK (topic IN ('a','b','neither'));
ALTER TABLE "Activity" ALTER COLUMN capacity DROP NOT NULL;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS second_semester_id INT NULL REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS scoring_semester_id INT NULL REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS cancellation_deadline TIMESTAMPTZ NULL;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE "Activity" SET scoring_semester_id=semester_id WHERE scoring_semester_id IS NULL;

ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'offline';
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_link TEXT NULL;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS campus TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS room TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS online_access_url TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS format TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS capacity INT NULL;
UPDATE "ActivitySchedule" SET access_mode=CASE WHEN access_mode='offline' AND format IN ('online','hybrid') THEN format ELSE COALESCE(access_mode,format,'offline') END, access_link=COALESCE(access_link,online_access_url),
  location=COALESCE(NULLIF(btrim(location),''),NULLIF(concat_ws(', ',NULLIF(btrim(campus),''),NULLIF(btrim(room),'')),''));
ALTER TABLE "ActivitySchedule" ALTER COLUMN location DROP NOT NULL;
ALTER TABLE "ActivitySchedule" DROP CONSTRAINT IF EXISTS activity_discovery_session_access_check;
ALTER TABLE "ActivitySchedule" DROP COLUMN IF EXISTS format;
ALTER TABLE "ActivitySchedule" DROP COLUMN IF EXISTS campus;
ALTER TABLE "ActivitySchedule" DROP COLUMN IF EXISTS room;
ALTER TABLE "ActivitySchedule" DROP COLUMN IF EXISTS online_access_url;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='activity_schedule_access_mode_check') THEN
    ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_access_mode_check CHECK (access_mode IN ('online','offline','hybrid'));
  END IF;
END $$;

INSERT INTO "Permission" (permission_id,code,description) VALUES (920,'activity.discovery.read','Discover published activities') ON CONFLICT (permission_id) DO UPDATE SET code=EXCLUDED.code,description=EXCLUDED.description;
INSERT INTO "RolePermission" (role_id,permission_id) SELECT r.role_id,p.permission_id FROM "Role" r CROSS JOIN "Permission" p WHERE r.code IN ('student','manager') AND p.code='activity.discovery.read' ON CONFLICT DO NOTHING;
COMMIT;
