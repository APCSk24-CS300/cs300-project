-- The hosted API owns preference checks and updates under app_runtime.
-- NotificationPreference was created after the initial runtime grants.
BEGIN;

GRANT SELECT, INSERT, UPDATE ON TABLE public."NotificationPreference" TO app_runtime;

ALTER TABLE public."NotificationPreference" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_notification_preferences ON public."NotificationPreference";
CREATE POLICY app_runtime_notification_preferences
    ON public."NotificationPreference"
    FOR ALL TO app_runtime
    USING (true)
    WITH CHECK (true);

COMMIT;
