import { canonicalPolicyJson } from './TrainingPolicyJson.ts';
import { usesOfficialBase, officialBaseContext, officialBaseIdentity, matchesOfficialBase, type OfficialBase } from './OfficialBase.ts';
import { scopedFactValue } from './TrainingPolicyFacts.ts';
import { readActivityBinding } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { bindF7ActivityScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import type { PoolClient } from 'pg';
import { hasActivityPolicyAccess, readApprovedActivityBaseConfiguration, readDeclarativeActivityConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { hasConsistentAdjustments } from '../repositories/ParticipationRepository.ts';
import { readParticipationListVersion, type VersionSnapshot } from '../repositories/ParticipationListVersionRepository.ts';
import { readActivityTrainingEvidence, type EvidenceReviewRow, type EvidenceScope } from '../repositories/TrainingEvidenceRepository.ts';
import { readBoundDeclarativeTrainingPolicy, readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { officialPolicyFacts, policyProofContext, readOfficialPolicyFacts, readReviewedPolicyProof, type BoundEvidencePolicy } from './TrainingEvidenceProof.ts';
import { verifiedDesignatedActivitySemester } from '../repositories/SemesterRepository.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { hasVerifiedCancellationCutoff } from './ActivityEligibilityEvidence.ts';
import { attendanceAccess, Function7Error, missing } from './Function7Access.ts';
import { activityPolicyEntitlementRef, isActivityBaseReplacement } from './TrainingPolicyOccurrence.ts';
import { evaluateTrainingPolicy, validateTrainingPolicyEntry, type EffectivePolicyInput } from './TrainingPolicyEvaluator.ts';
import type { Rule } from './TrainingPolicyInterpretation.ts';

type ActivityScope = Extract<EvidenceScope,{ kind:'activity' }>;
type Query = Pick<PoolClient,'query'>;
export type OfficialAwardEvidence = Pick<VersionSnapshot,'participants'> & { sessions:{ sessionId:string }[] };

/** Required-session rules use the complete committed activity schedule. A draft cannot establish eligibility. */
export function activityAwardEligible(rule: Rule, studentId: string, official: OfficialAwardEvidence) {
	if (!rule.requiresSessions) return true;
	const participant = official.participants.find(row => row.student.studentNumber === studentId);
	return !!participant && official.sessions.length > 0 &&
		official.sessions.every(session => participant.attendedSessionIds.includes(session.sessionId));
}

function validOfficialDecision(snapshot:VersionSnapshot, proof:OfficialBase, binding:NonNullable<Awaited<ReturnType<typeof readActivityBinding>>>) {
	if (!snapshot.evidence?.policy?.activityBinding ||
		canonicalPolicyJson(snapshot.evidence.policy.activityBinding) !== canonicalPolicyJson(binding)) return false;
	const rows = snapshot.confirmation?.baseScores?.filter(item => item.studentId === proof.studentId);
	return binding.activityId === proof.activityId && binding.semesterId === proof.semesterId &&
		binding.baseRuleKey === proof.ruleKey && binding.mode === 'required_numeric_base' &&
		rows?.length === 1 && rows[0].ruleKey === proof.ruleKey && !('recordId' in rows[0]) && !('eventRevision' in rows[0]) &&
		matchesOfficialBase(rows[0].officialBase,proof);
}

export function matchesBaseLineage(lineage:{ officialBase?:OfficialBase; recordId?:string; eventRevision?:number } | undefined,
	source:{ officialBase:OfficialBase } | { recordId:string; eventRevision:number }) {
	if (!lineage) return false;
	return 'officialBase' in source ? !('recordId' in lineage) && !('eventRevision' in lineage) && matchesOfficialBase(lineage.officialBase,source.officialBase) :
		!('officialBase' in lineage) && lineage.recordId === source.recordId && lineage.eventRevision === source.eventRevision;
}

/** Authorized official readers and the native writer use this projection with their existing Activity scope. */
export async function readActivityBasePolicyProof(db: PoolClient, activityId: string, studentId: string,
	semesterId: string, policy: string | BoundEvidencePolicy, ruleKey: string, proposed?: OfficialAwardEvidence,
	historic?: { recordId?:string; eventRevision?:number; officialBase?:OfficialBase }) {
	const bound = typeof policy === 'string' ? await readBoundDeclarativeTrainingPolicy(db, semesterId, policy) : policy;
	if (bound.kind !== 'resolved') return { kind: 'unavailable' } as const;
	const policyModel = bound.compiled.interpretation;
	if (usesOfficialBase(policyModel)) {
		const unavailable = { kind:'unavailable' } as const;
		const binding = await readActivityBinding(db,{ activityId,scoringSemesterId:semesterId });
		if (!binding || binding.policyKey !== policyModel.policyKey || binding.baseRuleKey !== ruleKey ||
			binding.mode !== 'required_numeric_base' || binding.interpretationRevision !== bound.binding.interpretationRevision ||
			bound.binding.semesterId !== semesterId || historic?.recordId) return unavailable;
		const version = proposed ? null : await readParticipationListVersion(db,activityId);
		const snapshot = proposed ?? version?.snapshot;
		if (!snapshot) return unavailable;
		const proof = officialBaseIdentity(policyModel,activityId,semesterId,studentId,ruleKey,snapshot);
		if (!proof) return unavailable;
		const official = version ? await readOfficialPolicyFacts(db,activityId,studentId,semesterId) : null;
		if (version && (version.scoringSemesterId !== semesterId || !version.auditId || !version.confirmedByUserId ||
			version.version !== official?.source?.revision || version.evidenceKey !== official.source.evidenceKey ||
			scopedFactValue(official.facts,'participation.officialEligible') !== true ||
			!validOfficialDecision(version.snapshot,proof,binding))) return unavailable;
		if (historic && (!matchesBaseLineage(historic,{ officialBase:proof }) || !('confirmation' in snapshot) || !validOfficialDecision(snapshot as VersionSnapshot,proof,binding))) return unavailable;
		return { kind:'verified', proof, official:official?.source ?? null, lineage:{ officialBase:proof },
			revision:version ? String(version.version) : proof.registrationId, context:officialBaseContext(proof), policy:policyModel } as const;
	}
	if (historic && (!historic.recordId || !historic.eventRevision || historic.officialBase)) return { kind:'unavailable' } as const;
	const { rows } = await db.query<{ proof: unknown; reviewId: string; revision: number; reviewer: string; recordId: string; eventRevision: number }>(`
		SELECT e.entry->'policyProof' AS proof,r.review_id AS "reviewId",r.revision,e.actor_user_id AS reviewer,
			s.record_id AS "recordId",e.revision AS "eventRevision"
		FROM "TrainingEvidenceState" s
		JOIN "TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision=coalesce($7::integer,s.current_revision)
		JOIN "TrainingEvidenceReview" r ON r.review_id=e.review_id AND r.actor_user_id=e.actor_user_id
		WHERE s.activity_id=$1 AND s.student_user_id=$2 AND s.semester_id=$3 AND s.policy_key=$4
			AND ($6::uuid IS NULL OR s.record_id=$6)
			AND e.effect_status='confirmed' AND e.entry->>'kind'='fact_attestation'
			AND (e.entry->'policyProof'->>'ruleKey'=$5 OR $5='2.2.course-feedback' AND e.entry->'policyProof'->>'ruleKey'='2.2.confirmed-zero')
			AND e.entry->'policyProof'->>'lane'='base_activity'
			AND r.receipt IS NOT NULL AND EXISTS (
				SELECT FROM jsonb_array_elements(r.reviewed_rows) item WHERE item->'policyProof'=e.entry->'policyProof'
					AND item->'entry'=e.entry
			)`, [activityId, studentId, semesterId, bound.compiled.policyKey, ruleKey,historic?.recordId ?? null,historic?.eventRevision ?? null]);
	if (rows.length !== 1) return { kind: 'unavailable' } as const;
	const row = rows[0];
	let proof;
	try {
		proof = readReviewedPolicyProof(row.proof, bound, { activityId, studentId, semesterId,
			lane:'base_activity',reviewId:row.reviewId,reviewRevision:row.revision,actor:row.reviewer });
	} catch (error) {
		if (!(error instanceof Function7Error)) throw error;
		return { kind:'unavailable' } as const;
	}
	const official = proposed ? { facts:officialPolicyFacts(proposed,studentId), source:null } :
		await readOfficialPolicyFacts(db, activityId, studentId, semesterId);
	if (!proposed && !official.source) return { kind: 'unavailable' } as const;
	return { kind: 'verified', proof, official: official.source, recordId:row.recordId, eventRevision:row.eventRevision,
		lineage:{ recordId:row.recordId,eventRevision:row.eventRevision }, revision:String(row.eventRevision),
		context: policyProofContext(proof, official.facts), policy: bound.compiled.interpretation } as const;
}

export function activityAwardRule(rule: Rule) {
	return rule.scope === 'occurrence' && !rule.override &&
		(!rule.config || rule.config.activityAward === true && rule.config.eligibility !== 'review_required') &&
		(rule.points === null ? rule.maxPoints !== undefined : rule.points >= 0);
}

export async function readActivityAwardScope(db: PoolClient, actor: string, activityId: string, lock: boolean, selected:readonly string[]=[]) {
	const head = await attendanceAccess(db,actor,activityId,lock,'score.submit');
	if (head.officeOverride) return missing();
	if (head.status !== 'completed') throw new Function7Error(409,'INVALID_STATE','The activity must be completed');
 await bindF7ActivityScoringSubjects(db,actor,activityId,selected);
	if (!await hasActivityPolicyAccess(db,['TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview','TrainingPolicyEvidence','ParticipationListVersion',
		'ActivityScoreAwardClaim','TrainingScore','Participation','Registration','ScoreChange','ScoreAdjustment','Appeal'])) {
		throw new Function7Error(503,'EVIDENCE_SCOPE_UNAVAILABLE','Additional Awards storage is unavailable');
	}
	const { rows:[activity] } = await db.query<{ scoringSemesterId:string|null }>(
		'SELECT scoring_semester_id::text AS "scoringSemesterId" FROM "Activity" WHERE activity_id=$1',[activityId]);
	const config = await readDeclarativeActivityConfiguration(db,{ activityId,...activity },lock) ??
		await readApprovedActivityBaseConfiguration(db,{ activityId,...activity },lock);
	if (!config) throw new Function7Error(503,'SCORING_CONFIGURATION_REQUIRED','The approved activity configuration is unavailable');
	if (config.mode === 'participation_only' || config.mode === 'outcome_deferred') {
		const historical = await readHistoricalTrainingPolicy(db,config.semesterId);
		if (historical.kind === 'resolved' && historical.policy.config &&
			!await verifiedDesignatedActivitySemester(db,config.semesterId,activityId)) {
			throw new Function7Error(409,'EVIDENCE_CONFLICT','Verify the activity dates against the scoring semester');
		}
	}
	const official = await readParticipationListVersion(db,activityId);
	if (!official) throw new Function7Error(409,'INVALID_STATE','Confirm the official participation list first');
	if (official.scoringSemesterId !== config.semesterId) {
		throw new Function7Error(409,'EVIDENCE_CONFLICT','The official participation semester differs from the approved binding');
	}
	if (await hasScoringRoutine(db,'public.phase_d_score_inventory_reference(text)') &&
		!await hasVerifiedCancellationCutoff(db,activityId)) {
		throw new Function7Error(409,'ATTENDANCE_EVIDENCE_UNAVAILABLE','The registration cancellation cutoff cannot be verified');
	}
	return { scope:{ kind:'activity',activityId,semesterId:config.semesterId } satisfies ActivityScope, config, official };
}

export async function authorizeActivityAwards(db: PoolClient, actor: string, scope: ActivityScope, rows:readonly EvidenceReviewRow[]=[], selected:readonly string[]=[]) {
	const resolved = await readActivityAwardScope(db,actor,scope.activityId,true,[...rows.map(row=>row.studentId),...selected]);
	if (resolved.scope.semesterId !== scope.semesterId) throw new Function7Error(409,'EVIDENCE_CONFLICT','The activity semester changed');
	return JSON.stringify(resolved.config.mode === 'declarative_activity'
		? [resolved.config.binding, resolved.official.version, resolved.official.evidenceKey] : resolved.config.binding);
}

/** Recheck selected rows after Activity and the shared occurrence locks are held. */
export async function activityAwardIssues(db: PoolClient, scope: ActivityScope, rows: readonly EvidenceReviewRow[]) {
	const issues = new Map<string,string>();
	const historical = await readHistoricalTrainingPolicy(db,scope.semesterId);
	const official = await readParticipationListVersion(db,scope.activityId);
	if (historical.kind !== 'resolved' || !official || official.scoringSemesterId !== scope.semesterId) {
		throw new Function7Error(503,'SCORING_CONFIGURATION_REQUIRED','Activity award policy or official result is unavailable');
	}
	const policy = historical.policy;
	const { rows:[binding] } = await db.query<{ ruleKey:string|null }>(
		'SELECT base_rule_key AS "ruleKey" FROM "ActivityTrainingPolicy" WHERE activity_id=$1',[scope.activityId]);
	const records = await readActivityTrainingEvidence(db,scope.activityId,scope.semesterId,undefined,true);
	for (const studentId of new Set(rows.map(row => row.studentId))) {
		const work = rows.filter(row => row.studentId === studentId);
		const exists = await db.query('SELECT FROM "Student" WHERE user_id=$1',[studentId]);
		const current = records.filter(row => row.studentId === studentId && row.entry && row.status === 'confirmed');
		const changed = new Set(work.map(row => row.group));
		const { rows: baseCandidates } = await db.query<{ id:string; ruleKey:string; evidenceId:string|null; rawPoints:string; adjusted:boolean }>(`
			SELECT t.score_id::text AS id,m.rule_key AS "ruleKey",m.evidence_id::text AS "evidenceId",
				t.base_points::text AS "rawPoints",EXISTS (SELECT FROM "ScoreChange" WHERE score_id=t.score_id) AS adjusted
			FROM "TrainingScoreRuleLink" m JOIN "TrainingScore" t USING (score_id)
			JOIN "ActivityScoreAwardClaim" c USING (activity_id,score_id)
			JOIN "Participation" p USING (participation_id) JOIN "Registration" r USING (registration_id)
			WHERE m.activity_id=$1 AND m.semester_id=$2 AND c.student_id=$3 AND c.state='claimed'
				AND r.user_id=$3 AND ((c.origin='participation' AND r.status='confirmed' AND p.invalidated_at IS NULL)
					OR (c.origin='internal_appeal' AND EXISTS (
						SELECT FROM "Appeal" ap WHERE ap.appeal_id=c.appeal_id AND ap.status='approved'
							AND ap.activity_id=c.activity_id AND ap.submitted_by_user_id=c.student_id
							AND ap.type='score_correction' AND ap.issue_type='missing_score'
					)))
				AND m.policy_key=$4 AND m.interpretation_revision=$5 AND t.base_points=c.fixed_points
				AND t.weighted_points=t.base_points AND (t.policy_version_id,t.criterion_id,t.semester_id) =
					(c.policy_version_id,c.criterion_id,c.semester_id)
				AND (t.points_awarded=t.base_points OR EXISTS (SELECT FROM "ScoreChange" WHERE score_id=t.score_id))
		`,[scope.activityId,scope.semesterId,studentId,policy.policyKey,policy.revision]);
		const bases: typeof baseCandidates = [];
		for (const base of baseCandidates) {
			if (!base.adjusted || await hasConsistentAdjustments(db,base.id,scope.activityId,studentId,base.rawPoints)) bases.push(base);
		}
		const aliases = new Set(bases.flatMap(base => base.evidenceId ? [base.evidenceId] : []));
		const inputs: EffectivePolicyInput[] = [];
		const add = (id:string, entry:NonNullable<typeof current[number]['entry']>, rule:Rule, base = false) => {
			const eligible = activityAwardEligible(rule,studentId,official.snapshot);
			const replaced = base ? undefined : bases.find(item => isActivityBaseReplacement(policy,item.ruleKey,rule.key));
			inputs.push({ id,studentId,semesterId:scope.semesterId,entry,state:'confirmed',provenance:'verified',
				eligibility:eligible ? 'verified' : 'ineligible',
				requiredSessionsMet:eligible,occurrenceRef:scope.activityId,
				entitlementRef:activityPolicyEntitlementRef(studentId,scope.activityId,rule.group),
				firstRoundCompleted:rule.config?.eligibility === 'first_round' && !base ? true : undefined,
				...(replaced && { replacesId:'base:'+replaced.id }) });
		};
		for (const base of bases) {
			const rule = policy.rules.get(base.ruleKey);
			if (rule) add('base:'+base.id,{ kind:'rule',ruleKey:rule.key },rule,true);
		}
		for (const record of current) {
			const rule = policy.rules.get(record.ruleKey ?? '');
			if (rule && record.entry && !aliases.has(record.evidenceId ?? '') && !changed.has(record.group)) add(record.recordId,record.entry,rule);
		}
		for (const row of work) {
			if (row.operation === 'revoke') continue;
			const validated = validateTrainingPolicyEntry(policy,row.entry);
			if (!exists.rowCount || !row.reason?.trim() || validated.kind !== 'accepted' || !validated.rule ||
				!activityAwardRule(validated.rule) || validated.rule.key === binding?.ruleKey || !activityAwardEligible(validated.rule,studentId,official.snapshot)) {
				issues.set(row.rowId,'Check the student, Manager attestation, base-rule reservation and any required official sessions');
				continue;
			}
			add(row.rowId,row.entry,validated.rule);
		}
		const result = evaluateTrainingPolicy({ policy,studentId,semesterId:scope.semesterId,contributions:inputs,orientation:'not_applicable' });
		const proposed = new Set(work.filter(row => row.operation !== 'revoke').map(row => row.rowId));
		for (const finding of result.issues) {
			if (finding.reason === 'missing_prerequisite') {
				if (finding.id && proposed.has(finding.id)) issues.set(finding.id,'The award prerequisite is not effective');
				else {
					const dependent = current.find(record => record.recordId === finding.id);
					const prerequisite = policy.rules.get(dependent?.ruleKey ?? '')?.requires;
					for (const row of work.filter(row => row.operation !== 'confirm' &&
						current.some(record => record.group === row.group && record.ruleKey === prerequisite))) {
						issues.set(row.rowId,'Review dependent awards together with their prerequisite');
					}
				}
			}
		}
		for (const row of work) if (proposed.has(row.rowId) && result.excludedIds.includes(row.rowId) &&
			!issues.has(row.rowId)) {
			issues.set(row.rowId,'The published policy excludes this award');
		}
	}
	return issues;
}

export async function readOfficialAwardEvidence(db: Query, activityIds: readonly string[]) {
	const { rows } = await db.query<{ activityId:string; semesterId:string; policyKey:string; revision:string; snapshot:OfficialAwardEvidence }>(`
		WITH latest AS (
			SELECT DISTINCT ON (activity_id) activity_id,scoring_semester_id,snapshot
			FROM "ParticipationListVersion" WHERE activity_id=ANY($1::text[]) ORDER BY activity_id,version DESC
		)
		SELECT v.activity_id AS "activityId",v.scoring_semester_id::text AS "semesterId",v.snapshot,
			b.policy_key AS "policyKey",b.interpretation_revision AS revision
		FROM latest v JOIN "ActivityTrainingPolicy" b USING (activity_id) JOIN "Activity" a USING (activity_id)
		WHERE v.scoring_semester_id=b.semester_id AND b.semester_id=a.scoring_semester_id
			AND b.published_at <= statement_timestamp()
	`, [activityIds]);
	return new Map(rows.map(row => [row.activityId,row]));
}
