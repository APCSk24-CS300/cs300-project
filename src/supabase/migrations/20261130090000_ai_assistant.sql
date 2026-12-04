-- AI assistant schema for Supabase PostgreSQL.
-- Requires the core and service hub migrations. The AI login password is provisioned
-- separately; never store database credentials in a migration.

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE public."AiKnowledgeChunk" (
    chunk_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_type    TEXT NOT NULL CHECK (source_type IN ('activity', 'scoring_policy', 'procedure', 'faq',
                       'service_link', 'hosting_rule', 'venue_list')),
    source_id      TEXT NOT NULL CHECK (btrim(source_id) <> ''),
    chunk_index    INT NOT NULL CHECK (chunk_index >= 0),
    content        TEXT NOT NULL CHECK (btrim(content) <> ''),
    content_hash   TEXT NOT NULL CHECK (btrim(content_hash) <> ''),
    embedding      extensions.vector(768) NOT NULL,
    audience       TEXT NOT NULL CHECK (audience IN ('public', 'student', 'manager', 'admin')),
    faculty_ids    TEXT[],
    trust          TEXT NOT NULL CHECK (trust IN ('official', 'staff_written')),
    author_user_id TEXT REFERENCES public."User"(user_id),
    valid_until    TIMESTAMPTZ,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    flagged        BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (source_type, source_id, chunk_index)
);
CREATE INDEX ai_chunk_embedding_hnsw
    ON public."AiKnowledgeChunk" USING hnsw (embedding extensions.vector_cosine_ops);
CREATE INDEX ai_chunk_filter ON public."AiKnowledgeChunk" (audience, is_active);

