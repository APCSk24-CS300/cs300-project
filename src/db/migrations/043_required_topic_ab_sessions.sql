-- Migration 043: Mark all scheduled sessions of Topic A/B civic-orientation activities as mandatory.
-- Per HCMUS training score policy (Decision 1028/QĐ-KHTN-CTSV, handbook pp. 134-135, rule 6.4),
-- Topic A and Topic B civic orientation activities are required; non-completion triggers a
-- Category 6 deduction (-20 points incomplete attendance, -10 points missing/failed assessment).
-- Safe to run more than once.

BEGIN;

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

INSERT INTO schema_migrations (name)
VALUES ('043_required_topic_ab_sessions')
ON CONFLICT (name) DO NOTHING;

COMMIT;
