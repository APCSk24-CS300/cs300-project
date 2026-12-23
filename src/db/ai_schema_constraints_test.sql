-- specs/003 T006: every CHECK and foreign key of the AI tables (db/ai_schema.sql, migrations 052 and 053), and the
-- ai_gateway grants that keep the AI module away from other tables.
-- Run in a disposable database after the full local initialisation (db/docker-init/00-myhcmus.sh) with ON_ERROR_STOP=1:
--   psql -v ON_ERROR_STOP=1 -d myHCMUS -f db/ai_schema_constraints_test.sql
-- The transaction is rolled back, so it leaves no fixtures behind.
BEGIN;

CREATE FUNCTION pg_temp.expect_sqlstate(statement TEXT, expected TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
    actual TEXT;
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS actual = RETURNED_SQLSTATE;
        IF actual <> expected THEN
            RAISE EXCEPTION 'Expected SQLSTATE %, got % for %', expected, actual, statement;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'Expected SQLSTATE % but statement succeeded: %', expected, statement;
END $$;

CREATE FUNCTION pg_temp.expect(ok BOOLEAN, what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'Failed: %', what; END IF;
END $$;

-- Fixtures: one user who is an administrator and one request log row.
INSERT INTO "User" (user_id, email, password_hash, full_name, is_active)
VALUES ('ai-t006-admin', 'ai-t006-admin@example.invalid', 'fixture-hash', 'AI T006 Admin', TRUE);
INSERT INTO "Administrator" (user_id) VALUES ('ai-t006-admin');
INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms)
VALUES ('00000000-0000-4000-8000-000000000006', 'ai-t006-admin', 'administrator', 'unclassified', 'answered', 'v12', 10);

-- AiKnowledgeChunk
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('blog', 's', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', ' ', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', -1, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', 0, '  ', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', 0, 'x', ' ', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'everyone', 'official')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'rumour')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust, author_user_id)
    VALUES ('faq', 's', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official', 'nobody')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 's', 0, 'x', 'h', array_fill(0, ARRAY[3])::vector, 'public', 'official')$q$, '22000');
INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
VALUES ('faq', 't006', 0, 'x', 'h', array_fill(0, ARRAY[768])::vector, 'public', 'official');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiKnowledgeChunk" (source_type, source_id, chunk_index, content, content_hash, embedding, audience, trust)
    VALUES ('faq', 't006', 0, 'y', 'h2', array_fill(0, ARRAY[768])::vector, 'public', 'official')$q$, '23505');

-- AiRequestLog
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms)
    VALUES (gen_random_uuid(), ' ', 'student', 't', 'answered', 'v', 1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'ignored', 'v', 1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, input_tokens)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, output_tokens)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, classifier_tokens)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, embedding_tokens)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, units)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, cost_usd)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -0.01)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, llm_latency_ms)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, retrieval_ms)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, tool_rounds)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms, source_count)
    VALUES (gen_random_uuid(), 'u', 'student', 't', 'answered', 'v', 1, -1)$q$, '23514');
-- No foreign key on user_id: the log must never fail because of a user row.
INSERT INTO "AiRequestLog" (request_id, user_id, role, topic, outcome, prompt_version, latency_ms)
VALUES (gen_random_uuid(), 'not-a-user', 'unknown', 'unclassified', 'error', 'v12', 1);

-- AiToolCall
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiToolCall" (request_id, tool_name, arguments, allowed)
    VALUES (gen_random_uuid(), 'search_policy', '{}', TRUE)$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiToolCall" (request_id, tool_name, arguments, allowed)
    VALUES ('00000000-0000-4000-8000-000000000006', ' ', '{}', TRUE)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiToolCall" (request_id, tool_name, arguments, allowed, row_count)
    VALUES ('00000000-0000-4000-8000-000000000006', 't', '{}', TRUE, -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiToolCall" (request_id, tool_name, arguments, allowed, duration_ms)
    VALUES ('00000000-0000-4000-8000-000000000006', 't', '{}', TRUE, -1)$q$, '23514');

-- AiFlag
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at)
    VALUES (gen_random_uuid(), 'injection_attempt', 'low', now() + interval '30 days')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'rude', 'low', now() + interval '30 days')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'urgent', now() + interval '30 days')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, status, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', 'closed', now() + interval '30 days')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', now() - interval '1 day')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, status, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', 'false_positive', now() + interval '30 days')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, status, reviewed_at, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', 'false_positive', now(), now() + interval '30 days')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, status, reviewed_at, reviewed_by_user_id, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', 'false_positive', now(), 'nobody', now() + interval '30 days')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at, redacted_history)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', now() + interval '30 days', '{"role": "user"}')$q$, '23514');
