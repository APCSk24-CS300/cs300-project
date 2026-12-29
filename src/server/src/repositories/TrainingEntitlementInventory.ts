import type { PoolClient } from 'pg';
import { declarativePolicyEvaluator } from '../services/TrainingPolicyDeclarativeModel.ts';

type RequestEffectBasis = { requestId:string; revision:number; reviewer:string; policyProof:unknown;
	baseProof?:{ recordId:string; eventRevision:number } | { officialBase:import('../services/OfficialBase.ts').OfficialBase }; officialVersion?:number; officialAuditId?:string };

/** Historical identity lookup uses both directions from the selected term. */
export type EntitlementReferences = { activities: string[]; occurrences: string[] };

function inventoryParameters(studentId: string, semesterId: string, history?: EntitlementReferences) {
	return history ? [studentId,semesterId,[...new Set([...history.activities,...history.occurrences])],
		history.occurrences.length > 0,declarativePolicyEvaluator] : [studentId,semesterId];
}

// Only an admitted source rule can establish that a missing occurrence is intentional.
function isSemesterRule(policy: string, rule: string, group?: string) {
	return `EXISTS (
		SELECT FROM "TrainingPolicy" catalogue JOIN "TrainingPolicyRule" stored_rule USING (policy_key)
		CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(catalogue.definition->'groups')='array'
			THEN catalogue.definition->'groups' ELSE '[]'::jsonb END) unit
		WHERE catalogue.policy_key=${policy} AND stored_rule.rule_key=${rule}
		AND catalogue.publication_receipt IS NOT NULL AND unit->>'scope'='semester'
		AND unit->>'key'=stored_rule.metadata#>>'{scoring,group}' ${group ? `AND unit->>'key'=${group}` : ''}
	)`;
}

