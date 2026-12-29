-- 052: AI flag review (specs/003 FR-032, FR-033; design 7.1, 7.3).
-- AiFlag keeps the redacted turns sent with a flagged question, and the backend (app_runtime) may
-- read the review queue, record a review and delete expired flags. ai_gateway keeps INSERT only.
-- Idempotent: ai_schema.sql already adds the column on fresh installs. A database without the
-- AI schema records the migration and changes nothing.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $ai_flag_history$
BEGIN
  IF to_regclass('public."AiFlag"') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE public."AiFlag" ADD COLUMN IF NOT EXISTS redacted_history JSONB;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."AiFlag"'::regclass
      AND conname = 'ai_flag_history_shape') THEN
    -- At most 20 turns of { role, text }, the same limit as the chat request (contracts/ai-chat-api.md).
    ALTER TABLE public."AiFlag" ADD CONSTRAINT ai_flag_history_shape
      CHECK (redacted_history IS NULL OR (jsonb_typeof(redacted_history) = 'array'
        AND jsonb_array_length(redacted_history) <= 20));
  END IF;
  IF to_regrole('app_runtime') IS NOT NULL THEN
    GRANT SELECT, DELETE ON public."AiFlag" TO app_runtime;
    GRANT UPDATE (status, reviewed_by_user_id, reviewed_at, review_note) ON public."AiFlag" TO app_runtime;
    GRANT SELECT ON public."AiRequestLog", public."AiToolCall" TO app_runtime;
  END IF;
END
$ai_flag_history$;
INSERT INTO public.schema_migrations(name) VALUES ('052_ai_flag_history') ON CONFLICT (name) DO NOTHING;
COMMIT;
