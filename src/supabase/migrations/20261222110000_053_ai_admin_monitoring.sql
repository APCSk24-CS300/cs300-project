-- 053: AI administration (specs/003 FR-025 to FR-027).
-- Hosted companion of db/migrations/053_ai_admin_monitoring.sql: the AI tables have RLS here, so the app_runtime
-- grants come with matching policies. SystemSetting already has app_runtime_full_access.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

ALTER TABLE public."AiUserQuota" ADD COLUMN IF NOT EXISTS pause_cleared_at TIMESTAMPTZ;

GRANT SELECT, INSERT, UPDATE ON public."AiUserQuota" TO app_runtime;
GRANT SELECT ON public."AiUsageWindow" TO app_runtime;

DROP POLICY IF EXISTS app_runtime_manage_user_quota ON public."AiUserQuota";
DROP POLICY IF EXISTS app_runtime_read_usage_windows ON public."AiUsageWindow";
CREATE POLICY app_runtime_manage_user_quota ON public."AiUserQuota" FOR ALL TO app_runtime USING (true) WITH CHECK (true);
CREATE POLICY app_runtime_read_usage_windows ON public."AiUsageWindow" FOR SELECT TO app_runtime USING (true);

COMMIT;
