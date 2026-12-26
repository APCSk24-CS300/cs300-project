BEGIN;
SET LOCAL search_path = pg_catalog, public;

ALTER TABLE public."VerificationNotice" ENABLE ROW LEVEL SECURITY;
GRANT SELECT (completion_audit_id, kind, notification_id),
  INSERT (activity_id, completion_audit_id, kind, recipient_user_id, due_at, notification_id)
  ON public."VerificationNotice" TO app_runtime;

DROP POLICY IF EXISTS verification_notice_runtime_read ON public."VerificationNotice";
CREATE POLICY verification_notice_runtime_read ON public."VerificationNotice" FOR SELECT TO app_runtime USING (true);

DROP POLICY IF EXISTS verification_notice_runtime_queue ON public."VerificationNotice";
CREATE POLICY verification_notice_runtime_queue ON public."VerificationNotice" FOR INSERT TO app_runtime WITH CHECK (
  EXISTS (
    SELECT FROM public."Activity" a JOIN public."Notification" n ON n.activity_id=a.activity_id
    WHERE a.activity_id="VerificationNotice".activity_id AND a.status='completed'
      AND a.created_by_user_id="VerificationNotice".recipient_user_id
      AND n.notification_id="VerificationNotice".notification_id
      AND n.recipient_user_id="VerificationNotice".recipient_user_id
      AND n.type='participation_verification_' || "VerificationNotice".kind
      AND n.target_type='activity' AND n.target_id=a.activity_id
  )
);

INSERT INTO public.schema_migrations(name) VALUES ('054_verification_notice_runtime') ON CONFLICT DO NOTHING;
COMMIT;
