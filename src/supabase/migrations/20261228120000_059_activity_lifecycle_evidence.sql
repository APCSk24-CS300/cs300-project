BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Keep legacy unknown cancellations unknown. Only self-cancellation may carry a time without a decider.
DO $registration$
DECLARE paired name;
BEGIN
 SELECT conname INTO STRICT paired FROM pg_constraint
 WHERE conrelid='public."Registration"'::regclass AND contype='c'
 AND pg_get_expr(conbin,conrelid) LIKE '%(decided_at IS NULL) = (decided_by_user_id IS NULL)%';
 EXECUTE format('ALTER TABLE public."Registration" DROP CONSTRAINT %I', paired);
END $registration$;
ALTER TABLE public."Registration" ADD CONSTRAINT registration_decision_actor CHECK (
 (decided_at IS NULL) = (decided_by_user_id IS NULL)
 OR (status='cancelled' AND decided_by_user_id IS NULL AND isfinite(decided_at)));

-- A system transition has no human principal. All other audit entries still require one.
ALTER TABLE public."AuditLog" ALTER COLUMN actor_user_id DROP NOT NULL,
 ADD CONSTRAINT activity_clock_actor CHECK (actor_user_id IS NOT NULL OR (
 entity_type='Activity' AND action='activity.transition' AND
 (after_values->>'producer'='activity_clock' AND
 (before_values->>'status',after_values->>'status') IN (('published','ongoing'),('ongoing','completed'))) IS TRUE));

-- Extend only the published projection. Expose localized display labels, never private policy documents.
CREATE OR REPLACE VIEW public.activity_published_points_v WITH (security_invoker = false) AS
SELECT b.activity_id, s.base_points::numeric AS base_points, b.criterion_id::text AS criterion_id, cr.name::text AS criterion_name,
 r.section_key AS section_code, sec.category::text AS category_code,
 section_text.item->'vi'->>'label' AS section_vi, section_text.item->'en'->>'label' AS section_en,
 category_text.item->'vi'->>'label' AS category_vi, category_text.item->'en'->>'label' AS category_en
FROM public."ActivityTrainingPolicy" b
JOIN public."ActivityScore" s ON s.activity_id=b.activity_id AND s.policy_version_id=b.policy_version_id
JOIN public."ScoreCriterion" cr ON cr.criterion_id=b.criterion_id
JOIN public."TrainingPolicyRule" r ON r.policy_key=b.policy_key AND r.rule_key=b.base_rule_key
JOIN public."TrainingPolicySection" sec ON sec.policy_key=r.policy_key AND sec.section_key=r.section_key
JOIN public."TrainingPolicy" p ON p.policy_key=r.policy_key
LEFT JOIN LATERAL jsonb_array_elements(p.definition->'localization') section_text(item)
 ON section_text.item->>'kind'='section' AND section_text.item->>'key'=r.section_key
LEFT JOIN LATERAL jsonb_array_elements(p.definition->'localization') category_text(item)
 ON category_text.item->>'kind'='category' AND category_text.item->>'key'=sec.category::text
WHERE b.mode='required_numeric_base';

INSERT INTO public.schema_migrations(name) VALUES ('059_activity_lifecycle_evidence');
COMMIT;
