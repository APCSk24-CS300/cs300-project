-- Mirror db/migrations/010_ai_booked_sessions.sql for hosted databases.
-- Sessions a student is booked into (same rule as RegistrationRepository.bookedSessions), so the assistant's
-- activity search can leave out activities that clash with the student's schedule.
CREATE OR REPLACE VIEW public.ai_my_booked_session_v WITH (security_invoker = false) AS
SELECT r.user_id, r.activity_id, s.starts_at, s.ends_at
FROM public."Registration" r
JOIN public."ActivitySchedule" s ON s.activity_id = r.activity_id
WHERE r.status = 'confirmed'
  AND (EXISTS (SELECT 1 FROM public."RegistrationSession" rs
                WHERE rs.registration_id = r.registration_id AND rs.schedule_id = s.schedule_id)
       OR NOT EXISTS (SELECT 1 FROM public."RegistrationSession" rs WHERE rs.registration_id = r.registration_id));

REVOKE ALL ON public.ai_my_booked_session_v FROM anon, authenticated;
GRANT SELECT ON public.ai_my_booked_session_v TO ai_gateway;
