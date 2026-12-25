import type { PoolClient } from 'pg';
import { readOwnedScoreProof, type ApprovedPolicySourceReader, type ApprovedPolicySources } from '../repositories/OwnedTrainingPolicyScoreRepository.ts';
import { hasConsistentAdjustments } from '../repositories/ParticipationRepository.ts';
import type { ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';
import { readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { hasCompleteScoringInventory, hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { policyOccurrenceEntitlementRef } from './TrainingPolicyOccurrence.ts';

type DecisionRow = {
	kind: ManagedRequest['kind']; semesterId: string; activityId: string | null; reviewer: string;
	effectRef: string | null; complete: boolean; basis: {
		appealId?: string; recognitionId?: string; scoreId?: string; semesterId?: string; occurrenceRef?: string;
		entitlementRef?: string; interpretationRevision?: string; policyApprovalRef?: string; policyKey?: string; ruleKey?: string;
		rule?: { policyKey: string; ruleKey: string }; points?: number; requiredSessionsMet?: boolean; firstRoundCompleted?: boolean;
		officialVersion?: number; officialAuditId?: string; participationId?: string; registrationId?: string;
		after?: { recordId: string; revision: number };
	} | null;
};
type Snapshot = Parameters<ApprovedPolicySourceReader>[3];
const unavailable = [{ status:'unavailable',reason:'request_scoring_context_unavailable' }] as const;
const evidenceRef = /^training-evidence:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}):([1-9]\d*)$/;
const activityRef = /^activity-base:([1-9]\d*)$/;

/** Called only after the request owner or scoped Manager is authorized. Score details use the same opaque IDs. */
export function requestContributionRef(kind: ManagedRequest['kind'], effectRef: string | null) {
	if (!effectRef) return null;
	if (kind === 'external_recognition' && /^recognition:[1-9]\d*$/.test(effectRef) ||
		kind === 'activity_score_appeal' && activityRef.test(effectRef)) {
		return fingerprint(['approved:'+effectRef]);
	}
	const record = kind === 'non_activity_score_appeal' && evidenceRef.exec(effectRef);
	return record ? fingerprint(['evidence:'+record[1]]) : null;
}

async function mayRead(db: PoolClient, names: readonly string[]) {
	const { rows:[access] } = await db.query<{ complete:boolean }>(`
		SELECT bool_and(coalesce(has_table_privilege(relation,'SELECT') AND NOT row_security_active(relation),false)) AS complete
		FROM (SELECT to_regclass(format('%I',name)) AS relation FROM unnest($1::text[]) AS name) objects
	`,[names]);
	return access.complete;
}

/** Consume only the authorized owner's approved decisions on UC-24's existing snapshot. */
export const readRequestScoringContext: ApprovedPolicySourceReader = async (db,studentId,semesterId,snapshot) => {
	const { rows:[storage] } = await db.query<{ head:boolean; decision:boolean }>(`
		SELECT to_regclass('"ManagedRequest"') IS NOT NULL AS head,
			to_regclass('"ManagedRequestDecision"') IS NOT NULL AS decision`);
	if (!storage.head && !storage.decision) return { effects:[] };
	const routine = await hasScoringRoutine(db,'public.phase_d_approved_request_effects(text,integer)')
		? 'phase_d_approved_request_effects'
		: await hasScoringRoutine(db,'public.phase_d_owned_scoped_effects(text,integer)') ? 'phase_d_owned_scoped_effects' : null;
	if (!routine && !await mayRead(db,['ManagedRequest','ManagedRequestDecision','ManagedRequestAssignment','AuditLog'])) {
		const proof = await readOwnedScoreProof(db,studentId);
		if (proof?.approved_request_exists === false) return { effects:[] };
		return { effects:[],findings:unavailable };
	}
	const { rows: decisions } = await db.query<DecisionRow>(routine
		? `SELECT * FROM public.${routine}($1,$2)` : `
		SELECT h.kind,h.semester_id::text AS "semesterId",h.activity_id AS "activityId",
			d.reviewer_id AS reviewer,d.effect_ref AS "effectRef",d.basis,
			coalesce(h.status='approved' AND d.outcome='approved' AND d.disposition='approved'
				AND d.revision=h.current_revision AND a.end_reason='decision' AND a.ended_at IS NOT NULL
				AND EXISTS (SELECT FROM "AuditLog" log
					WHERE log.entity_type='ManagedRequest' AND log.entity_id=h.request_id::text AND log.action='request.approve'
						AND log.actor_user_id=d.reviewer_id AND log.after_values->>'effectRef'=d.effect_ref),false) AS complete
		FROM "ManagedRequest" h LEFT JOIN "ManagedRequestDecision" d USING(request_id)
		LEFT JOIN "ManagedRequestAssignment" a ON (a.request_id,a.assignment_id,a.manager_id)=(d.request_id,d.assignment_id,d.reviewer_id)
		WHERE h.owner_id=$1 AND (h.status='approved' OR d.outcome='approved')
			AND (h.semester_id=$2 OR h.kind='external_recognition')
		ORDER BY h.request_id`,[studentId,semesterId]);
	const sources: { effects: ApprovedPolicySources['effects'][number][];
		evidenceProvenance: NonNullable<ApprovedPolicySources['evidenceProvenance']>[number][];
		findings: NonNullable<ApprovedPolicySources['findings']>[number][] } = { effects:[],evidenceProvenance:[],findings:[] };
	const uses = new Map<string,number>();
	for (const { effectRef } of decisions) {
		if (effectRef) uses.set(effectRef,(uses.get(effectRef) ?? 0)+1);
	}
	const heldNative = { scoreIds:[] as string[],evidence:[] as { recordId:string; revision:number }[] };
	// Recognition resolves each exact historical binding below. The interpreter
	// checks the complete metadata fingerprint even when catalogue RLS is on.
	const recognitionAccess = !decisions.some(row => row.kind === 'external_recognition') ||
		await hasCompleteScoringInventory(db,[studentId],['RecognitionEntitlement','Recognition','RecognitionRequestDetail','Appeal','TrainingScore','ScoreChange','ScoreAdjustment',
			'SemesterTrainingPolicy']);
	const activityAccess = !decisions.some(row => row.kind === 'activity_score_appeal') ||
		await hasCompleteScoringInventory(db,[studentId],['ActivityScoreAwardClaim','TrainingScore','Participation','Registration','ParticipationListVersion','Appeal']);
	const evidenceAccess = !decisions.some(row => row.kind === 'non_activity_score_appeal') ||
		await hasCompleteScoringInventory(db,[studentId],['TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview']);
	const bindings = new Map([[semesterId,snapshot.binding]]);

	for (const row of decisions) {
		const currentTerm = row.semesterId === semesterId;
		const allowed = { external_recognition:recognitionAccess,activity_score_appeal:activityAccess,non_activity_score_appeal:evidenceAccess };
		const hold = (reason = 'invalid_request_effect') => {
			if (!currentTerm) return;
			sources.findings.push({ status:'integrity_exception',reason });
			const ref = row.effectRef ?? '';
			if (row.kind === 'activity_score_appeal') {
				const score = activityRef.exec(ref);
				if (score) heldNative.scoreIds.push(score[1]);
			} else if (row.kind === 'non_activity_score_appeal') {
				const record = evidenceRef.exec(ref);
				if (record) heldNative.evidence.push({ recordId:record[1],revision:Number(record[2]) });
			}
		};
		if (!allowed[row.kind]) {
			if (currentTerm) sources.findings.push(...unavailable);
			continue;
		}
		if (!row.complete || !row.basis || !row.effectRef || !requestContributionRef(row.kind,row.effectRef) || uses.get(row.effectRef) !== 1) {
			hold();
			continue;
		}
		if (row.kind === 'external_recognition') {
			if (!bindings.has(row.semesterId)) bindings.set(row.semesterId,await readHistoricalTrainingPolicy(db,row.semesterId));
			const binding = bindings.get(row.semesterId)!;
			if (binding.kind !== 'resolved') {
				if (currentTerm) sources.findings.push(...unavailable);
				continue;
			}
			const effect = await recognitionEffect(db,studentId,row,snapshot,binding);
			if (typeof effect === 'string') hold(effect);
			else sources.effects.push(effect);
		} else if (row.kind === 'activity_score_appeal') {
			const result = await checkActivityEffect(db,studentId,row,snapshot);
			if (result) hold(result);
		} else {
			const effect = await checkEvidenceEffect(db,studentId,row);
			if (!effect) hold();
			else if (snapshot.evidence.some(record => record.recordId === effect.recordId && record.revision === effect.revision)) {
				sources.evidenceProvenance.push(effect);
			}
		}
	}
	return { ...sources,heldNative };
};

async function recognitionEffect(db: PoolClient, studentId: string, decision: DecisionRow, snapshot: Snapshot,
	historical: Extract<Snapshot['binding'],{ kind:'resolved' }>): Promise<ApprovedPolicySources['effects'][number] | string> {
	const basis = decision.basis!;
	const award = snapshot.awards.find(item => item.id === basis.scoreId && item.recognitionId === basis.recognitionId);
	const rule = historical.policy.rules.get(basis.rule?.ruleKey ?? '');
	const { binding } = historical;
	if (!award || !rule || rule.scope !== 'occurrence' || award.activityId || !basis.occurrenceRef || !Number.isSafeInteger(basis.points) ||
		award.semesterId !== decision.semesterId || award.targetSemesterId !== decision.semesterId ||
		decision.effectRef !== 'recognition:'+basis.recognitionId || basis.semesterId !== decision.semesterId ||
		basis.rule?.policyKey !== binding.policyKey || basis.interpretationRevision !== binding.interpretationRevision ||
		basis.policyApprovalRef !== binding.approvalRef ||
		basis.entitlementRef !== policyOccurrenceEntitlementRef(studentId,basis.occurrenceRef,rule.group) ||
		basis.points! < 0 || (rule.requiresSessions && basis.requiredSessionsMet !== true) ||
		(rule.config?.eligibility === 'first_round' && basis.firstRoundCompleted !== true)) return 'invalid_request_effect';
	const linked = await db.query(`SELECT FROM "RecognitionEntitlement" m JOIN "TrainingScore" t USING (score_id)
		JOIN "Recognition" r USING (recognition_id) JOIN "Appeal" a USING (appeal_id)
		JOIN "RecognitionRequestDetail" detail USING (appeal_id)
		WHERE m.score_id=$1 AND m.student_id=$2 AND m.occurrence_ref=$3 AND m.entitlement_ref=$4
			AND (m.policy_key,m.interpretation_revision,m.rule_key)=($5,$6,$7)
			AND r.recognition_id::text=$8 AND a.appeal_id::text=$9 AND r.student_user_id=$2 AND a.submitted_by_user_id=$2
			AND a.status='approved' AND a.type='recognition' AND a.activity_id IS NULL
			AND r.verified_by_user_id=$10 AND a.reviewed_by_user_id=$10 AND t.awarded_by_user_id=$10
			AND NOT detail.is_internal AND r.occurred_at=detail.occurred_at AND isfinite(r.occurred_at)
			AND detail.target_semester_id=t.semester_id AND t.weighted_points=t.base_points AND t.base_points=$11::numeric
	`,[award.id,studentId,basis.occurrenceRef,basis.entitlementRef,binding.policyKey,binding.interpretationRevision,
		rule.key,basis.recognitionId,basis.appealId,decision.reviewer,basis.points]);
	if (!linked.rowCount) return 'invalid_request_effect';
	if (award.changeCount && !await hasConsistentAdjustments(db,award.id,null,studentId,award.rawPoints)) return 'effective_amount_requires_review';
	return { sourceId:decision.effectRef!,entitlementRef:basis.entitlementRef,approvalRef:'appeal:'+basis.appealId,
		policyKey:binding.policyKey,interpretationRevision:binding.interpretationRevision,
		kind:'approved_recognition',rawPoints:award.rawPoints,effectivePoints:award.awardedPoints,adjustments:award.adjustments,
		legacyScoreId:award.id,input:{ id:decision.effectRef!,studentId,semesterId:decision.semesterId,state:'confirmed',
			provenance:'verified',eligibility:'verified',occurrenceRef:basis.occurrenceRef,requiredSessionsMet:basis.requiredSessionsMet,
			firstRoundCompleted:basis.firstRoundCompleted,
			entry:{ kind:'rule',ruleKey:rule.key,points:rule.points === null ? basis.points : undefined } } };
}

async function checkActivityEffect(db: PoolClient, studentId: string, row: DecisionRow, snapshot: Snapshot) {
	const basis = row.basis!;
	const award = snapshot.awards.find(item => item.id === basis.scoreId && item.claimOrigin === 'internal_appeal' &&
		item.activityId === row.activityId && item.semesterId === row.semesterId);
	if (!award || row.effectRef !== 'activity-base:'+award.id) return 'invalid_request_effect';
	const alias = snapshot.mappedActivityAwards.find(effect => effect.legacyScoreId === award.id && effect.kind === 'approved_appeal');
	if (!alias && award.changeCount) return 'effective_amount_requires_review';
	if (!alias || alias.policyKey !== basis.policyKey || alias.interpretationRevision !== basis.interpretationRevision ||
		alias.approvalRef !== basis.policyApprovalRef || alias.input.entry.kind !== 'rule' || alias.input.entry.ruleKey !== basis.ruleKey) {
		return 'invalid_request_effect';
	}
	const { rowCount } = await db.query(`SELECT FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" t USING (score_id)
		JOIN "Appeal" a USING (appeal_id)
		JOIN "Participation" p USING (participation_id) JOIN "Registration" r ON r.registration_id=p.registration_id
		JOIN "ParticipationListVersion" v ON v.activity_id=c.activity_id
		WHERE c.score_id=$1 AND c.student_id=$2 AND c.activity_id=$3 AND c.appeal_id::text=$4
			AND r.user_id=$2 AND r.activity_id=$3 AND v.scoring_semester_id=$5
			AND p.participation_id::text=$6 AND r.registration_id::text=$7 AND v.version::text=$8 AND v.audit_id::text=$9
			AND a.reviewed_by_user_id=$10 AND t.awarded_by_user_id=$10
	`,[award.id,studentId,row.activityId,basis.appealId,row.semesterId,basis.participationId,basis.registrationId,
		String(basis.officialVersion),basis.officialAuditId,row.reviewer]);
	return rowCount === 1 ? undefined : 'invalid_request_effect';
}

async function checkEvidenceEffect(db: PoolClient, studentId: string, row: DecisionRow) {
	const { rows:[event] } = await db.query<{ recordId:string; revision:number }>(`
		SELECT s.record_id::text AS "recordId",e.revision
		FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e USING (record_id)
		JOIN "TrainingEvidenceReview" r USING (review_id)
		WHERE s.student_user_id=$1 AND s.semester_id=$2 AND s.activity_id IS NULL AND r.activity_id IS NULL
			AND r.semester_id=s.semester_id AND r.faculty_id=$4::jsonb#>>'{scope,facultyId}'
			AND r.policy_key=s.policy_key AND s.policy_key=$4::jsonb->>'policyKey'
			AND r.interpretation_revision=s.interpretation_revision AND s.interpretation_revision=$4::jsonb->>'interpretationRevision'
			AND e.actor_user_id=$3 AND e.revision <= s.current_revision
			AND s.record_id::text=$4::jsonb#>>'{after,recordId}' AND e.revision::text=$4::jsonb#>>'{after,revision}'
			AND e.effect_status=$4::jsonb#>>'{after,status}'
			AND e.points::text IS NOT DISTINCT FROM ($4::jsonb#>>'{after,points}')
			AND e.rule_key IS NOT DISTINCT FROM ($4::jsonb#>>'{after,ruleKey}')
			AND e.evidence_id::text IS NOT DISTINCT FROM ($4::jsonb#>>'{after,evidenceId}')
			AND e.entry IS NOT DISTINCT FROM nullif($4::jsonb#>'{after,entry}','null'::jsonb)
			AND (NOT ($4::jsonb ? 'policyProof') OR e.entry->'policyProof'=$4::jsonb->'policyProof')
			AND e.review_id::text=$4::jsonb#>>'{afterProof,reviewId}' AND e.audit_id::text=$4::jsonb#>>'{afterProof,auditId}'
			AND r.confirmation_key='requests-uc33:'||r.review_id::text
			AND r.receipt->'rows' @> jsonb_build_array(jsonb_build_object('recordId',s.record_id::text,'revision',e.revision,'changed',true))
			AND $5='training-evidence:'||s.record_id::text||':'||e.revision::text
	`,[studentId,row.semesterId,row.reviewer,JSON.stringify(row.basis),row.effectRef]);
	return event && { ...event, ...(row.basis?.requiredSessionsMet === true && { requiredSessionsMet:true }),
		...(row.basis?.firstRoundCompleted === true && { firstRoundCompleted:true }) };
}
