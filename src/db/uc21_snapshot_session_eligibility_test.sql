-- Run against a disposable database with migration 036 applied.
DO $test$
DECLARE
  snapshot jsonb := '{
    "schemaVersion": 1,
    "evidence": {
      "activity": {"activityId":"test", "minimum":1},
      "policy": {}, "awards": {},
      "registrations": [
        {"registrationId":"1", "studentNumber":"eligible", "sessionIds":["1","2"]},
        {"registrationId":"2", "studentNumber":"optional-only", "sessionIds":["1","2"]}
      ],
      "sessions": [
        {"sessionId":"1", "saved":true, "valid":true, "mandatory":true,
         "members":[{"registrationId":"1","studentNumber":"eligible"}]},
        {"sessionId":"2", "saved":true, "valid":true, "mandatory":false,
         "members":[{"registrationId":"2","studentNumber":"optional-only"}]}
      ]
    },
    "sessions": [{"sessionId":"1"},{"sessionId":"2"}],
    "participants": [
      {"student":{"registrationId":"1","studentNumber":"eligible"},"attendedSessionIds":["1"],"attendedCount":1}
    ]
  }';
  extra jsonb := '[{"student":{"registrationId":"2","studentNumber":"optional-only"},"attendedSessionIds":["2"],"attendedCount":1}]';
  legacy jsonb;
BEGIN
  IF public.function7_valid_participation_snapshot(snapshot,'test') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Mandatory-session participant was rejected';
  END IF;
  IF public.function7_valid_participation_snapshot(jsonb_set(snapshot,'{participants}',
    snapshot->'participants' || extra),'test') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Optional-only student was accepted';
  END IF;
  IF public.function7_valid_participation_snapshot(jsonb_set(snapshot,'{participants}','[]'),'test') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Eligible participant could be omitted';
  END IF;
  legacy := snapshot #- '{evidence,sessions,0,mandatory}';
  IF public.function7_valid_participation_snapshot(jsonb_set(legacy,'{participants}',
    legacy->'participants' || extra),'test') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'A threshold-only historical snapshot was rejected';
  END IF;
  legacy := jsonb_set(legacy,'{evidence,ownerEligibility}',
    '{"revision":"legacy","required":[{"registrationId":"1","sessionIds":["1"],"met":true},
                                     {"registrationId":"2","sessionIds":["1"],"met":true}]}');
  IF public.function7_valid_participation_snapshot(legacy,'test') IS DISTINCT FROM true
    OR public.function7_valid_participation_snapshot(jsonb_set(legacy,'{participants}',
      legacy->'participants' || extra),'test') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Certified requirements must be checked against attendance';
  END IF;
END
$test$;
