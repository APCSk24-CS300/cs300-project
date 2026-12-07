-- Run after migrations as the database owner. Read-only: verifies the real AI role
-- can execute the activity-search exclusion, including on an empty registration set.
BEGIN READ ONLY;
SET LOCAL ROLE ai_gateway;

SELECT activity_id FROM public.ai_activity_public_v a
WHERE NOT EXISTS (
    SELECT 1 FROM public.ai_my_registration_v m
    WHERE m.user_id = 'DEMO-STUDENT' AND m.activity_id = a.activity_id
      AND m.status IN ('pending_approval', 'confirmed', 'waitlisted')
)
LIMIT 1;

ROLLBACK;
