-- Migration 041: the AI policy knowledge follows the handbook training policy (hcmus-1028-2020-handbook-v1).
-- ai_training_section_v (migration 012) read the older policy's "TrainingPolicySectionText", which has no text for the
-- handbook policy, so search_policy and the manager section suggester still described the old sections and caps.
-- It now lists the sections of every policy with display text in "TrainingPolicyLocalizedText" (migration 038), which
-- is the handbook policy only:
--   title, summary     the English section label and description
--   keywords           the Vietnamese section label and description, so Vietnamese questions match too
--   rules              each rule's English description, points and unit ("Per activity" → "activity")
--   category_title     the English category label (new, appended last)
-- Earlier columns keep their names and types, so CREATE OR REPLACE keeps the owner and the ai_gateway grant. The view
-- runs with its owner's rights; ai_gateway still has no access to the policy or text tables themselves.
-- Re-run the knowledge index (src/server/src/ai/knowledge/runIndex.ts) afterwards: it embeds the handbook sections
-- and deactivates the old policy's chunks.
-- The AI schema is optional in local PostgreSQL: nothing is changed when ai_training_section_v does not exist.
-- Run after migrations 012, 037 and 038. Safe to run more than once.

BEGIN;
SET LOCAL search_path = pg_catalog, public;

DO $migration$
BEGIN
  IF to_regclass('public.ai_training_section_v') IS NOT NULL THEN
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

INSERT INTO schema_migrations (name) VALUES ('041_ai_handbook_policy_knowledge') ON CONFLICT (name) DO NOTHING;

COMMIT;
