BEGIN;

CREATE TABLE IF NOT EXISTS "VerificationNotice" (
    activity_id text NOT NULL REFERENCES "Activity" (activity_id),
    completion_audit_id bigint NOT NULL REFERENCES "AuditLog" (audit_id),
    kind text NOT NULL CHECK (kind IN ('reminder', 'overdue')),
    recipient_user_id text NOT NULL REFERENCES "User" (user_id),
    due_at timestamptz NOT NULL,
    notification_id bigint NOT NULL UNIQUE REFERENCES "Notification" (notification_id),
    PRIMARY KEY (completion_audit_id, kind)
);

CREATE INDEX IF NOT EXISTS verification_notice_due_idx ON "VerificationNotice" (due_at, activity_id);

INSERT INTO schema_migrations (name) VALUES ('016_function7_verification_notices') ON CONFLICT DO NOTHING;
COMMIT;
