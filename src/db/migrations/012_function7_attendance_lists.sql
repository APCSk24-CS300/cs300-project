BEGIN;

CREATE TABLE IF NOT EXISTS "AttendanceList" (
    schedule_id bigint PRIMARY KEY,
    activity_id text NOT NULL,
    is_saved boolean NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    UNIQUE (schedule_id, activity_id),
    FOREIGN KEY (schedule_id, activity_id) REFERENCES "ActivitySchedule" (schedule_id, activity_id)
);

CREATE TABLE IF NOT EXISTS "AttendanceListMember" (
    schedule_id bigint NOT NULL,
    activity_id text NOT NULL,
    registration_id bigint NOT NULL,
    student_id text NOT NULL,
    PRIMARY KEY (schedule_id, registration_id),
    UNIQUE (schedule_id, student_id),
    FOREIGN KEY (schedule_id, activity_id) REFERENCES "AttendanceList" (schedule_id, activity_id),
    FOREIGN KEY (registration_id, activity_id) REFERENCES "Registration" (registration_id, activity_id),
    FOREIGN KEY (registration_id, student_id) REFERENCES "Registration" (registration_id, user_id)
);

ALTER TABLE "ImportSession" DROP CONSTRAINT IF EXISTS import_session_resource_check;
ALTER TABLE "ImportSession" ADD CONSTRAINT import_session_resource_check
    CHECK (resource IN ('users', 'user-role', 'score-criteria', 'activity-categories', 'activities',
                        'attendance', 'attendance-list', 'non-activity-scores'));

CREATE INDEX IF NOT EXISTS function7_attendance_completion_audit
    ON "AuditLog" (entity_id)
    WHERE entity_type = 'Activity' AND action = 'activity.transition'
      AND before_values->>'status' = 'ongoing' AND after_values->>'status' = 'completed';

CREATE INDEX IF NOT EXISTS function7_attendance_list_history
    ON "AuditLog" (entity_id, occurred_at DESC, audit_id DESC)
    WHERE entity_type = 'AttendanceList' AND action = 'attendance.list.change';

INSERT INTO schema_migrations (name) VALUES ('012_function7_attendance_lists') ON CONFLICT DO NOTHING;
COMMIT;
