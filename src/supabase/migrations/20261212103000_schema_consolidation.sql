-- Migration 026: Schema consolidation (hub, registration, activity discovery) into baseline schema.
-- Safe to run on both newly initialized consolidated databases and existing Supabase databases.

BEGIN;

-- 1. Activity columns and constraints
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS second_semester_id INT REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS scoring_semester_id INT REFERENCES "Semester"(semester_id);
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'neither';
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS cancellation_deadline TIMESTAMPTZ;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS min_attended_sessions INT;
ALTER TABLE "Activity" ALTER COLUMN capacity DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_topic_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_topic_check
            CHECK (topic IN ('a', 'b', 'neither'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_min_attended_check') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_min_attended_check
            CHECK (min_attended_sessions IS NULL OR min_attended_sessions >= 1);
    END IF;
END $$;

-- 2. ActivitySchedule columns and constraints
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'offline';
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS access_link TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS capacity INT;
ALTER TABLE "ActivitySchedule" ALTER COLUMN location DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_schedule_access_mode_check') THEN
        ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_access_mode_check
            CHECK (access_mode IN ('online', 'offline', 'hybrid'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_schedule_capacity_positive') THEN
        ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_capacity_positive
            CHECK (capacity IS NULL OR capacity > 0);
    END IF;
END $$;

-- 3. ActivityEligibleYear & RegistrationSession tables, indexes, and sequence
CREATE TABLE IF NOT EXISTS "ActivityEligibleYear" (
    activity_id TEXT NOT NULL REFERENCES "Activity"(activity_id),
    enrollment_year INT NOT NULL CHECK (enrollment_year > 0),
    PRIMARY KEY (activity_id, enrollment_year)
);

CREATE TABLE IF NOT EXISTS "RegistrationSession" (
    registration_id BIGINT NOT NULL,
    activity_id TEXT NOT NULL,
    schedule_id BIGINT NOT NULL,
    PRIMARY KEY (registration_id, schedule_id),
    FOREIGN KEY (registration_id, activity_id)
        REFERENCES "Registration"(registration_id, activity_id) ON DELETE CASCADE,
    FOREIGN KEY (schedule_id, activity_id)
        REFERENCES "ActivitySchedule"(schedule_id, activity_id)
);

CREATE INDEX IF NOT EXISTS registration_session_schedule ON "RegistrationSession" (schedule_id);
CREATE INDEX IF NOT EXISTS registration_activity_status ON "Registration" (activity_id, status);
CREATE INDEX IF NOT EXISTS registration_user ON "Registration" (user_id);

CREATE SEQUENCE IF NOT EXISTS registration_queue_seq;
SELECT setval('registration_queue_seq',
              GREATEST((SELECT COALESCE(MAX(queue_sequence), 0) FROM "Registration"),
                       (SELECT last_value FROM registration_queue_seq)),
              true);

-- 4. ServiceLink columns, constraints, and indexes
ALTER TABLE "ServiceLink" ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_link_url_http') THEN
        ALTER TABLE "ServiceLink" ADD CONSTRAINT service_link_url_http
            CHECK (url ~* '^https?://' AND length(url) <= 2048);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_link_name_length') THEN
        ALTER TABLE "ServiceLink" ADD CONSTRAINT service_link_name_length
            CHECK (length(btrim(name)) <= 100);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_link_description_length') THEN
        ALTER TABLE "ServiceLink" ADD CONSTRAINT service_link_description_length
            CHECK (description IS NULL OR length(description) <= 500);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_link_display_order_range') THEN
        ALTER TABLE "ServiceLink" ADD CONSTRAINT service_link_display_order_range
            CHECK (display_order BETWEEN 0 AND 9999);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_link_version_positive') THEN
        ALTER TABLE "ServiceLink" ADD CONSTRAINT service_link_version_positive
            CHECK (version >= 1);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS service_link_name_ci ON "ServiceLink" (lower(btrim(name)));
CREATE INDEX IF NOT EXISTS service_link_active_order ON "ServiceLink" (is_active, display_order, lower(name));

-- 5. Permissions (only insert if code is missing, preserving existing IDs on upgraded databases)
INSERT INTO "Permission" (permission_id, code, description)
VALUES
    (11,  'activity.discovery.read', 'Discover published activities'),
    (910, 'hub.services.read',       'View the University Services Hub'),
    (911, 'hub.services.manage',     'Add, edit, deactivate and reactivate university service links')
ON CONFLICT (code) DO NOTHING;

-- 6. Record migration in schema_migrations if present
DO $$
BEGIN
    IF to_regclass('public.schema_migrations') IS NOT NULL THEN
        INSERT INTO schema_migrations (name) VALUES ('026_schema_consolidation')
        ON CONFLICT (name) DO NOTHING;
    END IF;
END $$;

COMMIT;
