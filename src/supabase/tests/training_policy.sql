-- Run after all migrations on a disposable database; all assertions roll back.
BEGIN;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM "TrainingPolicySection" WHERE policy_key='hcmus-1028-2020-v1';
 IF n<>29 THEN RAISE EXCEPTION 'Expected 29 sections, got %',n; END IF;
 SELECT count(*) INTO n FROM "TrainingPolicyRule" WHERE policy_key='hcmus-1028-2020-v1';
 IF n<>74 THEN RAISE EXCEPTION 'Expected 74 rules, got %',n; END IF;
 IF (SELECT count(*) FROM "Activity" WHERE activity_id LIKE 'MOCK-POLICY-EDGE-%')<>10 THEN RAISE EXCEPTION 'Missing edge fixtures'; END IF;
 IF EXISTS(SELECT 1 FROM "Activity" WHERE activity_id LIKE 'MOCK-%' AND (training_section_key IS NULL OR section_classification<>'proposed')) THEN RAISE EXCEPTION 'Unclassified intended fixture'; END IF;
 IF (SELECT count(*) FROM "ActivitySchedule" WHERE activity_id='MOCK-POLICY-EDGE-08')<>2 THEN RAISE EXCEPTION 'Missing required multi-session fixture'; END IF;
 IF (SELECT min_attended_sessions FROM "Activity" WHERE activity_id='MOCK-POLICY-EDGE-08')<>2 THEN RAISE EXCEPTION 'Multi-session attendance requirement missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "ActivitySchedule" a JOIN "ActivitySchedule" b ON a.activity_id='MOCK-POLICY-EDGE-01' AND b.activity_id='MOCK-POLICY-EDGE-02' AND tstzrange(a.starts_at,a.ends_at) && tstzrange(b.starts_at,b.ends_at)) THEN RAISE EXCEPTION 'Missing overlap fixture'; END IF;
 IF (SELECT length(description) FROM "Activity" WHERE activity_id='MOCK-POLICY-EDGE-06')<3000 THEN RAISE EXCEPTION 'Long-description fixture too short'; END IF;
 IF EXISTS(SELECT 1 FROM "ActivityScore" WHERE activity_id LIKE 'MOCK-POLICY-EDGE-%') THEN RAISE EXCEPTION 'Synthetic fixtures must not claim official numeric awards'; END IF;
 IF EXISTS(SELECT 1 FROM "ActivityTopicCredit" WHERE activity_id LIKE 'MOCK-%') THEN RAISE EXCEPTION 'Synthetic fixtures must not claim official topic credit'; END IF;
 BEGIN
  UPDATE "Activity" SET training_section_key='9.9' WHERE activity_id='MOCK-POLICY-EDGE-01';
  RAISE EXCEPTION 'Invalid section FK accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  UPDATE "Activity" SET section_classification_reason=NULL WHERE activity_id='MOCK-POLICY-EDGE-01';
  RAISE EXCEPTION 'Missing classification reason accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE "TrainingPolicyRule" SET metadata=metadata WHERE rule_key='4.1.blood';
  RAISE EXCEPTION 'Immutable rule update accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Published policy metadata is immutable; append a new policy version' THEN RAISE; END IF;
 END;
 IF has_table_privilege('app_runtime','"TrainingPolicyEvidence"','INSERT') THEN RAISE EXCEPTION 'Runtime must not write policy evidence'; END IF;
 IF NOT has_table_privilege('app_runtime','"TrainingPolicyEvidence"','SELECT') THEN RAISE EXCEPTION 'Runtime cannot read evidence'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='TrainingPolicyEvidence' AND policyname='app_runtime_read') THEN RAISE EXCEPTION 'Evidence RLS policy missing'; END IF;
END $$;
ROLLBACK;
