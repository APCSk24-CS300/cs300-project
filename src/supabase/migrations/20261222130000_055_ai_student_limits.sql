-- Mirror of db/migrations/055_ai_student_limits.sql for hosted databases (specs/003 FR-018): student usage bars default
-- to 200,000 units per 5 hours and 1,000,000 per week. Only rows that still hold the old defaults change.
DO $ai_student_limits$
BEGIN
  IF to_regclass('public."SystemSetting"') IS NULL THEN RETURN; END IF;
  UPDATE public."SystemSetting" SET setting_value = '200000'
   WHERE setting_key = 'ai.limit.5h.student' AND setting_value = '40000';
  UPDATE public."SystemSetting" SET setting_value = '1000000'
   WHERE setting_key = 'ai.limit.week.student' AND setting_value = '200000';
END
$ai_student_limits$;