export async function readEntitlementScores(db: PoolClient, studentId: string, semesterId: string, history?: EntitlementReferences) {
	// A correction's Appeal.score_id points back to an existing score, not to its source.
	const { rows } = await db.query<{ id:string; activityId:string|null; semesterId:string; policyKey:string|null;
		ruleKey:string|null; interpretationRevision:string|null; consistent:boolean; origin:string|null; points:string;
		recognitionId:string|null; occurrenceRef:string|null; entitlementRef:string|null; decision:RequestEffectBasis|null }>(`
		SELECT t.score_id::text AS id,c.activity_id AS "activityId",t.semester_id::text AS "semesterId",
			coalesce(m.policy_key,ent.policy_key) AS "policyKey",coalesce(m.rule_key,ent.rule_key) AS "ruleKey",
			coalesce(m.interpretation_revision,ent.interpretation_revision) AS "interpretationRevision",
			ent.occurrence_ref AS "occurrenceRef",ent.entitlement_ref AS "entitlementRef",
			c.origin,t.points_awarded::text AS points,rec.recognition_id::text AS "recognitionId",
			d.basis || jsonb_build_object('requestId',h.request_id::text,
				'revision',d.revision,'reviewer',d.reviewer_id) AS decision,
			(coalesce(c.state='claimed' AND c.student_id=r.user_id AND c.activity_id=r.activity_id
				AND (c.policy_version_id,c.criterion_id,c.semester_id)=(t.policy_version_id,t.criterion_id,t.semester_id)
				AND c.fixed_points=t.base_points AND t.base_points=t.points_awarded AND t.base_points=t.weighted_points
				AND (m.activity_id,m.semester_id)=(c.activity_id,t.semester_id)
				AND t.recognition_id IS NULL
				AND (c.origin='participation' AND c.appeal_id IS NULL OR c.origin='internal_appeal'
					AND h.kind='activity_score_appeal' AND h.registration_id=r.registration_id
					AND d.basis->>'appealId'=c.appeal_id::text),false)
			OR coalesce(ent.student_id=rec.student_user_id AND h.kind='external_recognition'
				AND d.basis->>'occurrenceRef'=ent.occurrence_ref AND d.basis->>'entitlementRef'=ent.entitlement_ref
				AND d.basis->>'appealId'=rec.appeal_id::text AND t.points_awarded=t.base_points
				AND t.weighted_points=t.base_points,false))
			AND NOT EXISTS (SELECT FROM "ScoreChange" sc WHERE sc.score_id=t.score_id) AS consistent
		FROM "TrainingScore" t
			LEFT JOIN "Participation" p USING (participation_id) LEFT JOIN "Registration" r USING (registration_id)
			LEFT JOIN "Recognition" rec ON rec.recognition_id=t.recognition_id
			LEFT JOIN "Appeal" ap ON ap.appeal_id=rec.appeal_id
			LEFT JOIN "ActivityScoreAwardClaim" c ON c.score_id=t.score_id
			LEFT JOIN "TrainingScoreRuleLink" m ON m.score_id=t.score_id
			LEFT JOIN "RecognitionEntitlement" ent ON ent.score_id=t.score_id
			LEFT JOIN "ManagedRequestDecision" d ON d.effect_ref=CASE WHEN rec.recognition_id IS NOT NULL
				THEN 'recognition:'||rec.recognition_id::text ELSE 'activity-base:'||t.score_id::text END
				AND d.outcome='approved' AND d.reviewer_id=t.awarded_by_user_id AND d.basis->>'scoreId'=t.score_id::text
			LEFT JOIN "ManagedRequest" h ON h.request_id=d.request_id AND h.status='approved' AND h.current_revision=d.revision
				AND h.owner_id=$1 AND h.semester_id=t.semester_id AND h.activity_id IS NOT DISTINCT FROM c.activity_id
			${history ? `
			LEFT JOIN "SemesterTrainingPolicy" term ON term.semester_id=t.semester_id
			LEFT JOIN LATERAL (
				SELECT v.scoring_semester_id,v.snapshot FROM "ParticipationListVersion" v WHERE v.activity_id=c.activity_id
				ORDER BY version DESC LIMIT 1
			) official ON c.origin IN ('participation','internal_appeal')
			LEFT JOIN LATERAL (
				SELECT item->>'state' AS state,coalesce(item->'officialBase',e.entry->'policyProof') AS proof
				FROM jsonb_array_elements(CASE WHEN jsonb_typeof(official.snapshot->'confirmation'->'baseScores')='array'
					THEN official.snapshot->'confirmation'->'baseScores' ELSE '[]'::jsonb END) item
				LEFT JOIN "TrainingEvidenceState" s ON s.record_id::text=item->>'recordId'
					AND (s.student_user_id,s.semester_id,s.activity_id)=(c.student_id,t.semester_id,c.activity_id)
				LEFT JOIN "TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision::text=item->>'eventRevision'
					AND e.effect_status='confirmed'
				WHERE item->>'studentId'=c.student_id
			) native ON true
			` : ''}
			WHERE $1 IN (r.user_id,rec.student_user_id,ap.submitted_by_user_id,c.student_id)
			AND ${history ? `t.semester_id<>$2 AND (
				c.activity_id=ANY($3::text[]) OR r.activity_id=ANY($3) OR m.activity_id=ANY($3) OR ap.activity_id=ANY($3)
				OR ent.occurrence_ref=ANY($3)
				OR d.basis#>>'{policyProof,unit,occurrenceRef}'=ANY($3) OR d.basis#>>'{policyProof,achievementRef}'=ANY($3)
				OR native.proof#>>'{unit,occurrenceRef}'=ANY($3) OR native.proof->>'achievementRef'=ANY($3)
				OR $4 AND (
					rec.recognition_id IS NOT NULL AND (ent.occurrence_ref IS NULL OR
						(term.interpretation_revision=$5 OR ent.interpretation_revision=$5) AND (h.request_id IS NULL OR
							(d.basis#>>'{policyProof,unit,occurrenceRef}') IS DISTINCT FROM ent.occurrence_ref))
					OR rec.recognition_id IS NULL AND (r.activity_id IS NULL OR
						(term.semester_id IS NULL OR term.interpretation_revision=$5 OR m.interpretation_revision=$5)
							AND NOT ${isSemesterRule('term.policy_key','m.rule_key')}
							AND NOT coalesce(c.origin='participation' AND official.scoring_semester_id=t.semester_id
								AND native.state IN ('ineligible','not_applicable','suppressed','duplicate'),false)
							AND NOT coalesce(
								(c.origin='internal_appeal' AND h.request_id IS NOT NULL AND
									nullif(d.basis#>>'{policyProof,unit,occurrenceRef}','') IS NOT NULL)
								OR c.origin='participation' AND nullif(native.proof#>>'{unit,occurrenceRef}','') IS NOT NULL,false))
				)
			)` : 't.semester_id=$2'} ORDER BY t.score_id`, inventoryParameters(studentId,semesterId,history));
	return rows;
}

export async function readEntitlementEvidence(db: PoolClient, studentId: string, semesterId: string, history?: EntitlementReferences) {
	const { rows } = await db.query<{
		id: string; revision: number; semesterId: string; activityId: string | null; group: string; occurrenceRef: string | null;
		policyKey: string; ruleKey: string; reviewId: string; reviewRevision: number; reviewer: string; proof: unknown; matched: boolean;
		interpretationRevision: string; points: number | null; auditId: string;
		candidate: boolean; requestEffect:boolean; unverified:boolean; assessmentProof:boolean;
	}>(`
		SELECT s.record_id::text AS id,e.revision,s.semester_id::text AS "semesterId",s.activity_id AS "activityId",
			s.group_key AS "group",s.occurrence_ref AS "occurrenceRef",s.policy_key AS "policyKey",
			s.interpretation_revision AS "interpretationRevision",e.points,e.audit_id::text AS "auditId",
			coalesce(e.rule_key,e.entry->'policyProof'->>'ruleKey') AS "ruleKey",
			r.review_id::text AS "reviewId",r.revision AS "reviewRevision",e.actor_user_id AS reviewer,
			EXISTS (SELECT FROM "ManagedRequest" h JOIN "ManagedRequestDecision" d USING (request_id)
				WHERE h.kind='non_activity_score_appeal' AND h.owner_id=s.student_user_id AND h.semester_id=s.semester_id
				AND h.status='approved' AND h.current_revision=d.revision AND d.outcome='approved' AND d.reviewer_id=e.actor_user_id
				AND d.effect_ref='training-evidence:'||s.record_id::text||':'||e.revision::text
				AND d.basis->'policyProof'=e.entry->'policyProof' AND d.basis->'afterProof'->>'reviewId'=e.review_id::text
				AND d.basis->'afterProof'->>'auditId'=e.audit_id::text) AS "requestEffect",
			e.effect_status='unknown' AS unverified,
			(e.effect_status='confirmed' AND e.entry->>'kind'='fact_attestation'
				AND e.entry->>'outcome'='not_applicable' AND s.activity_id IS NULL) AS "assessmentProof",
			e.entry->'policyProof' AS proof,EXISTS (
				SELECT FROM jsonb_array_elements(r.reviewed_rows) item
					WHERE item->'policyProof'=e.entry->'policyProof' AND item->'entry'=e.entry AND r.receipt IS NOT NULL
					AND (r.policy_key,r.semester_id,r.interpretation_revision)=(s.policy_key,s.semester_id,s.interpretation_revision)
					AND r.activity_id IS NOT DISTINCT FROM s.activity_id
					AND (e.entry->>'kind'='fact_attestation' OR EXISTS (
						SELECT FROM "TrainingPolicyEvidence" a
						WHERE a.evidence_id=e.evidence_id AND a.status='verified' AND a.reviewed_points=e.points
						AND (a.student_user_id,a.semester_id,a.policy_key,a.rule_key)=(s.student_user_id,s.semester_id,s.policy_key,e.rule_key)
						AND a.activity_id IS NOT DISTINCT FROM s.activity_id AND a.verified_by_user_id=e.actor_user_id
						AND a.occurrence_key='function7:'||s.record_id::text||':'||e.revision::text))
			) AS matched, (e.effect_status='confirmed' AND (e.entry->>'kind' IS DISTINCT FROM 'fact_attestation' OR
				(e.entry->>'outcome'='unavailable' AND (e.entry->'policyProof'->>'lane' IN ('non_activity','reviewed_activity')
					OR e.entry->'policyProof'->>'lane'='base_activity' AND s.activity_id IS NULL)))) AS candidate
		FROM "TrainingEvidenceState" s
		JOIN "TrainingEvidenceEvent" e ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
		JOIN "TrainingEvidenceReview" r ON r.review_id=e.review_id AND r.actor_user_id=e.actor_user_id
		WHERE s.student_user_id=$1
		AND ${history ? `s.semester_id<>$2 AND e.effect_status IN ('confirmed','unknown')
			AND (e.effect_status='unknown' OR e.entry->>'kind' IS DISTINCT FROM 'fact_attestation' OR e.entry->>'outcome'='unavailable')
			AND (s.activity_id=ANY($3::text[]) OR s.occurrence_ref=ANY($3)
				OR e.entry#>>'{policyProof,unit,occurrenceRef}'=ANY($3) OR e.entry#>>'{policyProof,achievementRef}'=ANY($3)
				OR $4 AND (
					s.occurrence_ref IS NULL AND (s.activity_id IS NULL OR s.interpretation_revision=$5)
					OR s.interpretation_revision=$5 AND e.entry#>>'{policyProof,unit,occurrenceRef}' IS DISTINCT FROM s.occurrence_ref
					OR s.interpretation_revision=$5 AND s.group_key='5.2' AND nullif(e.entry#>>'{policyProof,achievementRef}','') IS NULL
				) AND NOT (s.occurrence_ref IS NULL AND e.entry#>>'{policyProof,achievementRef}' IS NULL
					AND ${isSemesterRule('s.policy_key',"coalesce(e.rule_key,e.entry#>>'{policyProof,ruleKey}')",'s.group_key')})
			)` : 's.semester_id=$2'}
		ORDER BY s.record_id`, inventoryParameters(studentId,semesterId,history));
	return rows;
}
