import type { PoolClient } from 'pg';
import { readOfficialAwardEvidence } from '../services/ActivityAwardEligibility.ts';
import { activityPolicyEntitlementRef } from '../services/TrainingPolicyOccurrence.ts';
import type { PolicyInterpretation } from '../services/TrainingPolicyInterpretation.ts';
import { hasConsistentAdjustments } from './ParticipationRepository.ts';
import { readEffectiveTrainingEvidence, type CurrentTrainingEvidence } from './TrainingEvidenceRepository.ts';
import { readHistoricalTrainingPolicy } from './TrainingPolicyRepository.ts';
import { hasCompleteScoringInventory, hasScoringRoutine } from './ScoringInventory.ts';
import type { ClassificationContext, EffectivePolicyInput, Orientation } from '../services/TrainingPolicyEvaluator.ts';

export type PolicyContributionSource = 'base_award' | 'additional_award' | 'non_activity' | 'approved_appeal' | 'approved_recognition';

export interface ApprovedPolicyEffect {
	sourceId: string;
	entitlementRef: string;
	approvalRef: string;
	policyKey: string;
	interpretationRevision: string;
	kind: Exclude<PolicyContributionSource, 'non_activity' | 'additional_award'>;
	input: EffectivePolicyInput;
	rawPoints: string;
	effectivePoints: string;
	adjustments: readonly { id: string; delta: string }[];
	legacyScoreId?: string;
	linkedEvidenceId?: string;
}

export interface ApprovedPolicySources {
	effects: readonly ApprovedPolicyEffect[];
	/** Attribution of a native UC-22 revision. The current record remains its only scoring input. */
	evidenceProvenance?: readonly { recordId: string; revision: number; requiredSessionsMet?: boolean; firstRoundCompleted?: boolean }[];
	heldNative?: {
		scoreIds: readonly string[];
		evidence: readonly { recordId: string; revision: number }[];
	};
	findings?: readonly { status: 'unavailable' | 'integrity_exception'; reason: string }[];
	/** Supplied only when the owner can establish applicability or a required assessment. */
	orientation?: Orientation;
	requiredGroups?: readonly string[];
}

/** H and Function 10 supply approved mappings/effects on the same owned read transaction. */
export type ApprovedPolicySourceReader = (db: PoolClient, studentId: string, semesterId: string, snapshot: {
	binding: OwnedTrainingPolicySnapshot['binding'];
	evidence: readonly CurrentTrainingEvidence[];
	awards: readonly LegacyAward[];
	mappedActivityAwards: readonly ApprovedPolicyEffect[];
}) => Promise<ApprovedPolicySources>;

export interface LegacyAward {
	id: string;
	semesterId: string;
	targetSemesterId: string | null;
	activityId: string | null;
	recordedOn?: string;
	recognitionId: string | null;
	participationActive: boolean;
	claimState: 'claimed' | 'quarantined' | null;
	claimScoreId: string | null;
	claimOrigin: 'participation' | 'internal_appeal' | null;
	rawPoints: string;
	awardedPoints: string;
	changeCount: number;
	adjustments: { id: string; delta: string; old: string; next: string }[];
}

interface LinkedEvidence {
	id: string;
	studentId: string;
	semesterId: string;
	activityId: string | null;
	policyKey: string;
	ruleKey: string;
	points: string | null;
	occurrenceKey: string;
	ref: string;
	status: string;
	actor: string | null;
	eventActor: string;
	attestation?: string | null;
	reviewId: string;
}

export interface OwnedTrainingPolicySnapshot {
	binding: Awaited<ReturnType<typeof readHistoricalTrainingPolicy>>;
	evidence: readonly (CurrentTrainingEvidence & { recordedOn?: string })[];
	links: ReadonlyMap<string, LinkedEvidence>;
	awards: readonly LegacyAward[];
	context?: ClassificationContext;
	activityVersions?: Awaited<ReturnType<typeof readOfficialAwardEvidence>>;
	approved: ApprovedPolicySources;
	unavailable: string[];
}

