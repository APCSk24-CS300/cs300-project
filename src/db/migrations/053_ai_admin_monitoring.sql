-- 053: AI administration (specs/003 FR-025 to FR-027; design 7.4; contracts/ai-admin-api.md, Settings and limits).
-- The backend (app_runtime) changes the ai.* settings and per-user limits for administrators and records the monthly
-- budget alert, reads the usage bars, and can lift a user's pause: pause_cleared_at makes earlier flags stop counting.
-- Idempotent: ai_schema.sql already adds the column on fresh installs. A database without the AI schema records the
-- migration and changes nothing.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $ai_admin_monitoring$
BEGIN
  IF to_regclass('public."AiUserQuota"') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE public."AiUserQuota" ADD COLUMN IF NOT EXISTS pause_cleared_at TIMESTAMPTZ;
  IF to_regrole('app_runtime') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE ON public."AiUserQuota" TO app_runtime;
    GRANT SELECT ON public."AiUsageWindow" TO app_runtime;
    GRANT INSERT, UPDATE ON public."SystemSetting" TO app_runtime;
  END IF;
  IF to_regrole('ai_gateway') IS NOT NULL THEN
    -- ai_gateway reads the new column with the rest of the row (it already has SELECT on the table).
    GRANT SELECT ON public."AiUserQuota" TO ai_gateway;
  END IF;
END
$ai_admin_monitoring$;
INSERT INTO public.schema_migrations(name) VALUES ('053_ai_admin_monitoring') ON CONFLICT (name) DO NOTHING;
COMMIT;
