BEGIN;

CREATE TABLE IF NOT EXISTS "ManagedRequest" (
    request_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id text NOT NULL REFERENCES "Student"(user_id),
    kind text NOT NULL,
    semester_id integer NOT NULL REFERENCES "Semester"(semester_id),
    appeal_id bigint UNIQUE,
    external_category text CHECK (btrim(external_category) <> ''),
    external_subject text CHECK (btrim(external_subject) <> ''),
    activity_id text REFERENCES "Activity"(activity_id),
    registration_id bigint,
    base_award_subject text CHECK (btrim(base_award_subject) <> ''),
    related_ref text CHECK (btrim(related_ref) <> ''),
    policy_subject text CHECK (btrim(policy_subject) <> ''),
    claim text CHECK (claim IN ('missing', 'incorrect', 'revoke')),
    disputed_result_ref text CHECK (btrim(disputed_result_ref) <> ''),
    status text NOT NULL CHECK (status IN ('pending_assignment', 'pending_review', 'under_review',
        'additional_information_required', 'approved', 'rejected', 'withdrawn')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision > 0),
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    withdrawn_at timestamptz,
    next_routing_at timestamptz,
    routing_failures integer NOT NULL DEFAULT 0 CHECK (routing_failures >= 0),
    UNIQUE (request_id, owner_id),
    FOREIGN KEY (appeal_id, owner_id) REFERENCES "Appeal"(appeal_id, submitted_by_user_id),
    FOREIGN KEY (registration_id, owner_id) REFERENCES "Registration"(registration_id, user_id),
    FOREIGN KEY (registration_id, activity_id) REFERENCES "Registration"(registration_id, activity_id),
    CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
    CHECK (withdrawn_at IS NULL OR withdrawn_at >= submitted_at),
    CHECK (CASE kind
        WHEN 'external_recognition' THEN
            num_nonnulls(external_category, external_subject) = 2 AND
            num_nonnulls(activity_id, registration_id, base_award_subject, related_ref, policy_subject, claim, disputed_result_ref) = 0
        WHEN 'activity_score_appeal' THEN
            num_nonnulls(activity_id, registration_id, base_award_subject) = 3 AND
            num_nonnulls(external_category, external_subject, policy_subject, claim, disputed_result_ref) = 0
        WHEN 'non_activity_score_appeal' THEN
            num_nonnulls(policy_subject, claim) = 2 AND
            num_nonnulls(appeal_id, external_category, external_subject, activity_id, registration_id, base_award_subject, related_ref) = 0
        ELSE false END)
);

CREATE INDEX IF NOT EXISTS managed_request_owner ON "ManagedRequest"(owner_id, submitted_at DESC, request_id DESC);
CREATE INDEX IF NOT EXISTS managed_request_due ON "ManagedRequest"(next_routing_at, request_id)
    WHERE next_routing_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS managed_request_category ON "ManagedRequest"(owner_id, external_category) WHERE external_category IS NOT NULL;
CREATE INDEX IF NOT EXISTS managed_request_activity ON "ManagedRequest"(owner_id, activity_id, semester_id) WHERE activity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS managed_request_policy ON "ManagedRequest"(owner_id, policy_subject, semester_id) WHERE policy_subject IS NOT NULL;

CREATE TABLE IF NOT EXISTS "FacultyAppealWindow" (
    faculty_id text NOT NULL REFERENCES "Faculty"(faculty_id),
    scoring_semester_id integer NOT NULL REFERENCES "Semester"(semester_id),
    opens_at timestamptz NOT NULL,
    closes_at timestamptz NOT NULL,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_by_user_id text NOT NULL REFERENCES "Manager"(user_id),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (faculty_id, scoring_semester_id),
    CHECK (isfinite(opens_at) AND isfinite(closes_at) AND opens_at < closes_at)
);

