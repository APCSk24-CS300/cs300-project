-- Main Express API login. The backend checks each user's application permissions;
-- this database role may operate on the core tables but has no AI-table grants.
-- Set a strong password separately and keep it out of migration history.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        CREATE ROLE app_runtime LOGIN NOINHERIT;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO app_runtime;

DO $$
DECLARE
    core_tables text[] := ARRAY[
        'Role', 'Permission', 'RolePermission', 'Faculty', 'Major', 'Department',
        'Club', 'Organization', 'ActivityCategory', 'AppealStatus', 'Semester',
        'ScoreCriterion', 'ScoringPolicyVersion', 'User', 'UserRole', 'Student',
        'Manager', 'Administrator', 'OrganizationMember', 'UserInterest',
        'Activity', 'ActivityManage', 'ActivityFollow', 'ActivitySchedule',
        'ActivityEligibility', 'ActivityScore', 'Registration', 'Attendance',
        'Participation', 'Appeal', 'RequestAssignment', 'RequestRevision',
        'RecognitionRequestDetail', 'Recognition', 'TrainingScore', 'ScoreChange',
        'ScoreAdjustment', 'AppealEvidence', 'ActivityAnnouncement',
        'Notification', 'NotificationDelivery', 'ServiceLink', 'SystemSetting',
        'AuditLog', 'RefreshToken'
    ];
    table_name text;
    sequence_name text;
BEGIN
    FOREACH table_name IN ARRAY core_tables LOOP
        EXECUTE format(
            'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO app_runtime',
            table_name
        );
        EXECUTE format(
            'CREATE POLICY app_runtime_full_access ON public.%I '
            || 'FOR ALL TO app_runtime USING (true) WITH CHECK (true)',
            table_name
        );
    END LOOP;

    -- Identity columns have separate sequences; grant only those owned by core tables.
    FOR sequence_name IN
        SELECT s.relname
        FROM pg_class AS s
        JOIN pg_namespace AS ns ON ns.oid = s.relnamespace
        JOIN pg_depend AS d ON d.objid = s.oid AND d.deptype IN ('a', 'i')
        JOIN pg_class AS t ON t.oid = d.refobjid
        WHERE ns.nspname = 'public'
          AND s.relkind = 'S'
          AND t.relname = ANY(core_tables)
    LOOP
        EXECUTE format(
            'GRANT USAGE, SELECT ON SEQUENCE public.%I TO app_runtime',
            sequence_name
        );
    END LOOP;
END;
$$;
