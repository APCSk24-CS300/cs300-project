-- Hosted schema alignment for activity descriptions and protected images.
ALTER TABLE public."Activity" ADD COLUMN IF NOT EXISTS description_doc JSONB;
ALTER TABLE public."ActivityAnnouncement" ADD COLUMN IF NOT EXISTS body_doc JSONB;

CREATE TABLE IF NOT EXISTS public."ActivityAttachment" (
  attachment_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES public."Activity"(activity_id),
  file_name TEXT NOT NULL CHECK (btrim(file_name) <> '' AND char_length(file_name) <= 255),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')),
  size_bytes INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  storage_key TEXT NOT NULL UNIQUE,
  is_inline BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by TEXT NOT NULL REFERENCES public."User"(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CHECK (NOT is_inline OR mime_type IN ('image/png', 'image/jpeg', 'image/webp'))
);
CREATE INDEX IF NOT EXISTS activity_attachment_activity ON public."ActivityAttachment" (activity_id) WHERE deleted_at IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."ActivityAttachment" TO app_runtime;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO app_runtime', pg_get_serial_sequence('public."ActivityAttachment"', 'attachment_id'));
END $$;
ALTER TABLE public."ActivityAttachment" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ActivityAttachment' AND policyname='app_runtime_full_access') THEN
    CREATE POLICY app_runtime_full_access ON public."ActivityAttachment" FOR ALL TO app_runtime USING (true) WITH CHECK (true);
  END IF;
END $$;
