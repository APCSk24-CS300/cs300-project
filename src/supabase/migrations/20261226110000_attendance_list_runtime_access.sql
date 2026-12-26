-- The hosted API reads and writes Attendance & Result session lists under app_runtime.
-- AttendanceList and AttendanceListMember had runtime grants only in local-foundation-runtime.sql
-- and were missing both table privileges and RLS policies on hosted Supabase.
BEGIN;

GRANT SELECT, INSERT, UPDATE ON TABLE public."AttendanceList" TO app_runtime;
GRANT SELECT, INSERT, DELETE ON TABLE public."AttendanceListMember" TO app_runtime;

ALTER TABLE public."AttendanceList" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_attendance_list ON public."AttendanceList";
CREATE POLICY app_runtime_attendance_list
    ON public."AttendanceList"
    FOR ALL TO app_runtime
    USING (true)
    WITH CHECK (true);

ALTER TABLE public."AttendanceListMember" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_attendance_list_member ON public."AttendanceListMember";
CREATE POLICY app_runtime_attendance_list_member
    ON public."AttendanceListMember"
    FOR ALL TO app_runtime
    USING (true)
    WITH CHECK (true);

COMMIT;