export async function readOwnedScoreProof(db: PoolClient, studentId: string) {
	const { rows:[capability] } = await db.query<{ available:boolean }>(`
		SELECT coalesce(has_function_privilege(to_regprocedure('public.phase_c_owned_score_proof(text)'), 'EXECUTE'),false) AS available`);
	if (!capability.available) return null;
	const { rows:[proof] } = await db.query<{ evidence_count:string; approved_request_exists:boolean }>(
		'SELECT * FROM public.phase_c_owned_score_proof($1)',[studentId]);
	return proof ?? null;
}

/** No actor or semester filtering is accepted for legacy/evidence candidates until cross-term integrity is checked. */
export async function readOwnedTrainingPolicySnapshot(db: PoolClient, studentId: string, semesterId: string,
	approvedReader?: ApprovedPolicySourceReader): Promise<OwnedTrainingPolicySnapshot> {
	const names = ['SemesterTrainingPolicy','TrainingPolicy','TrainingPolicySection','TrainingPolicyRule',
		'TrainingPolicyEvidence','TrainingAssessmentContext','TrainingEvidenceState','TrainingEvidenceEvent',
		'TrainingScore','Participation','Registration','Activity','ActivityScoreAwardClaim','Recognition','Appeal',
		'ScoreAdjustment','ScoreChange','ActivityTrainingPolicy','TrainingScoreRuleLink','ParticipationListVersion'];
	const { rows: grants } = await db.query<{ name: string; readable: boolean; protected: boolean }>(`
		SELECT name, coalesce(has_table_privilege(to_regclass(format('%I',name)),'SELECT') OR
			(name = 'TrainingAssessmentContext' AND (SELECT bool_and(has_column_privilege(
				to_regclass(format('%I',name)), column_name, 'SELECT'))
				FROM unnest(ARRAY['student_user_id','semester_id','discipline','disability','suspended','expelled','verified_at']) AS column_name)),
			false) AS readable,
			coalesce(row_security_active(to_regclass(format('%I',name))),false) AS protected
		FROM unnest($1::text[]) AS name`, [names]);
	const access = new Set(grants.filter(row => row.readable).map(row => row.name));
	const can = (...relations: string[]) => relations.every(relation => access.has(relation));
	const binding = can('SemesterTrainingPolicy','TrainingPolicy','TrainingPolicySection','TrainingPolicyRule')
		? await readHistoricalTrainingPolicy(db,semesterId) : { kind:'unavailable',reason:'missing' } as const;
	const unavailable: string[] = [];
	if (await hasScoringRoutine(db,'public.phase_d_score_inventory_reference(text)') &&
		!await hasCompleteScoringInventory(db,[studentId],['TrainingScore','TrainingEvidenceState','TrainingEvidenceEvent'])) {
		return { binding,evidence:[],links:new Map(),awards:[],context:undefined,unavailable:['evidence_reader_incomplete'],
			activityVersions:new Map(),approved:{ effects:[] } };
	}
	let evidence: (CurrentTrainingEvidence & { recordedOn: string })[] = [];
	const links = new Map<string, LinkedEvidence>();
	if (can('TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence')) {
		const { rows: terms } = await db.query<{ id: string }>(`
			SELECT DISTINCT semester_id::text AS id FROM "TrainingEvidenceState" WHERE student_user_id=$1
		`, [studentId]);
		for (const term of terms) evidence.push(...await readEffectiveTrainingEvidence(db,studentId,term.id,true));
		if (grants.some(relation => relation.protected && ['TrainingEvidenceState','TrainingEvidenceEvent'].includes(relation.name))) {
			const proof = await readOwnedScoreProof(db,studentId);
			if (!proof || BigInt(proof.evidence_count) !== BigInt(evidence.length)) {
				evidence.length = 0;
				unavailable.push('evidence_reader_incomplete');
			}
		}
		evidence = evidence.filter(row => row.entry?.kind !== 'fact_attestation');
		const { rows } = await db.query<LinkedEvidence>(`
			SELECT payload.evidence_id::text AS id,student_user_id AS "studentId",semester_id::text AS "semesterId",
				activity_id AS "activityId",payload.policy_key AS "policyKey",payload.rule_key AS "ruleKey",reviewed_points::text AS points,
				occurrence_key AS "occurrenceKey",evidence_ref AS ref,payload.status,verified_by_user_id AS actor,
				event.actor_user_id AS "eventActor",event.review_id::text AS "reviewId",event.reason AS attestation
			FROM "TrainingPolicyEvidence" payload JOIN "TrainingEvidenceEvent" event USING (evidence_id)
			WHERE student_user_id=$1 AND evidence_id=ANY($2::bigint[])
		`, [studentId,evidence.flatMap(row=>row.evidenceId ? [row.evidenceId] : [])]);
		for (const row of rows) links.set(row.id,row);
	} else unavailable.push('evidence_reader_unavailable');
	let awards: LegacyAward[] = [];
	if (can('TrainingScore','Participation','Registration','Activity','Recognition','Appeal','ScoreAdjustment','ScoreChange')) {
		const claim = can('ActivityScoreAwardClaim');
		({ rows: awards } = await db.query<LegacyAward>(`
			SELECT t.score_id::text AS id,t.semester_id::text AS "semesterId",rec.recognition_id::text AS "recognitionId",
				to_char(t.awarded_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS "recordedOn",
				coalesce(r.activity_id,ap.activity_id,linked.activity_id) AS "activityId",
				coalesce(to_jsonb(a)->>'scoring_semester_id',rec.semester_id::text) AS "targetSemesterId",
				coalesce(p.participation_id IS NOT NULL AND p.verified_at IS NOT NULL
					AND to_jsonb(p)->>'invalidated_at' IS NULL AND r.status='confirmed',false) AS "participationActive",
				${claim ? 'c.state AS "claimState",c.score_id::text AS "claimScoreId",c.origin AS "claimOrigin"'
					: 'NULL AS "claimState",NULL AS "claimScoreId",NULL AS "claimOrigin"'},
				t.base_points::text AS "rawPoints",t.points_awarded::text AS "awardedPoints",
				(SELECT count(*)::int FROM "ScoreChange" WHERE score_id=t.score_id) AS "changeCount",
				coalesce((SELECT jsonb_agg(jsonb_build_object('id',sa.adjustment_id::text,'delta',sa.delta::text,
					'old',sc.old_points::text,'next',sc.new_points::text) ORDER BY sc.changed_at,sc.change_id)
					FROM "ScoreAdjustment" sa JOIN "ScoreChange" sc USING (change_id,score_id)
					WHERE sa.score_id=t.score_id),'[]') AS adjustments
			FROM "TrainingScore" t LEFT JOIN "Participation" p USING (participation_id)
			LEFT JOIN "Registration" r ON r.registration_id=p.registration_id
			LEFT JOIN "Activity" a ON a.activity_id=r.activity_id
			LEFT JOIN "Recognition" rec USING (recognition_id) LEFT JOIN "Appeal" ap ON ap.appeal_id=rec.appeal_id
			LEFT JOIN "Registration" linked ON linked.registration_id=ap.registration_id
			${claim ? 'LEFT JOIN "ActivityScoreAwardClaim" c ON c.student_id=$1 AND c.activity_id=r.activity_id' : ''}
			WHERE r.user_id=$1 OR rec.student_user_id=$1
		`, [studentId]));
	} else unavailable.push('award_reader_unavailable');
	const mapped = binding.kind === 'resolved' && can('ActivityTrainingPolicy','TrainingScoreRuleLink','ActivityScoreAwardClaim')
		? await readMappedActivityAwards(db,studentId,semesterId,binding.policy,awards) : [];
	const owner = approvedReader ? await approvedReader(db,studentId,semesterId,{ binding,evidence,awards,mappedActivityAwards:mapped }) : { effects:[] };
	const { rows: [context] } = can('TrainingAssessmentContext') ? await db.query<ClassificationContext>(`
		SELECT discipline,disability,suspended,expelled
			${binding.kind === 'resolved' && binding.policy.config ? ',handbook_status AS "handbookStatus"' : ''}
		FROM "TrainingAssessmentContext"
		WHERE student_user_id=$1 AND semester_id=$2 AND isfinite(verified_at)
	`, [studentId,semesterId]) : { rows: [] };
	const activities = [...new Set(evidence.flatMap(row => row.activityId ? [row.activityId] : []))];
	const activityVersions = activities.length && can('ParticipationListVersion','ActivityTrainingPolicy','Activity')
		? await readOfficialAwardEvidence(db,activities) : new Map();
	return { binding,evidence,links,awards,context,unavailable,activityVersions,
		approved: { ...owner,effects:[...mapped,...owner.effects] } };
}