SELECT pg_temp.expect_sqlstate(format($q$INSERT INTO "AiFlag" (request_id, category, severity, expires_at, redacted_history)
    VALUES ('00000000-0000-4000-8000-000000000006', 'sql_probe', 'high', now() + interval '30 days', %L)$q$,
    (SELECT jsonb_agg(jsonb_build_object('role', 'user', 'text', 'x')) FROM generate_series(1, 21))::text), '23514');
INSERT INTO "AiFlag" (request_id, category, severity, status, reviewed_at, reviewed_by_user_id, expires_at, redacted_history)
VALUES ('00000000-0000-4000-8000-000000000006', 'poisoned_source', 'medium', 'confirmed_abuse', now(), 'ai-t006-admin',
        now() + interval '30 days', '[{"role": "user", "text": "x"}]');

-- AiUserQuota (pause_cleared_at from migration 053)
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUserQuota" (user_id, updated_by_user_id) VALUES ('nobody', 'ai-t006-admin')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUserQuota" (user_id, updated_by_user_id) VALUES ('ai-t006-admin', 'nobody')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUserQuota" (user_id, limit_5h, updated_by_user_id) VALUES ('ai-t006-admin', -1, 'ai-t006-admin')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUserQuota" (user_id, limit_week, updated_by_user_id) VALUES ('ai-t006-admin', -1, 'ai-t006-admin')$q$, '23514');
INSERT INTO "AiUserQuota" (user_id, limit_5h, pause_cleared_at, updated_by_user_id) VALUES ('ai-t006-admin', 0, now(), 'ai-t006-admin');

-- AiUsageWindow
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end) VALUES ('nobody', '5h', now(), now() + interval '5 hours')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end) VALUES ('ai-t006-admin', 'day', now(), now() + interval '5 hours')$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end) VALUES ('ai-t006-admin', '5h', now(), now())$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end, units_used) VALUES ('ai-t006-admin', '5h', now(), now() + interval '5 hours', -1)$q$, '23514');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end, requests) VALUES ('ai-t006-admin', '5h', now(), now() + interval '5 hours', -1)$q$, '23514');
INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end) VALUES ('ai-t006-admin', '5h', now(), now() + interval '5 hours');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiUsageWindow" (user_id, window_type, window_start, window_end) VALUES ('ai-t006-admin', '5h', now(), now() + interval '5 hours')$q$, '23505');

-- AiConsent
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiConsent" (user_id, notice_version) VALUES ('nobody', '1')$q$, '23503');
SELECT pg_temp.expect_sqlstate($q$INSERT INTO "AiConsent" (user_id, notice_version) VALUES ('ai-t006-admin', ' ')$q$, '23514');

-- ai_gateway: least privilege (research R1). It reads only the ai_*_v views and its own tables.
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."User"', 'SELECT'), 'ai_gateway cannot read User');
SELECT pg_temp.expect(NOT has_column_privilege('ai_gateway', 'public."User"', 'password_hash', 'SELECT'), 'ai_gateway cannot read password_hash');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."Registration"', 'SELECT'), 'ai_gateway cannot read Registration');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."RefreshToken"', 'SELECT'), 'ai_gateway cannot read RefreshToken');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."AuditLog"', 'SELECT'), 'ai_gateway cannot read AuditLog');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."AiFlag"', 'SELECT'), 'ai_gateway cannot read flags');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."AiRequestLog"', 'UPDATE')
    AND NOT has_table_privilege('ai_gateway', 'public."AiRequestLog"', 'DELETE'), 'ai_gateway cannot change the log');
SELECT pg_temp.expect(NOT has_table_privilege('ai_gateway', 'public."SystemSetting"', 'UPDATE'), 'ai_gateway cannot change settings');
SELECT pg_temp.expect(NOT has_column_privilege('ai_gateway', 'public."AiUserQuota"', 'ai_disabled', 'UPDATE')
    AND NOT has_column_privilege('ai_gateway', 'public."AiUserQuota"', 'pause_cleared_at', 'UPDATE'), 'ai_gateway cannot lift its own limits');
SELECT pg_temp.expect(NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb, 'ai_gateway has no special attributes')
FROM pg_roles WHERE rolname = 'ai_gateway';

ROLLBACK;
\echo 'ai_schema_constraints_test.sql: all checks passed'
