-- 055: larger default usage bars for students (specs/003 FR-018). One question with lookups costs about 14,000 units,
-- so the old 40,000 per 5 hours allowed about 3. New defaults: 200,000 per 5 hours and 1,000,000 per week.
-- Only rows that still hold the old defaults change, so a value an administrator chose is kept. Per-user limits
-- ("AiUserQuota") and the manager and administrator limits are not touched. Safe to run more than once.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $ai_student_limits$
BEGIN
  IF to_regclass('public."SystemSetting"') IS NULL THEN RETURN; END IF;
  UPDATE public."SystemSetting" SET setting_value = '200000'
   WHERE setting_key = 'ai.limit.5h.student' AND setting_value = '40000';
  UPDATE public."SystemSetting" SET setting_value = '1000000'
   WHERE setting_key = 'ai.limit.week.student' AND setting_value = '200000';
END
$ai_student_limits$;
INSERT INTO public.schema_migrations (name) VALUES ('055_ai_student_limits') ON CONFLICT (name) DO NOTHING;
COMMIT;