CREATE TABLE public."AiRequestLog" (
    request_id        UUID PRIMARY KEY,
    user_id           TEXT NOT NULL CHECK (btrim(user_id) <> ''),
    role              TEXT NOT NULL,
    faculty_id        TEXT,
    activity_id       TEXT,
    semester_id       INT,
    topic             TEXT NOT NULL,
    outcome           TEXT NOT NULL CHECK (outcome IN ('answered', 'refused_off_topic', 'blocked_input',
                          'blocked_output', 'quota_exceeded', 'budget_exceeded', 'disabled', 'busy',
                          'cooldown', 'notice_required', 'error')),
    block_reason      TEXT,
    rule_hits         TEXT[],
    model             TEXT,
    prompt_version    TEXT NOT NULL,
    input_tokens      INT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens     INT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    classifier_tokens INT NOT NULL DEFAULT 0 CHECK (classifier_tokens >= 0),
    embedding_tokens  INT NOT NULL DEFAULT 0 CHECK (embedding_tokens >= 0),
    units             INT NOT NULL DEFAULT 0 CHECK (units >= 0),
    cost_usd          NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
    latency_ms        INT NOT NULL CHECK (latency_ms >= 0),
    llm_latency_ms    INT CHECK (llm_latency_ms >= 0),
    retrieval_ms      INT CHECK (retrieval_ms >= 0),
    tool_rounds       INT NOT NULL DEFAULT 0 CHECK (tool_rounds >= 0),
    source_count      INT NOT NULL DEFAULT 0 CHECK (source_count >= 0),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ai_log_time ON public."AiRequestLog" (created_at);
CREATE INDEX ai_log_user_time ON public."AiRequestLog" (user_id, created_at);
CREATE INDEX ai_log_outcome ON public."AiRequestLog" (outcome, created_at);

CREATE TABLE public."AiToolCall" (
    tool_call_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id   UUID NOT NULL REFERENCES public."AiRequestLog"(request_id),
    tool_name    TEXT NOT NULL CHECK (btrim(tool_name) <> ''),
    arguments    JSONB NOT NULL,
    allowed      BOOLEAN NOT NULL,
    row_count    INT CHECK (row_count >= 0),
    duration_ms  INT CHECK (duration_ms >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE public."AiFlag" (
    flag_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id          UUID NOT NULL REFERENCES public."AiRequestLog"(request_id),
    category            TEXT NOT NULL CHECK (category IN ('injection_attempt', 'other_person_data', 'sql_probe',
                            'prompt_leak', 'pii_leak', 'output_code', 'off_topic_repeat', 'poisoned_source')),
    severity            TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
    redacted_prompt     TEXT,
    model_reply         TEXT,
    status              TEXT NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'false_positive', 'confirmed_abuse', 'bypass_found')),
    reviewed_by_user_id TEXT REFERENCES public."Administrator"(user_id),
    reviewed_at         TIMESTAMPTZ,
    review_note         TEXT,
    expires_at          TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((status = 'open') = (reviewed_at IS NULL)),
    CHECK ((reviewed_at IS NULL) = (reviewed_by_user_id IS NULL)),
    CHECK (expires_at > created_at)
);
CREATE INDEX ai_flag_queue ON public."AiFlag" (status, severity, created_at);
CREATE INDEX ai_flag_expiry ON public."AiFlag" (expires_at);

CREATE TABLE public."AiUserQuota" (
    user_id            TEXT PRIMARY KEY REFERENCES public."User"(user_id),
    limit_5h           INT CHECK (limit_5h >= 0),
    limit_week         INT CHECK (limit_week >= 0),
    ai_disabled        BOOLEAN NOT NULL DEFAULT FALSE,
    cooldown_until     TIMESTAMPTZ,
    reason             TEXT,
    updated_by_user_id TEXT NOT NULL REFERENCES public."User"(user_id),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE public."AiUsageWindow" (
    user_id      TEXT NOT NULL REFERENCES public."User"(user_id),
    window_type  TEXT NOT NULL CHECK (window_type IN ('5h', 'week')),
    window_start TIMESTAMPTZ NOT NULL,
    window_end   TIMESTAMPTZ NOT NULL,
    units_used   INT NOT NULL DEFAULT 0 CHECK (units_used >= 0),
    requests     INT NOT NULL DEFAULT 0 CHECK (requests >= 0),
    PRIMARY KEY (user_id, window_type),
    CHECK (window_start < window_end)
);

CREATE TABLE public."AiConsent" (
    user_id        TEXT NOT NULL REFERENCES public."User"(user_id),
    notice_version TEXT NOT NULL CHECK (btrim(notice_version) <> ''),
    accepted_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, notice_version)
);

-- These views are curated for the trusted AI backend. Their owner is the migration
-- owner, so retain narrow grants and never grant them to anon/authenticated.
CREATE OR REPLACE VIEW public.ai_activity_public_v WITH (security_invoker = false) AS
SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
       c.name AS category, a.semester_id, o.name AS organization,
       a.capacity, a.registration_opens_at, a.registration_closes_at, a.status,
       (SELECT sum(s.base_points)
          FROM public."ActivityScore" s
         WHERE s.activity_id = a.activity_id) AS base_points,
       a.capacity - (SELECT count(*) FROM public."Registration" r
                     WHERE r.activity_id = a.activity_id
                       AND r.status IN ('pending_approval', 'confirmed')) AS seats_left,
       (SELECT array_agg(e.faculty_id)
          FROM public."ActivityEligibility" e
         WHERE e.activity_id = a.activity_id) AS faculty_ids,
       (SELECT json_agg(json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'location', s.location)
                        ORDER BY s.starts_at)
          FROM public."ActivitySchedule" s
         WHERE s.activity_id = a.activity_id) AS schedule
FROM public."Activity" a
JOIN public."ActivityCategory" c ON c.category_id = a.category_id
JOIN public."Organization" o ON o.organization_id = a.organization_id
WHERE a.status IN ('published', 'ongoing');

CREATE OR REPLACE VIEW public.ai_my_registration_v WITH (security_invoker = false) AS
SELECT r.user_id, a.title AS activity_title, r.status, r.registered_at, r.confirmed_at,
       (SELECT count(*) FROM public."Attendance" t
         WHERE t.registration_id = r.registration_id AND t.status = 'attended') AS sessions_attended,
       (SELECT count(*) FROM public."ActivitySchedule" s
         WHERE s.activity_id = r.activity_id) AS sessions_total
FROM public."Registration" r
JOIN public."Activity" a ON a.activity_id = r.activity_id;

CREATE OR REPLACE VIEW public.ai_my_score_v WITH (security_invoker = false) AS
SELECT r.user_id, ts.semester_id, sc.code AS criterion_code,
       sc.name AS criterion_name, ts.points_awarded
FROM public."TrainingScore" ts
JOIN public."Participation" p ON p.participation_id = ts.participation_id
JOIN public."Registration" r ON r.registration_id = p.registration_id
JOIN public."ScoreCriterion" sc ON sc.criterion_id = ts.criterion_id;

CREATE OR REPLACE VIEW public.ai_scoring_rule_v WITH (security_invoker = false) AS
SELECT DISTINCT ON (spv.criterion_id, spv.semester_id)
       spv.semester_id, sc.code AS criterion_code, sc.name AS criterion_name, sc.description,
       spv.weight, spv.min_points, spv.max_points, spv.semester_cap
