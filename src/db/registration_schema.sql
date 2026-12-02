-- Activity Registration, UC-10..UC-14 (src/specs/006-activity-registration/data-model.md).
-- Run after schema.sql and seed.sql, connected to myHCMUS:
--   psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/registration_schema.sql
-- Safe to run more than once. Only adds columns (nullable or with defaults), one table, one sequence and
-- indexes; existing rows keep their values.

BEGIN;

-- BR-REG-18: the waiting list is off until the Activity Manager enables it.
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE;
-- BR-REG-19: NULL means the default, 72 hours before the first session starts.
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS cancellation_deadline TIMESTAMPTZ;
-- BR-ACT-14 / BR-REG-21: minimum sessions for training-score credit (NULL = no minimum).
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS min_sessions_required INT;
-- BR-REG-24: optional per-session capacity (NULL = only the activity capacity applies).
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS capacity INT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_min_sessions_positive') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT activity_min_sessions_positive
            CHECK (min_sessions_required IS NULL OR min_sessions_required >= 1);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_schedule_capacity_positive') THEN
        ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_schedule_capacity_positive
            CHECK (capacity IS NULL OR capacity > 0);
    END IF;
END $$;

-- BR-REG-09: the sessions a registration selected. The composite keys guarantee that a selected session
-- belongs to the registration's activity. Rows go with their registration (leaving a waiting list deletes it).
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

-- BR-REG-07: strict FIFO arrival order for waiting-list entries ("Registration".queue_sequence is UNIQUE).
CREATE SEQUENCE IF NOT EXISTS registration_queue_seq;
SELECT setval('registration_queue_seq',
              GREATEST((SELECT COALESCE(MAX(queue_sequence), 0) FROM "Registration"),
                       (SELECT last_value FROM registration_queue_seq)),
              true);

-- Existing active registrations are linked to their activity's sessions (every seeded activity has one).
INSERT INTO "RegistrationSession" (registration_id, activity_id, schedule_id)
SELECT r.registration_id, r.activity_id, s.schedule_id
FROM "Registration" r
JOIN "ActivitySchedule" s ON s.activity_id = r.activity_id
WHERE r.status IN ('pending_approval', 'confirmed', 'waitlisted')
ON CONFLICT DO NOTHING;

COMMIT;
