-- Mirror db/migrations/041_ai_handbook_policy_knowledge.sql for hosted databases.
-- Does nothing until the handbook policy text ("TrainingPolicyLocalizedText", numbered 038) is deployed there; the AI
-- keeps the older policy's text until then. Re-run this file after that, then re-run the knowledge index.
DO $migration$
BEGIN
  IF to_regclass('public.ai_training_section_v') IS NOT NULL AND to_regclass('public."TrainingPolicyLocalizedText"') IS NOT NULL THEN
    CREATE OR REPLACE VIEW public.ai_training_section_v AS
    SELECT s.policy_key, s.section_key, s.category, en.label AS title, en.description AS summary,
           concat_ws('. ', vi.label, vi.description) AS keywords,
           COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'rule_key', r.rule_key,
                        'description', COALESCE(ren.description, r.metadata->>'description'),
                        'points', r.metadata->'points',
                        'unit', CASE WHEN r.metadata->>'sourceFrequency' ~* '^per '
                                     THEN lower(substr(r.metadata->>'sourceFrequency', 5)) END)
                      ORDER BY r.rule_key)
                     FROM public."TrainingPolicyRule" r
                     LEFT JOIN public."TrainingPolicyLocalizedText" ren ON ren.policy_key = r.policy_key
                          AND ren.entity_kind = 'rule' AND ren.entity_key = r.rule_key AND ren.locale = 'en'
                     WHERE r.policy_key = s.policy_key AND r.section_key = s.section_key), '[]'::jsonb) AS rules,
           cen.label AS category_title
    FROM public."TrainingPolicySection" s
    JOIN public."TrainingPolicyLocalizedText" en ON en.policy_key = s.policy_key
         AND en.entity_kind = 'section' AND en.entity_key = s.section_key AND en.locale = 'en'
    LEFT JOIN public."TrainingPolicyLocalizedText" vi ON vi.policy_key = s.policy_key
         AND vi.entity_kind = 'section' AND vi.entity_key = s.section_key AND vi.locale = 'vi'
    LEFT JOIN public."TrainingPolicyLocalizedText" cen ON cen.policy_key = s.policy_key
         AND cen.entity_kind = 'category' AND cen.entity_key = s.category::text AND cen.locale = 'en';
  END IF;
END
$migration$;
