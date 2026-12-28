BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Only the exact published B1 package admits this alternate internal lineage.
-- Retain existing deferred trigger identities, owners, search paths and privileges.
DO $b1$
DECLARE ddl text;
BEGIN
  ddl := pg_get_functiondef('public.check_declarative_native_award()'::regprocedure);
  IF strpos(ddl,$old$JOIN public."TrainingEvidenceState" state ON state.record_id::text=effect$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_native_award()';
  END IF;
  ddl := replace(ddl,$old$JOIN public."TrainingEvidenceState" state ON state.record_id::text=effect$old$,$new$LEFT JOIN public."TrainingEvidenceState" state ON state.record_id::text=effect$new$);
  IF strpos(ddl,$old$JOIN public."TrainingEvidenceEvent" event ON event.record_id=state.record_id$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_native_award()';
  END IF;
  ddl := replace(ddl,$old$JOIN public."TrainingEvidenceEvent" event ON event.record_id=state.record_id$old$,$new$LEFT JOIN public."TrainingEvidenceEvent" event ON event.record_id=state.record_id$new$);
  IF strpos(ddl,$old$(rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_native_award()';
  END IF;
  ddl := replace(ddl,$old$(rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref$old$,$new$(
        (policy.policy_key='hcmus-1028-2020-handbook-b1' AND policy.publication_receipt->>'packageDigest'='c76dd068fa317c38808f6579eca2096884304abaddcb66d32333cf76f9180ae1'
          AND NOT (effect ?| ARRAY['recordId','eventRevision'])
          AND effect->'officialBase'=jsonb_build_object(
            'kind','official_base_v1','lane','base_activity','packageDigest',policy.publication_receipt->>'packageDigest',
            'studentId',c.student_id,'registrationId',reg.registration_id::text,'semesterId',NEW.semester_id::text,
            'activityId',NEW.activity_id,'ruleKey',NEW.rule_key,'unit',CASE WHEN NEW.rule_key='2.2.course-feedback'
              THEN jsonb_build_object('kind','semester') ELSE jsonb_build_object('kind','occurrence',
                'occurrenceKind',(SELECT g->>'occurrenceKind' FROM jsonb_array_elements(policy.definition->'groups') g
                  WHERE g->>'key'=rule.metadata#>>'{scoring,group}'),'occurrenceRef',NEW.activity_id) END)
          AND EXISTS (SELECT FROM public."ActivityTrainingPolicy" b WHERE b.mode='required_numeric_base'
            AND (b.activity_id,b.semester_id,b.policy_key,b.interpretation_revision,b.base_rule_key,b.criterion_id,b.policy_version_id)=
            (NEW.activity_id,NEW.semester_id,NEW.policy_key,NEW.interpretation_revision,NEW.rule_key,t.criterion_id,t.policy_version_id)))
        OR (NOT (effect ? 'officialBase') AND policy.policy_key<>'hcmus-1028-2020-handbook-b1' AND (rule.metadata->'scoring'->>'group'<>'2.2' AND state.occurrence_ref$new$);
  IF strpos(ddl,$old$event.entry->'policyProof'->'unit'->>'kind'=CASE WHEN NEW.rule_key='2.2.course-feedback' THEN 'semester' ELSE 'occurrence' END$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_native_award()';
  END IF;
  ddl := replace(ddl,$old$event.entry->'policyProof'->'unit'->>'kind'=CASE WHEN NEW.rule_key='2.2.course-feedback' THEN 'semester' ELSE 'occurrence' END$old$,$new$event.entry->'policyProof'->'unit'->>'kind'=CASE WHEN NEW.rule_key='2.2.course-feedback' THEN 'semester' ELSE 'occurrence' END))$new$);
  EXECUTE ddl;

  ddl := pg_get_functiondef('public.check_declarative_request_effect()'::regprocedure);
  IF strpos(ddl,$old$    AND (assessment AND NOT reflected OR NOT assessment AND proof @> jsonb_build_object('version',1,'studentId',head.owner_id,'semesterId',head.semester_id::text,
      'activityId',head.activity_id,'packageDigest',policy.publication_receipt->>'packageDigest',
      'populationRef',policy.publication_receipt->>'populationRef','eligible',true)$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_request_effect()';
  END IF;
  ddl := replace(ddl,$old$    AND (assessment AND NOT reflected OR NOT assessment AND proof @> jsonb_build_object('version',1,'studentId',head.owner_id,'semesterId',head.semester_id::text,
      'activityId',head.activity_id,'packageDigest',policy.publication_receipt->>'packageDigest',
      'populationRef',policy.publication_receipt->>'populationRef','eligible',true)$old$,$new$    AND (assessment AND NOT reflected OR NOT assessment AND (
      (head.kind='activity_score_appeal' AND policy.policy_key='hcmus-1028-2020-handbook-b1' AND policy.publication_receipt->>'packageDigest'='c76dd068fa317c38808f6579eca2096884304abaddcb66d32333cf76f9180ae1'
        AND proof @> jsonb_build_object('kind','official_base_v1','studentId',head.owner_id,
          'semesterId',head.semester_id::text,'activityId',head.activity_id,'packageDigest',policy.publication_receipt->>'packageDigest'))
      OR (NOT (proof ? 'kind') AND proof @> jsonb_build_object('version',1,'studentId',head.owner_id,'semesterId',head.semester_id::text,
      'activityId',head.activity_id,'packageDigest',policy.publication_receipt->>'packageDigest',
      'populationRef',policy.publication_receipt->>'populationRef','eligible',true)))$new$);
  IF strpos(ddl,$old$      JOIN public."TrainingEvidenceState" s ON s.record_id::text=decision.basis->'baseProof'->>'recordId'
      JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected appeal-specific evidence join';
  END IF;
  ddl := replace(ddl,$old$      JOIN public."TrainingEvidenceState" s ON s.record_id::text=decision.basis->'baseProof'->>'recordId'
      JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)$old$,$new$      LEFT JOIN public."TrainingEvidenceState" s ON s.record_id::text=decision.basis->'baseProof'->>'recordId'
      LEFT JOIN public."TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)$new$);
  IF strpos(ddl,$old$        AND (s.activity_id,s.student_user_id,s.semester_id,s.policy_key,s.interpretation_revision)=
          (m.activity_id,c.student_id,m.semester_id,m.policy_key,m.interpretation_revision)
        AND e.revision::text=decision.basis->'baseProof'->>'eventRevision' AND e.effect_status='confirmed'
        AND e.entry->>'kind'='fact_attestation' AND e.entry->'policyProof'=proof$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_request_effect()';
  END IF;
  ddl := replace(ddl,$old$        AND (s.activity_id,s.student_user_id,s.semester_id,s.policy_key,s.interpretation_revision)=
          (m.activity_id,c.student_id,m.semester_id,m.policy_key,m.interpretation_revision)
        AND e.revision::text=decision.basis->'baseProof'->>'eventRevision' AND e.effect_status='confirmed'
        AND e.entry->>'kind'='fact_attestation' AND e.entry->'policyProof'=proof$old$,$new$        AND ((policy.policy_key='hcmus-1028-2020-handbook-b1' AND policy.publication_receipt->>'packageDigest'='c76dd068fa317c38808f6579eca2096884304abaddcb66d32333cf76f9180ae1'
          AND proof->>'kind'='official_base_v1' AND proof->>'registrationId'=reg.registration_id::text
          AND decision.basis->'baseProof'=jsonb_build_object('officialBase',proof)
          AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(jsonb_build_object(
            'studentId',c.student_id,'ruleKey',m.rule_key,'officialBase',proof)))
        OR (m.policy_key<>'hcmus-1028-2020-handbook-b1' AND
          (s.activity_id,s.student_user_id,s.semester_id,s.policy_key,s.interpretation_revision)=
          (m.activity_id,c.student_id,m.semester_id,m.policy_key,m.interpretation_revision)
        AND e.revision::text=decision.basis->'baseProof'->>'eventRevision' AND e.effect_status='confirmed'
        AND e.entry->>'kind'='fact_attestation' AND e.entry->'policyProof'=proof))$new$);
  IF strpos(ddl,$old$            AND ((c.origin='participation' OR m.rule_key='2.2.course-feedback') AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(
              jsonb_build_object('studentId',c.student_id,'ruleKey',m.rule_key,'state','effective','points',t.points_awarded,
                'recordId',s.record_id::text,'eventRevision',e.revision))$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for check_declarative_request_effect()';
  END IF;
  ddl := replace(ddl,$old$            AND ((c.origin='participation' OR m.rule_key='2.2.course-feedback') AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(
              jsonb_build_object('studentId',c.student_id,'ruleKey',m.rule_key,'state','effective','points',t.points_awarded,
                'recordId',s.record_id::text,'eventRevision',e.revision))$old$,$new$            AND ((c.origin='participation' OR m.rule_key='2.2.course-feedback') AND (proof->>'kind'='official_base_v1' AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(
              jsonb_build_object('studentId',c.student_id,'ruleKey',m.rule_key,'state','effective','points',t.points_awarded,'officialBase',proof))
              OR v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(
              jsonb_build_object('studentId',c.student_id,'ruleKey',m.rule_key,'state','effective','points',t.points_awarded,
                'recordId',s.record_id::text,'eventRevision',e.revision)))$new$);
  EXECUTE ddl;

  ddl := pg_get_functiondef('public.p1_assert_legacy_score_mutable(bigint)'::regprocedure);
  IF strpos(ddl,$old$THEN e.entry->'policyProof' END AS proof$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected guard shape for p1_assert_legacy_score_mutable(bigint)';
  END IF;
  ddl := replace(ddl,$old$THEN e.entry->'policyProof' END AS proof$old$,$new$THEN coalesce(base.entry->'officialBase',e.entry->'policyProof') END AS proof$new$);
  EXECUTE ddl;

END;
$b1$;

INSERT INTO public.schema_migrations(name) VALUES ('058_official_base_lineage');
COMMIT;