FROM public."ScoringPolicyVersion" spv
JOIN public."ScoreCriterion" sc ON sc.criterion_id = spv.criterion_id
WHERE sc.is_active AND spv.activation_at <= now()
ORDER BY spv.criterion_id, spv.semester_id, spv.activation_at DESC;

CREATE OR REPLACE VIEW public.ai_managed_activity_v WITH (security_invoker = false) AS
SELECT m.user_id AS manager_user_id, a.activity_id, a.title, a.status,
       count(r.*) FILTER (WHERE r.status = 'confirmed') AS confirmed,
       count(r.*) FILTER (WHERE r.status = 'pending_approval') AS pending,
       count(r.*) FILTER (WHERE r.status = 'waitlisted') AS waitlisted
FROM public."ActivityManage" m
JOIN public."Activity" a ON a.activity_id = m.activity_id
LEFT JOIN public."Registration" r ON r.activity_id = a.activity_id
GROUP BY m.user_id, a.activity_id, a.title, a.status;

CREATE OR REPLACE VIEW public.ai_service_link_v WITH (security_invoker = false) AS
SELECT name, url FROM public."ServiceLink" WHERE is_active;

CREATE OR REPLACE VIEW public.ai_my_interest_v WITH (security_invoker = false) AS
SELECT i.user_id, c.category_id, c.name AS category
FROM public."UserInterest" i
JOIN public."ActivityCategory" c ON c.category_id = i.category_id;

CREATE OR REPLACE VIEW public.ai_my_schedule_v WITH (security_invoker = false) AS
SELECT r.user_id, a.activity_id, c.name AS category,
       s.starts_at, s.ends_at, s.location
FROM public."Registration" r
JOIN public."Activity" a ON a.activity_id = r.activity_id
JOIN public."ActivityCategory" c ON c.category_id = a.category_id
JOIN public."ActivitySchedule" s ON s.activity_id = a.activity_id
WHERE r.status = 'confirmed';

-- The runtime connects as ai_gateway. Provision its password separately after this
-- migration using a secret-managed deployment step.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_gateway') THEN
        CREATE ROLE ai_gateway LOGIN;
    END IF;
END;
$$;

-- The AI tables are private to the trusted backend role. RLS policies mirror its
-- table-level grants; the Supabase Data API roles receive neither grants nor policies.
REVOKE ALL ON public."AiKnowledgeChunk", public."AiRequestLog", public."AiToolCall",
              public."AiFlag", public."AiUserQuota", public."AiUsageWindow", public."AiConsent"
    FROM anon, authenticated;
REVOKE ALL ON public.ai_activity_public_v, public.ai_my_registration_v, public.ai_my_score_v,
              public.ai_scoring_rule_v, public.ai_managed_activity_v, public.ai_service_link_v,
              public.ai_my_interest_v, public.ai_my_schedule_v
    FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public."AiKnowledgeChunk_chunk_id_seq",
                       public."AiToolCall_tool_call_id_seq",
                       public."AiFlag_flag_id_seq"
    FROM anon, authenticated;

ALTER TABLE public."AiKnowledgeChunk" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiRequestLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiToolCall" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiFlag" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiUserQuota" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiUsageWindow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AiConsent" ENABLE ROW LEVEL SECURITY;

CREATE POLICY ai_gateway_read_knowledge ON public."AiKnowledgeChunk"
    FOR SELECT TO ai_gateway USING (true);
CREATE POLICY ai_gateway_read_request_log ON public."AiRequestLog"
    FOR SELECT TO ai_gateway USING (true);
CREATE POLICY ai_gateway_insert_request_log ON public."AiRequestLog"
    FOR INSERT TO ai_gateway WITH CHECK (true);
CREATE POLICY ai_gateway_insert_tool_calls ON public."AiToolCall"
    FOR INSERT TO ai_gateway WITH CHECK (true);
CREATE POLICY ai_gateway_insert_flags ON public."AiFlag"
    FOR INSERT TO ai_gateway WITH CHECK (true);
CREATE POLICY ai_gateway_read_quota ON public."AiUserQuota"
    FOR SELECT TO ai_gateway USING (true);
CREATE POLICY ai_gateway_update_quota ON public."AiUserQuota"
    FOR UPDATE TO ai_gateway USING (true) WITH CHECK (true);
