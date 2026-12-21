-- Mirror of src/db/migrations/043_required_topic_ab_sessions.sql
-- Mark all scheduled sessions of Topic A/B civic-orientation activities as mandatory.
-- Safe to run more than once.

DO $migration$
BEGIN
    IF to_regclass('public."ActivitySchedule"') IS NOT NULL
       AND to_regclass('public."Activity"') IS NOT NULL
       AND EXISTS (
           SELECT 1
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'ActivitySchedule'
             AND column_name = 'is_mandatory'
       ) THEN
        UPDATE public."ActivitySchedule" s
        SET is_mandatory = true
        FROM public."Activity" a
        WHERE a.activity_id = s.activity_id
          AND a.topic IN ('a', 'b')
          AND COALESCE(s.is_mandatory, false) = false;
    END IF;
END $migration$;
