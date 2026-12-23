-- 052: AI flag review (specs/003 FR-032, FR-033; design 7.1, 7.3).
-- Hosted companion of db/migrations/052_ai_flag_history.sql: the AI tables have RLS here, so the
-- app_runtime grants come with matching policies. ai_gateway keeps INSERT only on AiFlag.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

ALTER TABLE public."AiFlag" ADD COLUMN IF NOT EXISTS redacted_history JSONB;
DO $shape$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."AiFlag"'::regclass
      AND conname = 'ai_flag_history_shape') THEN
    ALTER TABLE public."AiFlag" ADD CONSTRAINT ai_flag_history_shape
      CHECK (redacted_history IS NULL OR (jsonb_typeof(redacted_history) = 'array'
        AND jsonb_array_length(redacted_history) <= 20));
  END IF;
END
$shape$;

GRANT SELECT, DELETE ON public."AiFlag" TO app_runtime;
GRANT UPDATE (status, reviewed_by_user_id, reviewed_at, review_note) ON public."AiFlag" TO app_runtime;
GRANT SELECT ON public."AiRequestLog", public."AiToolCall" TO app_runtime;

DROP POLICY IF EXISTS app_runtime_read_flags ON public."AiFlag";
DROP POLICY IF EXISTS app_runtime_review_flags ON public."AiFlag";
DROP POLICY IF EXISTS app_runtime_delete_flags ON public."AiFlag";
DROP POLICY IF EXISTS app_runtime_read_request_log ON public."AiRequestLog";
DROP POLICY IF EXISTS app_runtime_read_tool_calls ON public."AiToolCall";
CREATE POLICY app_runtime_read_flags ON public."AiFlag" FOR SELECT TO app_runtime USING (true);
-- Only an open flag can be reviewed; the table's own checks keep the reviewer fields consistent.
CREATE POLICY app_runtime_review_flags ON public."AiFlag" FOR UPDATE TO app_runtime
  USING (status = 'open') WITH CHECK (status <> 'open');
CREATE POLICY app_runtime_delete_flags ON public."AiFlag" FOR DELETE TO app_runtime USING (expires_at < now());
CREATE POLICY app_runtime_read_request_log ON public."AiRequestLog" FOR SELECT TO app_runtime USING (true);
CREATE POLICY app_runtime_read_tool_calls ON public."AiToolCall" FOR SELECT TO app_runtime USING (true);

COMMIT;