async function readMappedActivityAwards(db: PoolClient, studentId: string, semesterId: string, policy: PolicyInterpretation, awards: readonly LegacyAward[]) {
	if (!awards.length) return [];
	const { rows } = await db.query<{
		scoreId: string; activityId: string; semesterId: string; policyKey: string; revision: string;
		ruleKey: string; approvalRef: string; evidenceId: string | null; origin: 'participation' | 'internal_appeal';
	}>(`
		SELECT m.score_id::text AS "scoreId",m.activity_id AS "activityId",m.semester_id::text AS "semesterId",
			m.policy_key AS "policyKey",m.interpretation_revision AS revision,m.rule_key AS "ruleKey",
			b.approval_ref AS "approvalRef",m.evidence_id::text AS "evidenceId",c.origin
		FROM "TrainingScoreRuleLink" m JOIN "ActivityTrainingPolicy" b USING (activity_id,semester_id,policy_key,interpretation_revision)
		JOIN "ActivityScoreAwardClaim" c USING (activity_id,score_id)
		JOIN "TrainingScore" t USING (score_id)
		WHERE m.score_id=ANY($1::bigint[]) AND c.student_id=$2 AND m.semester_id=$3
			AND c.state='claimed' AND (c.origin='participation' OR (c.origin='internal_appeal' AND EXISTS (
				SELECT FROM "Appeal" ap WHERE ap.appeal_id=c.appeal_id AND ap.status='approved'
					AND ap.activity_id=c.activity_id AND ap.submitted_by_user_id=c.student_id
					AND ap.type='score_correction' AND ap.issue_type='missing_score'
			)))
			AND b.published_at <= t.awarded_at AND c.approval_ref=b.approval_ref AND b.base_rule_key=m.rule_key
			AND (t.policy_version_id,t.criterion_id,t.semester_id) = (b.policy_version_id,b.criterion_id,b.semester_id)
			AND (c.policy_version_id,c.criterion_id,c.semester_id) = (t.policy_version_id,t.criterion_id,t.semester_id)
			AND t.base_points=c.fixed_points AND t.weighted_points=t.base_points
	`, [awards.map(award => award.id),studentId,semesterId]);
	const byScore = new Map(awards.map(award => [award.id,award]));
	const effects: ApprovedPolicyEffect[] = [];
	for (const row of rows) {
		const award = byScore.get(row.scoreId)!;
		const rule = policy.rules.get(row.ruleKey);
		if (!rule || award.activityId !== row.activityId || award.recognitionId || award.targetSemesterId !== row.semesterId) continue;
		if (award.changeCount && !await hasConsistentAdjustments(db,row.scoreId,row.activityId,studentId,award.rawPoints)) continue;
		effects.push({
			sourceId:'activity-base:' + row.scoreId,
			entitlementRef:activityPolicyEntitlementRef(studentId,row.activityId,rule.group),
			legacyScoreId:row.scoreId, linkedEvidenceId:row.evidenceId ?? undefined,
			approvalRef:row.approvalRef, policyKey:row.policyKey, interpretationRevision:row.revision,
			kind:row.origin === 'internal_appeal' ? 'approved_appeal' : 'base_award',
			rawPoints:award.rawPoints, effectivePoints:award.awardedPoints, adjustments:award.adjustments,
			input:{ id:row.scoreId,studentId,semesterId:row.semesterId,state:'confirmed',provenance:'verified',
				eligibility:'verified',occurrenceRef:row.activityId,entry:{ kind:'rule',ruleKey:row.ruleKey } },
		});
	}
	return effects;
}
