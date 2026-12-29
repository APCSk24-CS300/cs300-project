-- Migration 044: Restore Topic A/B classifications for the 8 documented policy activities
-- (policy-activities.json; stored with or without the MOCK- prefix) and mark all their
-- scheduled sessions as mandatory.
-- Safe to run more than once.

BEGIN;

DO $migration$
BEGIN
    IF to_regclass('public."Activity"') IS NOT NULL THEN
        UPDATE public."Activity"
        SET topic = 'a'
        WHERE activity_id IN (
            'a_orientation_2026', 'MOCK-a_orientation_2026',
            'labor_law_2026', 'MOCK-labor_law_2026'
        )
          AND topic <> 'a';

        UPDATE public."Activity"
        SET topic = 'b'
        WHERE activity_id IN (
            'academic_communication_2026', 'MOCK-academic_communication_2026',
            'psychology_workshop_2026', 'MOCK-psychology_workshop_2026',
            'fire_safety_2026', 'MOCK-fire_safety_2026',
            'first_aid_2026', 'MOCK-first_aid_2026',
            'zero_plus_2026', 'MOCK-zero_plus_2026',
            'unlock_rules_2026', 'MOCK-unlock_rules_2026'
        )
          AND topic <> 'b';
    END IF;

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
VALUES ('044_set_policy_topic_ab_mandatory')
ON CONFLICT (name) DO NOTHING;

COMMIT;