CREATE POLICY ai_gateway_read_usage_windows ON public."AiUsageWindow"
    FOR SELECT TO ai_gateway USING (true);
CREATE POLICY ai_gateway_insert_usage_windows ON public."AiUsageWindow"
    FOR INSERT TO ai_gateway WITH CHECK (true);
CREATE POLICY ai_gateway_update_usage_windows ON public."AiUsageWindow"
    FOR UPDATE TO ai_gateway USING (true) WITH CHECK (true);
CREATE POLICY ai_gateway_read_consent ON public."AiConsent"
    FOR SELECT TO ai_gateway USING (true);
CREATE POLICY ai_gateway_insert_consent ON public."AiConsent"
    FOR INSERT TO ai_gateway WITH CHECK (true);
CREATE POLICY ai_gateway_update_consent ON public."AiConsent"
    FOR UPDATE TO ai_gateway USING (true) WITH CHECK (true);
CREATE POLICY ai_gateway_read_ai_settings ON public."SystemSetting"
    FOR SELECT TO ai_gateway USING (setting_key LIKE 'ai.%');

GRANT USAGE ON SCHEMA public TO ai_gateway;
GRANT SELECT ON public.ai_activity_public_v, public.ai_my_registration_v, public.ai_my_score_v,
                public.ai_scoring_rule_v, public.ai_managed_activity_v, public.ai_service_link_v,
                public.ai_my_interest_v, public.ai_my_schedule_v,
                public."AiKnowledgeChunk", public."AiUserQuota"
    TO ai_gateway;
GRANT SELECT (setting_key, setting_value) ON public."SystemSetting" TO ai_gateway;
GRANT INSERT, SELECT ON public."AiRequestLog" TO ai_gateway;
GRANT INSERT ON public."AiToolCall", public."AiFlag" TO ai_gateway;
GRANT SELECT, INSERT, UPDATE ON public."AiUsageWindow", public."AiConsent" TO ai_gateway;
GRANT UPDATE (cooldown_until) ON public."AiUserQuota" TO ai_gateway;
GRANT USAGE, SELECT ON SEQUENCE public."AiKnowledgeChunk_chunk_id_seq",
                            public."AiToolCall_tool_call_id_seq",
                            public."AiFlag_flag_id_seq"
    TO ai_gateway;

INSERT INTO public."Permission" (permission_id, code, description) VALUES
    (900, 'ai.chat', 'Use the AI assistant'),
    (901, 'ai.chat.manager_tools', 'Use the AI assistant event-planning tools'),
    (902, 'ai.usage.read', 'View AI usage and request metadata'),
    (903, 'ai.flags.review', 'Review flagged AI requests'),
    (904, 'ai.settings.manage', 'Change AI settings and per-user limits'),
    (905, 'ai.knowledge.manage', 'Manage AI knowledge sources');

INSERT INTO public."RolePermission" (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM public."Role" r
JOIN public."Permission" p ON
       (r.code IN ('student', 'manager') AND p.code = 'ai.chat')
    OR (r.code = 'manager' AND p.code = 'ai.chat.manager_tools')
    OR (r.code = 'administrator' AND p.code IN (
        'ai.usage.read', 'ai.flags.review', 'ai.settings.manage', 'ai.knowledge.manage'));

-- AI starts disabled until its provider credentials, current quotas, and price settings
-- have been configured. The source defaults below retain the existing project policy.
INSERT INTO public."SystemSetting" (setting_key, setting_value) VALUES
    ('ai.enabled', 'false'),
    ('ai.monthly_budget_usd', '5.00'),
    ('ai.budget_alert_percent', '80'),
    ('ai.limit.5h.student', '40000'),
    ('ai.limit.week.student', '200000'),
    ('ai.limit.5h.manager', '80000'),
    ('ai.limit.week.manager', '400000'),
    ('ai.limit.min_units', '500'),
    ('ai.limit.project_rpm', '8'),
    ('ai.limit.project_rpd', '200'),
    ('ai.model.chat', 'gemini-2.5-flash'),
    ('ai.model.classifier', 'gemini-2.5-flash-lite'),
    ('ai.model.embedding', 'gemini-embedding-001'),
    ('ai.price.gemini-2.5-flash', '{"in_per_1m": 0.30, "out_per_1m": 2.50}'),
    ('ai.price.gemini-2.5-flash-lite', '{"in_per_1m": 0.10, "out_per_1m": 0.40}'),
    ('ai.notice.version', '1');