CREATE TABLE IF NOT EXISTS "ManagedRequestRevision" (
    request_id bigint NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    author_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    edit_kind text NOT NULL CHECK (edit_kind IN ('submit', 'edit', 'reply')),
    description text NOT NULL CHECK (btrim(description) <> ''),
    proposed_rule jsonb,
    PRIMARY KEY (request_id, revision),
    FOREIGN KEY (request_id, author_id) REFERENCES "ManagedRequest"(request_id, owner_id),
    CHECK ((revision = 1) = (edit_kind = 'submit')),
    CHECK (proposed_rule IS NULL OR jsonb_typeof(proposed_rule) = 'object')
);

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint
        WHERE conrelid = '"ManagedRequest"'::regclass AND conname = 'managed_request_current_revision') THEN
        ALTER TABLE "ManagedRequest" ADD CONSTRAINT managed_request_current_revision
            FOREIGN KEY (request_id, current_revision) REFERENCES "ManagedRequestRevision"(request_id, revision)
            DEFERRABLE INITIALLY DEFERRED;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ManagedRequestAssignment" (
    assignment_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id bigint NOT NULL REFERENCES "ManagedRequest"(request_id),
    manager_id text NOT NULL REFERENCES "Manager"(user_id),
    activity_id text REFERENCES "Activity"(activity_id),
    faculty_id text REFERENCES "Faculty"(faculty_id),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    end_reason text CHECK (btrim(end_reason) <> ''),
    origin text NOT NULL CHECK (origin IN ('automatic', 'manual')),
    actor_id text REFERENCES "Administrator"(user_id),
    system_cause text CHECK (btrim(system_cause) <> ''),
    UNIQUE (request_id, assignment_id, manager_id),
    CHECK (num_nonnulls(activity_id, faculty_id) = 1),
    CHECK ((origin = 'manual') = (actor_id IS NOT NULL)),
    CHECK ((origin = 'automatic') = (system_cause IS NOT NULL)),
    CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS managed_assignment_current ON "ManagedRequestAssignment"(request_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS managed_assignment_workload ON "ManagedRequestAssignment"(manager_id, request_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS "RequestInformationPrompt" (
    prompt_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id bigint NOT NULL,
    asked_revision integer NOT NULL,
    assignment_id bigint NOT NULL,
    manager_id text NOT NULL,
    note text NOT NULL CHECK (btrim(note) <> ''),
    asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    reply_revision integer,
    reply text CHECK (btrim(reply) <> ''),
    closed_at timestamptz,
    closure text CHECK (closure IN ('reply', 'decision', 'withdrawal')),
    UNIQUE (request_id, prompt_id),
    UNIQUE (request_id, reply_revision),
    FOREIGN KEY (request_id, asked_revision) REFERENCES "ManagedRequestRevision"(request_id, revision),
    FOREIGN KEY (request_id, reply_revision) REFERENCES "ManagedRequestRevision"(request_id, revision),
    FOREIGN KEY (request_id, assignment_id, manager_id) REFERENCES "ManagedRequestAssignment"(request_id, assignment_id, manager_id),
    CHECK (reply_revision IS NULL OR reply_revision > asked_revision),
    CHECK ((reply_revision IS NULL) = (reply IS NULL)),
    CHECK ((closed_at IS NULL) = (closure IS NULL)),
    CHECK (closed_at IS NULL OR closed_at >= asked_at),
    CHECK ((closure IS NOT DISTINCT FROM 'reply') = (reply_revision IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS request_prompt_outstanding ON "RequestInformationPrompt"(request_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS "ManagedRequestDecision" (
    request_id bigint PRIMARY KEY,
    revision integer NOT NULL,
    assignment_id bigint NOT NULL,
    reviewer_id text NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    outcome text NOT NULL CHECK (outcome IN ('approved', 'rejected')),
    disposition text NOT NULL CHECK (btrim(disposition) <> ''),
    note text CHECK (btrim(note) <> ''),
    reason text CHECK (btrim(reason) <> ''),
    basis jsonb,
    effect_ref text CHECK (btrim(effect_ref) <> ''),
    FOREIGN KEY (request_id, revision) REFERENCES "ManagedRequestRevision"(request_id, revision),
    FOREIGN KEY (request_id, assignment_id, reviewer_id) REFERENCES "ManagedRequestAssignment"(request_id, assignment_id, manager_id),
    CHECK ((outcome = 'rejected') = (reason IS NOT NULL)),
    CHECK ((outcome = 'approved') = (effect_ref IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS "ManagedRequestEvidence" (
    evidence_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id bigint NOT NULL,
    owner_id text NOT NULL,
    file_name text NOT NULL CHECK (btrim(file_name) <> ''),
    mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (request_id, evidence_id),
    FOREIGN KEY (request_id, owner_id) REFERENCES "ManagedRequest"(request_id, owner_id)
);

CREATE TABLE IF NOT EXISTS "ManagedRequestEvidencePayload" (
    evidence_id bigint PRIMARY KEY REFERENCES "ManagedRequestEvidence"(evidence_id),
    payload bytea NOT NULL CHECK (octet_length(payload) BETWEEN 1 AND 10485760)
);

CREATE TABLE IF NOT EXISTS "ManagedRequestRevisionEvidence" (
    request_id bigint NOT NULL,
    revision integer NOT NULL,
    evidence_id bigint NOT NULL,
    PRIMARY KEY (request_id, revision, evidence_id),
    FOREIGN KEY (request_id, revision) REFERENCES "ManagedRequestRevision"(request_id, revision),
    FOREIGN KEY (request_id, evidence_id) REFERENCES "ManagedRequestEvidence"(request_id, evidence_id)
);

CREATE TABLE IF NOT EXISTS "RequestEvidenceStage" (
    handle uuid PRIMARY KEY,
    owner_id text NOT NULL REFERENCES "Student"(user_id),
    operation text NOT NULL CHECK (operation IN ('create', 'edit', 'reply')),
    draft_key text CHECK (btrim(draft_key) <> ''),
    request_id bigint,
    request_version integer CHECK (request_version > 0),
    prompt_id bigint,
    file_name text NOT NULL CHECK (btrim(file_name) <> ''),
    mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    payload bytea,
    FOREIGN KEY (request_id, owner_id) REFERENCES "ManagedRequest"(request_id, owner_id),
    FOREIGN KEY (request_id, prompt_id) REFERENCES "RequestInformationPrompt"(request_id, prompt_id),
    CHECK ((operation = 'create') = (draft_key IS NOT NULL)),
    CHECK ((operation <> 'create') = (request_id IS NOT NULL)),
    CHECK ((request_id IS NULL) = (request_version IS NULL)),
    CHECK ((operation = 'reply') = (prompt_id IS NOT NULL)),
    CHECK (expires_at > created_at),
    CHECK (payload IS NULL OR (octet_length(payload) = size_bytes AND encode(sha256(payload), 'hex') = digest AND consumed_at IS NULL))
);

CREATE INDEX IF NOT EXISTS request_stage_expiry ON "RequestEvidenceStage"(expires_at, handle)
    WHERE payload IS NOT NULL AND consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS "RequestReplayReceipt" (
    actor_id text NOT NULL REFERENCES "User"(user_id),
    operation text NOT NULL CHECK (btrim(operation) <> ''),
    target_key text NOT NULL CHECK (btrim(target_key) <> ''),
    idempotency_key text NOT NULL CHECK (btrim(idempotency_key) <> ''),
    fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    request_id bigint REFERENCES "ManagedRequest"(request_id),
    version integer CHECK (version > 0),
    result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id, operation, target_key, idempotency_key),
    CHECK ((request_id IS NULL) = (version IS NULL))
);

CREATE TABLE IF NOT EXISTS "RequestNoticeCorrelation" (
    request_id bigint NOT NULL REFERENCES "ManagedRequest"(request_id),
    notification_id bigint NOT NULL UNIQUE REFERENCES "Notification"(notification_id),
    stable_change_id text NOT NULL CHECK (btrim(stable_change_id) <> ''),
    notice_kind text NOT NULL CHECK (btrim(notice_kind) <> ''),
    recipient_user_id text NOT NULL REFERENCES "User"(user_id),
    PRIMARY KEY (stable_change_id, notice_kind, recipient_user_id)
);
CREATE INDEX IF NOT EXISTS request_notice_request ON "RequestNoticeCorrelation"(request_id);

CREATE OR REPLACE FUNCTION function10_check_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM "ManagedRequestEvidence" e WHERE e.evidence_id = NEW.evidence_id
        AND e.size_bytes = octet_length(NEW.payload) AND e.digest = encode(sha256(NEW.payload), 'hex')) THEN
        RAISE EXCEPTION 'Payload does not match the immutable evidence metadata' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER managed_evidence_payload_matches BEFORE INSERT OR UPDATE ON "ManagedRequestEvidencePayload"
    FOR EACH ROW EXECUTE FUNCTION function10_check_payload();

CREATE OR REPLACE FUNCTION function10_check_notice_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM "Notification" n WHERE n.notification_id = NEW.notification_id
        AND n.recipient_user_id = NEW.recipient_user_id) THEN
        RAISE EXCEPTION 'Requests notice recipient must match the notification' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER request_notice_recipient_matches BEFORE INSERT ON "RequestNoticeCorrelation"
    FOR EACH ROW EXECUTE FUNCTION function10_check_notice_recipient();

CREATE OR REPLACE FUNCTION function10_protect_request_head() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.appeal_id IS NOT NULL AND NOT EXISTS (
            SELECT FROM "Appeal" a WHERE a.appeal_id = NEW.appeal_id AND
                ((NEW.kind = 'external_recognition' AND a.type = 'recognition') OR
                (NEW.kind = 'activity_score_appeal' AND a.type = 'score_correction' AND a.issue_type = 'missing_score'
                    AND a.activity_id = NEW.activity_id))
        ) THEN
            RAISE EXCEPTION 'Incompatible legacy Appeal anchor' USING ERRCODE = '23514';
        END IF;
    ELSIF (to_jsonb(NEW) - ARRAY['status','version','current_revision','withdrawn_at','next_routing_at','routing_failures'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','version','current_revision','withdrawn_at','next_routing_at','routing_failures'])
        OR NEW.version NOT BETWEEN OLD.version AND OLD.version + 1
        OR NEW.current_revision NOT BETWEEN OLD.current_revision AND OLD.current_revision + 1
        OR ((NEW.status, NEW.current_revision, NEW.withdrawn_at) IS DISTINCT FROM
            (OLD.status, OLD.current_revision, OLD.withdrawn_at) AND NEW.version = OLD.version)
        OR (OLD.status IN ('approved', 'rejected', 'withdrawn') AND NEW IS DISTINCT FROM OLD) THEN
        RAISE EXCEPTION 'Invalid managed request change' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER managed_request_protect BEFORE INSERT OR UPDATE ON "ManagedRequest"
    FOR EACH ROW EXECUTE FUNCTION function10_protect_request_head();

CREATE OR REPLACE FUNCTION function10_protect_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Requests history is append-only' USING ERRCODE = '23514';
END $$;

CREATE OR REPLACE FUNCTION function10_close_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowed_columns text[];
BEGIN
    IF TG_TABLE_NAME = 'ManagedRequestAssignment' THEN
        allowed_columns := ARRAY['ended_at', 'end_reason'];
        IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL THEN
            RAISE EXCEPTION 'An assignment may close once' USING ERRCODE = '23514';
        END IF;
    ELSE
        allowed_columns := ARRAY['closed_at', 'closure', 'reply', 'reply_revision'];
        IF OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL THEN
            RAISE EXCEPTION 'A prompt may close once' USING ERRCODE = '23514';
        END IF;
        IF NEW.reply_revision IS NOT NULL AND NOT EXISTS (
            SELECT FROM "ManagedRequestRevision" r WHERE r.request_id = NEW.request_id
                AND r.revision = NEW.reply_revision AND r.edit_kind = 'reply'
        ) THEN
            RAISE EXCEPTION 'Reply requires a reply revision' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF (to_jsonb(NEW) - allowed_columns) IS DISTINCT FROM (to_jsonb(OLD) - allowed_columns) THEN
        RAISE EXCEPTION 'Invalid change to Requests history' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER managed_assignment_close BEFORE UPDATE ON "ManagedRequestAssignment"
    FOR EACH ROW EXECUTE FUNCTION function10_close_history();
CREATE OR REPLACE TRIGGER request_prompt_close BEFORE UPDATE ON "RequestInformationPrompt"
    FOR EACH ROW EXECUTE FUNCTION function10_close_history();

CREATE OR REPLACE FUNCTION function10_check_request_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE head "ManagedRequest"%ROWTYPE;
DECLARE assigned boolean;
DECLARE waiting boolean;
DECLARE decision text;
BEGIN
    SELECT * INTO STRICT head FROM "ManagedRequest" WHERE request_id = NEW.request_id;
    SELECT EXISTS (SELECT FROM "ManagedRequestAssignment"
        WHERE request_id = head.request_id AND ended_at IS NULL) INTO assigned;
    SELECT EXISTS (SELECT FROM "RequestInformationPrompt"
        WHERE request_id = head.request_id AND closed_at IS NULL) INTO waiting;
    SELECT d.outcome INTO decision FROM "ManagedRequestDecision" d
        JOIN "ManagedRequestAssignment" a USING (request_id, assignment_id)
        WHERE d.request_id = head.request_id AND d.revision = head.current_revision AND a.ended_at IS NOT NULL;
    IF assigned <> (head.status IN ('pending_review', 'under_review', 'additional_information_required'))
        OR EXISTS (SELECT FROM "ManagedRequestAssignment" a WHERE a.request_id = head.request_id
            AND a.ended_at IS NULL AND a.activity_id IS DISTINCT FROM head.activity_id)
        OR (head.status = 'additional_information_required' AND NOT waiting)
        OR (waiting AND head.status NOT IN ('pending_assignment', 'additional_information_required'))
        OR decision IS DISTINCT FROM (CASE WHEN head.status IN ('approved','rejected') THEN head.status END)
        OR (EXISTS (SELECT FROM "ManagedRequestDecision" WHERE request_id = head.request_id) AND decision IS NULL)
        OR NOT EXISTS (SELECT FROM "ManagedRequestRevisionEvidence"
            WHERE request_id = head.request_id AND revision = head.current_revision) THEN
        RAISE EXCEPTION 'Inconsistent request status, assignment, prompt, decision or evidence' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;

DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['ManagedRequest','FacultyAppealWindow','ManagedRequestRevision','ManagedRequestAssignment',
        'RequestInformationPrompt','ManagedRequestDecision','ManagedRequestEvidence','ManagedRequestEvidencePayload',
        'ManagedRequestRevisionEvidence','RequestEvidenceStage','RequestReplayReceipt','RequestNoticeCorrelation'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['ManagedRequestRevision','ManagedRequestDecision','ManagedRequestEvidence',
        'ManagedRequestRevisionEvidence','RequestReplayReceipt','RequestNoticeCorrelation'] LOOP
        EXECUTE format('CREATE OR REPLACE TRIGGER function10_append_only BEFORE UPDATE OR DELETE ON %I
            FOR EACH ROW EXECUTE FUNCTION function10_protect_history()', rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['ManagedRequest','ManagedRequestAssignment','RequestInformationPrompt'] LOOP
        EXECUTE format('CREATE OR REPLACE TRIGGER function10_no_delete BEFORE DELETE ON %I
            FOR EACH ROW EXECUTE FUNCTION function10_protect_history()', rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['ManagedRequest','ManagedRequestAssignment','RequestInformationPrompt','ManagedRequestDecision'] LOOP
        IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = to_regclass(format('%I', rel))
            AND tgname = 'function10_request_consistency') THEN
            EXECUTE format('CREATE CONSTRAINT TRIGGER function10_request_consistency AFTER INSERT OR UPDATE ON %I
                DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION function10_check_request_consistency()', rel);
        END IF;
    END LOOP;
END $$;

INSERT INTO schema_migrations(name) VALUES ('023_function10_requests') ON CONFLICT DO NOTHING;
COMMIT;
