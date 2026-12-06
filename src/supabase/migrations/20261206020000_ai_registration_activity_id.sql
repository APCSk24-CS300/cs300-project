-- Mirror db/migrations/009_ai_registration_activity_id.sql for hosted databases.
-- Activity search excludes existing registrations by activity_id. Append the column
-- to preserve the existing view columns, owner, and least-privilege AI grants.
CREATE OR REPLACE VIEW public.ai_my_registration_v WITH (security_invoker = false) AS
SELECT r.user_id, a.title AS activity_title, r.status, r.registered_at, r.confirmed_at,
       (SELECT count(*) FROM public."Attendance" t
         WHERE t.registration_id = r.registration_id AND t.status = 'attended') AS sessions_attended,
       (SELECT count(*) FROM public."ActivitySchedule" s
         WHERE s.activity_id = r.activity_id) AS sessions_total,
       r.activity_id
FROM public."Registration" r
JOIN public."Activity" a ON a.activity_id = r.activity_id;
