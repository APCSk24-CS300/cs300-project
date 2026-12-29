import { usesOfficialBase } from './OfficialBase.ts';
import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { courseFeedbackBaseRule, hasActivityPolicyAccess, type ActivityBaseConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { hasCompleteScoringInventory } from '../repositories/ScoringInventory.ts';
import { hasConsistentAdjustments } from '../repositories/ParticipationRepository.ts';
import { readBoundDeclarativeTrainingPolicy, readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import type { EvidenceIdentity, EvidenceReviewRow, EvidenceScope, ReviewedEvidenceRow } from '../repositories/TrainingEvidenceRepository.ts';
import type { PolicyInterpretation } from './TrainingPolicyInterpretation.ts';
import { activityPolicyEntitlementRef, conflictsOnPolicyOccurrence, isActivityBaseReplacement,
	policyOccurrenceEntitlementRef, policyOccurrenceKey } from './TrainingPolicyOccurrence.ts';
import { canonicalPolicyJson } from './TrainingPolicyJson.ts';
import { officialPolicyFacts, policyProofContext, readOfficialPolicyFacts, readReviewedPolicyProof, type BoundEvidencePolicy, type PolicyProof } from './TrainingEvidenceProof.ts';
import { matchesBaseLineage, readActivityBasePolicyProof, type OfficialAwardEvidence } from './ActivityAwardEligibility.ts';
import { readParticipationListVersion } from '../repositories/ParticipationListVersionRepository.ts';
import { readEntitlementEvidence, readEntitlementScores } from '../repositories/TrainingEntitlementInventory.ts';
import { resolveTrainingPolicyEntitlements, type HistoricalEntitlementClaim, type PolicyEntitlementCandidate } from './TrainingPolicyEntitlement.ts';
import { validateDeclarativePolicyEntry } from './TrainingPolicyDeclarativeEvaluation.ts';
import type { ScopedPolicyFacts } from './TrainingPolicyFacts.ts';
import type { PolicyContributionSource } from '../repositories/OwnedTrainingPolicyScoreRepository.ts';

/**
 * Use the same authorized inventory and resolver for a review selection or an
 * authoritative read (empty selection). Commit callers hold the overlap locks.
 * A relevant claim without verified lineage makes comparison unavailable.
 */
export async function readTrainingPolicyEntitlements(db: PoolClient, bound: BoundEvidencePolicy,
	studentId: string, scope: EvidenceScope | { kind:'read'; semesterId:string }, changes: readonly ReviewedEvidenceRow[] = [],
	officialChange?: { activityId:string; proposed:OfficialAwardEvidence; native?:PolicyEntitlementCandidate; priorNative?:PolicyEntitlementCandidate },
	request?: { candidate?:PolicyEntitlementCandidate; activityId?:string }) {
	const { compiled, binding } = bound;
	const sources = new Map<string,{ kind:PolicyContributionSource; reference:string }>();
	const coverageFacts = new Map<string,ScopedPolicyFacts>();
	const history: HistoricalEntitlementClaim[] = [];
	const sourcePolicies = new Map<string, BoundEvidencePolicy>();
	sourcePolicies.set(scope.semesterId,bound);
	async function sourcePolicy(semesterId: string) {
		const known = sourcePolicies.get(semesterId);
		if (known) return known;
		const source = await readBoundDeclarativeTrainingPolicy(db,semesterId);
		if (source.kind !== 'resolved') return null;
		sourcePolicies.set(semesterId,source);
		return source;
	}
	const candidates: PolicyEntitlementCandidate[] = [];
	function add(candidate: PolicyEntitlementCandidate, source: BoundEvidencePolicy, provenance: { kind:PolicyContributionSource; reference:string }) {
		if (source.binding.semesterId === scope.semesterId) {
			candidates.push(candidate);
			sources.set(candidate.id,provenance);
		} else {
			history.push({ value:candidate, policy:source.compiled.interpretation });
		}
	}
	const complete = await hasCompleteScoringInventory(db, [studentId], [
		'TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview','TrainingPolicyEvidence',
		'TrainingScore','TrainingScoreRuleLink','ActivityScoreAwardClaim','ScoreChange','Participation','Registration','Recognition','Appeal',
		'ParticipationListVersion','RecognitionEntitlement',
	]);
	const finish = (inventoryComplete: boolean, candidates: PolicyEntitlementCandidate[] = [], comparison = '') => ({
		...resolveTrainingPolicyEntitlements(compiled.interpretation, {
			studentId, semesterId: scope.semesterId, inventoryComplete,
		}, candidates, undefined, history),
		comparison,sources,coverageFacts,
	});
	if (!complete || binding.semesterId !== scope.semesterId ||
		!await hasActivityPolicyAccess(db,['ManagedRequest','ManagedRequestDecision'])) return finish(false);
	if (!officialChange && scope.kind === 'read') {
		const { rows:[pending] } = await db.query<{ held:boolean }>(`SELECT EXISTS (
			SELECT FROM (SELECT DISTINCT activity_id FROM "Registration" WHERE user_id=$1) r
			JOIN LATERAL (SELECT scoring_semester_id,snapshot FROM "ParticipationListVersion" v WHERE v.activity_id=r.activity_id
				ORDER BY version DESC LIMIT 1) v ON v.scoring_semester_id=$2
			WHERE r.activity_id IS DISTINCT FROM $3 AND NOT EXISTS (
				SELECT FROM "ActivityScoreAwardClaim" c WHERE c.activity_id=r.activity_id AND c.student_id=$1
				AND c.origin='internal_appeal' AND c.state='claimed')
			AND v.snapshot->'confirmation'->'baseScores' @> jsonb_build_array(jsonb_build_object('studentId',$1::text,'state','held'))
		) AS held`,[studentId,scope.semesterId,request?.activityId ?? null]);
		if (pending.held) return finish(false);
	}
	const nativeRevisions: unknown[] = [];
	async function loadScores(scores: Awaited<ReturnType<typeof readEntitlementScores>>) {
		for (const score of scores) {
			const source = await sourcePolicy(score.semesterId);
			if (!source || !score.consistent || !score.ruleKey || score.policyKey !== source.binding.policyKey ||
				score.interpretationRevision !== source.binding.interpretationRevision) return false;
			const rule = source.compiled.interpretation.rules[score.ruleKey];
			if (!rule || rule.rule.metadata.points !== Number(score.points)) return false;
			if (!score.activityId) {
				const decision = score.decision;
				if (!decision) return false;
				try {
					const proof = readReviewedPolicyProof(decision.policyProof,source,{ studentId,semesterId:score.semesterId,
						activityId:null,lane:'recognition',reviewId:decision.requestId,reviewRevision:decision.revision,actor:decision.reviewer });
					if (proof.ruleKey !== score.ruleKey || proof.source.kind !== 'request_evidence' ||
						proof.source.requestId !== decision.requestId || proof.source.revision !== String(decision.revision) ||
						proof.unit.kind !== 'occurrence' || proof.unit.occurrenceRef !== score.occurrenceRef ||
						score.entitlementRef !== policyOccurrenceEntitlementRef(studentId,proof.unit.occurrenceRef,rule.group.key)) return false;
					add({ id:'recognition:'+score.id,sourceRef:'recognition:'+score.id,sourceRevision:String(decision.revision),
						ruleKey:score.ruleKey,activityId:null,achievementRef:proof.achievementRef,context:policyProofContext(proof) },source,{ kind:'approved_recognition',reference:'approved:recognition:'+score.recognitionId });
					nativeRevisions.push([score.id,score.points,decision]);
				} catch { return false; }
				continue;
			}
			const semesterBase = score.ruleKey === courseFeedbackBaseRule && !usesOfficialBase(source.compiled.interpretation);
			if ((score.origin === 'participation' || semesterBase) && score.activityId === officialChange?.activityId && score.semesterId === scope.semesterId) continue;
			const official = await readParticipationListVersion(db, score.activityId);
			const effect = official?.snapshot.confirmation?.baseScores?.find(item => item.studentId === studentId);
			if (!official || official.scoringSemesterId !== score.semesterId) return false;
			const officialBasis = score.origin === 'participation' || semesterBase && official.version !== score.decision?.officialVersion;
			if (officialBasis && !effect) return false;
			if (officialBasis && !semesterBase && effect?.ruleKey !== score.ruleKey) return false;
			if (officialBasis && effect?.state === 'held' && score.semesterId !== scope.semesterId) return false;
			nativeRevisions.push([score.id,score.points,official.version,official.auditId,official.evidenceKey,effect ?? null,score.decision]);
			if (officialBasis && (effect?.state !== 'effective' || semesterBase && effect.points === 0)) continue;
			const independent = score.origin === 'internal_appeal' && !officialBasis ? score.decision : null;
			const original = independent?.baseProof && independent.officialVersion &&
				await readParticipationListVersion(db,score.activityId,independent.officialVersion);
			if (independent && (!original || original.auditId !== independent.officialAuditId || original.scoringSemesterId !== score.semesterId)) return false;
			const proof = await readActivityBasePolicyProof(db,score.activityId,studentId,score.semesterId,
				source,score.ruleKey,
				original ? original.snapshot : undefined,independent?.baseProof);
			if (proof.kind !== 'verified' || proof.proof.ruleKey !== score.ruleKey) return false;
			const lineage = officialBasis ? effect : score.decision?.baseProof;
			if (officialBasis && effect?.points !== Number(score.points) || !matchesBaseLineage(lineage,proof.lineage) ||
				independent && (!independent.policyProof || canonicalPolicyJson(independent.policyProof) !== canonicalPolicyJson(proof.proof))) return false;
			add({ id:'native:' + score.id, sourceRef:'native:' + score.id, sourceRevision:String(official.version),
				ruleKey:score.ruleKey, activityId:score.activityId, achievementRef:proof.proof.achievementRef, context:proof.context },source,score.origin === 'internal_appeal'
				? { kind:'approved_appeal',reference:'approved:activity-base:'+score.id } : { kind:'base_award',reference:'native:'+score.id });
		}
		return true;
	}
	if (!await loadScores(await readEntitlementScores(db,studentId,scope.semesterId))) return finish(false);
	const { rows:feedback } = await db.query<{ activityId:string; semesterId:string }>(`
		SELECT b.activity_id AS "activityId",b.semester_id::text AS "semesterId"
		FROM "ActivityTrainingPolicy" b JOIN "TrainingPolicy" p USING (policy_key)
		WHERE b.base_rule_key=$2 AND p.definition->>'evaluator'='training-policy-declarative-1'
		AND b.semester_id=$3
		AND EXISTS (SELECT FROM "Registration" r WHERE r.activity_id=b.activity_id AND r.user_id=$1)
		ORDER BY b.activity_id`,[studentId,courseFeedbackBaseRule,scope.semesterId]);
	for (const item of feedback) {
		if (item.activityId === officialChange?.activityId || item.activityId === request?.activityId && request.candidate) continue;
		const official = await readParticipationListVersion(db,item.activityId);
		const effect = official?.snapshot.confirmation?.baseScores?.find(row => row.studentId === studentId);
		if (effect?.state !== 'effective' || effect.points !== 0) continue;
		const proof = await readActivityBasePolicyProof(db,item.activityId,studentId,item.semesterId,bound,effect.ruleKey);
		if (proof.kind !== 'verified' || !('recordId' in proof) || proof.proof.packageDigest !== compiled.digest || proof.recordId !== effect.recordId ||
			proof.eventRevision !== effect.eventRevision || official?.scoringSemesterId !== item.semesterId) return finish(false);
		const id = 'semester-base:'+proof.recordId;
		sources.set(id,{ kind:'base_award',reference:id });
		candidates.push({ id,sourceRef:id,sourceRevision:String(proof.eventRevision),ruleKey:effect.ruleKey,
			activityId:item.activityId,context:proof.context });
		nativeRevisions.push([id,official.version,effect]);
	}
	const stored = await readEntitlementEvidence(db,studentId,scope.semesterId);
	const reviewedProofs = new Map<string,PolicyProof>();
	const officialRevisions: unknown[] = [];
	const historyRevisions: unknown[] = [];
	async function loadEvidence(rows: Awaited<ReturnType<typeof readEntitlementEvidence>>) {
		for (const row of rows) {
			const historical = row.semesterId !== scope.semesterId;
			const assessmentProof = !historical && scope.kind === 'read' && row.assessmentProof;
			if (!row.candidate && !assessmentProof && !row.unverified) continue;
			const source = await sourcePolicy(row.semesterId);
			if (!source && historical && !row.activityId && !row.occurrenceRef && !row.proof) {
				const archived = await readHistoricalTrainingPolicy(db,row.semesterId);
				const rule = archived.kind === 'resolved' ? archived.policy.rules.get(row.ruleKey) : undefined;
				if (archived.kind === 'resolved' && archived.binding.policyKey === row.policyKey &&
					archived.binding.interpretationRevision === row.interpretationRevision &&
					rule?.scope === 'semester' && rule.group === row.group) continue;
			}
			if (row.unverified) {
				if (historical || scope.kind === 'read') return false;
				continue;
			}
			if (!source || !row.matched || row.policyKey !== source.binding.policyKey ||
				row.interpretationRevision !== source.binding.interpretationRevision) return false;
			try {
				const lane = row.activityId ? 'reviewed_activity' : row.group === '2.2' ? 'base_activity' : 'non_activity';
				const proof = readReviewedPolicyProof(row.proof, source, { studentId, semesterId: row.semesterId,
					activityId: row.activityId, lane,
					reviewId: row.reviewId, reviewRevision: row.reviewRevision, actor: row.reviewer });
				if (proof.ruleKey !== row.ruleKey || (proof.unit.kind === 'occurrence' ? proof.unit.occurrenceRef : null) !== row.occurrenceRef ||
					source.compiled.interpretation.rules[row.ruleKey]?.group.key !== row.group ||
					row.points !== null && source.compiled.interpretation.rules[row.ruleKey]?.rule.metadata.points !== row.points ||
					proof.source.kind === 'request_evidence' && !row.requestEffect) return false;
				if (assessmentProof) {
					const context = policyProofContext(proof);
					const entry = validateDeclarativePolicyEntry(compiled.interpretation,{ kind:'rule',ruleKey:proof.ruleKey },context);
					if (entry.status !== 'not_applicable' || entry.group !== row.group) return false;
					coverageFacts.set(entry.group,context.facts);
					continue;
				}
				const official = row.activityId ? await readOfficialPolicyFacts(db,row.activityId,studentId,row.semesterId) : null;
				if (row.activityId && !official?.source) return false;
				if (official?.source && (historical || row.activityId !== officialChange?.activityId)) officialRevisions.push(official.source);
				if (historical) historyRevisions.push([row.id,row.revision,row.auditId,row.reviewId,row.reviewRevision,row.points]);
				else reviewedProofs.set(row.id,proof);
				add({ id: row.id, sourceRef: 'ledger:' + row.id, sourceRevision: String(row.revision), ruleKey: row.ruleKey,
					activityId: row.activityId, achievementRef: proof.achievementRef, context: policyProofContext(proof,official?.facts) },source,{ kind:row.activityId ? 'additional_award' : row.requestEffect ? 'approved_appeal' : 'non_activity',reference:'evidence:'+row.id });
			} catch {
				return false;
			}
		}
		return true;
	}
	if (!await loadEvidence(stored)) return finish(false);
	const projectOfficial = (row:PolicyEntitlementCandidate) => {
		const proof = reviewedProofs.get(row.id);
		return officialChange && proof && row.activityId === officialChange.activityId ?
			{ ...row,context:policyProofContext(proof,officialPolicyFacts(officialChange.proposed,studentId)) } : row;
	};
	const replacements = new Set<string>();
	for (const { row } of changes) {
		const existing = stored.find(item => item.semesterId === scope.semesterId && item.group === row.group &&
			item.activityId === (scope.kind === 'activity' ? scope.activityId : null) && item.occurrenceRef === (row.occurrenceRef ?? null));
		if (!existing) continue;
		if (row.operation === 'confirm' || row.expectedRevision !== existing.revision || replacements.has(existing.id)) {
			return { kind: 'conflict' as const, outcomes: [], subtotals: new Map<number,bigint>(), comparison:'' };
		}
		replacements.add(existing.id);
	}
	const proposed:PolicyEntitlementCandidate[] = [];
	for (const { row, policyProof: proof, points } of changes) {
		if (!proof || points === null) continue;
		const official = proof.activityId ? await readOfficialPolicyFacts(db,proof.activityId,studentId,scope.semesterId) : null;
		if (proof.activityId && !official?.source) return finish(false);
		proposed.push({ id: row.rowId, sourceRef:'proposal:' + row.rowId, sourceRevision:String(proof.review.revision),
			ruleKey:proof.ruleKey, activityId:proof.activityId, achievementRef:proof.achievementRef, context:policyProofContext(proof,official?.facts) });
	}
	const retainedCandidates = candidates.filter(row => !replacements.has(row.id)).map(projectOfficial);
	// Reconfirmation must arbitrate against an existing independent Appeal claim exactly once.
	const independentAward = officialChange && candidates.find(row => row.id.startsWith('native:') && row.activityId === officialChange.activityId);
	const officialProposal = independentAward ? undefined : officialChange?.native;
	const proposal = request?.candidate ?? officialProposal;
	if (proposal) proposed.push(proposal);
	const references = { activities: new Set<string>(), occurrences: new Set<string>() };
	for (const activityId of [officialChange?.activityId,request?.activityId]) {
		if (activityId) references.activities.add(activityId);
	}
	for (const row of [...candidates,...proposed,officialChange?.native,officialChange?.priorNative]) {
		if (!row) continue;
		if (row.activityId) references.activities.add(row.activityId);
		if (row.context.unit.kind === 'occurrence') references.occurrences.add(row.context.unit.occurrenceRef);
		if (row.achievementRef) references.occurrences.add(row.achievementRef);
	}
	for (const { row,policyProof } of changes) {
		if (row.occurrenceRef) references.occurrences.add(row.occurrenceRef);
		if (policyProof?.achievementRef) references.occurrences.add(policyProof.achievementRef);
	}
	if (references.activities.size || references.occurrences.size) {
		const lookup = { activities:[...references.activities],occurrences:[...references.occurrences] };
		if (!await loadScores(await readEntitlementScores(db,studentId,binding.semesterId,lookup)) ||
			!await loadEvidence(await readEntitlementEvidence(db,studentId,binding.semesterId,lookup))) return finish(false);
	}
	const fingerprint = (candidate: PolicyEntitlementCandidate) => ({
		...candidate,achievementRef:candidate.achievementRef ?? null,
	});
	const comparison = createHash('sha256').update(canonicalPolicyJson([
		nativeRevisions,officialRevisions,historyRevisions,
		[...sourcePolicies.values()].map(({ binding }) => binding),
		stored.map(row => [row.id,row.revision]),candidates.map(projectOfficial).map(fingerprint),
		history.map(({ value }) => fingerprint(value)),
	])).digest('hex');
	let after = finish(true, retainedCandidates.concat(proposed), comparison);
	if (proposal) {
		const prior = finish(true, retainedCandidates);
		const effective = new Set(after.outcomes.filter(item => item.state === 'effective').map(item => item.id));
		if (prior.outcomes.some(item => item.state === 'effective' && !effective.has(item.id))) {
			after = { ...prior, outcomes:[...prior.outcomes,
				{ id:proposal.id, state:'held', points:null, reason:'EXISTING_ENTITLEMENT' }] };
		}
	}
	if (officialChange?.native && independentAward) {
		const outcome = after.outcomes.find(row => row.id === independentAward.id);
		if (outcome) after = { ...after,outcomes:[...after.outcomes,{ ...outcome,id:officialChange.native.id }] };
	}
	if (changes.length && after.kind === 'resolved') {
		const before = finish(true, candidates);
		const retained = new Set(after.outcomes.filter(row => row.state === 'effective').map(row => row.id));
		if (before.outcomes.some(row => row.state === 'effective' && !replacements.has(row.id) && !retained.has(row.id))) {
			return { kind:'conflict' as const, outcomes:after.outcomes, subtotals:new Map<number,bigint>(), comparison };
		}
	}
	const before = officialChange && finish(true,officialChange.priorNative && !independentAward ? candidates.concat(officialChange.priorNative) : candidates);
	return { ...after, candidates:retainedCandidates, affected:before ? after.outcomes.flatMap(item => {
		const prior = before.outcomes.find(row => row.id === item.id);
		const candidate = candidates.find(row => row.id === item.id);
		return prior && candidate && prior.state !== item.state ? [{ id:item.id,revision:candidate.sourceRevision,before:prior.state,after:item.state }] : [];
	}) : [] };
}

export async function findEvidenceOccurrenceConflicts(db: Pick<PoolClient, 'query'>, policy: PolicyInterpretation,
	scope: EvidenceScope, rows: readonly EvidenceReviewRow[], lock: boolean): Promise<Set<string>> {
	const activityId = scope.kind === 'activity' ? scope.activityId : null;
	if (lock) await lockTrainingPolicyOccurrences(db, rows.map(row => trainingEvidenceLockKey(scope, row)));
	const occurrences = new Map<string, { studentId: string; ref: string; changes: EvidenceReviewRow[] }>();
	for (const row of rows) {
		const ref = row.occurrenceRef ?? activityId;
		if (!ref) continue;
		const key = policyOccurrenceKey(row.studentId, ref);
		const existing = occurrences.get(key) ?? { studentId: row.studentId, ref, changes: [] };
		existing.changes.push(row);
		occurrences.set(key, existing);
	}
	if (!occurrences.size) return new Set();
	if (!await hasCompleteScoringInventory(db,rows.map(row => row.studentId),evidenceRelations)) {
		return new Set(rows.filter(row => row.occurrenceRef || activityId).map(row => row.rowId));
	}
	const recognitions = await readRecognitionClaims(db,[...occurrences.values()]);
	const current = await readEvidenceOccurrenceClaims(db,[...occurrences.values()],
		!!recognitions?.length || [...occurrences.values()].some(item => item.ref.startsWith('achievement:')));
	const bases = await readMappedBaseOccurrences(db, [...occurrences.values()]);
	const unmapped = await readUnmappedBaseOccurrences(db,[...occurrences.values()],bases);
	const byOccurrence = new Map<string, typeof current>();
	for (const row of current) {
		const key = policyOccurrenceKey(row.studentId, row.ref);
		const previous = byOccurrence.get(key) ?? [];
		previous.push(row);
		byOccurrence.set(key, previous);
	}
	const conflicts = new Set<string>();
	for (const [key, { studentId, ref, changes }] of occurrences) {
		const recognition = recognitions?.filter(row => row.studentId === studentId &&
			(row.ref === ref || !row.ref && !ref.startsWith('achievement:')));
		const changedGroups = new Set(changes.map(row => row.group));
		const after = (byOccurrence.get(key) ?? []).filter(row =>
			row.semesterId !== scope.semesterId || row.activityId !== activityId || !changedGroups.has(row.group));
		const proposed = changes.flatMap(row => row.operation !== 'revoke' && row.entry.kind === 'rule' ? [{
			rowId: row.rowId, activityId, attested:!!row.reason?.trim(), verified:true,
			semesterId: scope.semesterId, group: row.group, ruleKey: row.entry.ruleKey,
		}] : []);
		const mapped = bases.filter(row => policyOccurrenceKey(row.studentId, row.ref) === key);
		const aliases = new Set(mapped.flatMap(row => row.evidenceId ? [row.evidenceId] : []));
		const stored = after.filter(row => !aliases.has(row.evidenceId ?? ''));
		const activityOutcomes = [
			...stored.filter(row => row.activityId === row.ref && row.attested),
			...proposed.filter(row => activityId === ref && row.attested),
		];
		const effectiveBases = mapped.filter(base => !activityOutcomes.some(outcome =>
			outcome.semesterId === base.semesterId && isActivityBaseReplacement(policy,base.ruleKey,outcome.ruleKey)));
		const claims = [...stored, ...effectiveBases.map(row => ({ ...row,activityId:ref,attested:true,verified:true })), ...proposed].map(row => {
			const rule = policy.rules.get(row.ruleKey);
			const group = row.group || rule?.group || '';
			return { ...row,group,section:rule?.section ?? '',
				entitlementRef:group && (row.activityId === ref && row.attested ||
					(recognition?.length || ref.startsWith('achievement:')) && row.activityId === null && row.verified)
					? policyOccurrenceEntitlementRef(studentId,ref,group) : undefined };
		});
		if (!recognition || unmapped.has(key) || recognition.some(row => !recognitionClaim(policy,row).valid) ||
			(recognition.length || ref.startsWith('achievement:')) && stored.some(row => !row.verified) ||
			recognition.some(row => {
				const requires = policy.rules.get(row.ruleKey)?.requires;
				return requires && !claims.some(claim => claim.ruleKey === requires && claim.semesterId === row.semesterId) &&
					!recognition.some(claim => claim.ruleKey === requires && claim.semesterId === row.semesterId);
			}) ||
			conflictsOnPolicyOccurrence([...claims,...recognition.map(row => recognitionClaim(policy,row))], policy)) {
			for (const row of changes) conflicts.add(row.rowId);
		}
	}
	return conflicts;
}


type Query = Pick<PoolClient, 'query'>;
type Occurrence = { studentId: string; ref: string };
type Claim = Occurrence & { semesterId: string; group: string; ruleKey: string; evidenceId: string | null; sourceRevision: string };
type RecognitionClaim = Pick<Claim,'studentId'|'semesterId'|'ruleKey'> & {
	ref: string | null; entitlementRef: string; scoreId: string; valid: boolean;
};

const evidenceRelations = ['TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence'];
const baseRelations = ['TrainingScoreRuleLink','ActivityScoreAwardClaim','TrainingScore','Participation','Registration'];

async function readRecognitionClaims(db: Query, requested: readonly Occurrence[], required = false) {
	const { rows:[storage] } = await db.query<{ present:boolean }>(
		`SELECT to_regclass('"RecognitionEntitlement"') IS NOT NULL AS present`);
	if (!storage.present) return required ? null : [];
	if (!await hasCompleteScoringInventory(db,requested.map(row => row.studentId),
		['RecognitionEntitlement','Recognition','TrainingScore','Appeal','RecognitionRequestDetail','SemesterTrainingPolicy','ScoreChange','ScoreAdjustment'])) return null;
	const { rows } = await db.query<RecognitionClaim & { rawPoints:string; adjusted:boolean }>(`
		SELECT r.student_user_id AS "studentId",coalesce(m.occurrence_ref, CASE WHEN d.is_internal THEN a.activity_id END) AS ref,t.semester_id::text AS "semesterId",
			m.rule_key AS "ruleKey",m.entitlement_ref AS "entitlementRef",t.score_id::text AS "scoreId",
			t.base_points::text AS "rawPoints",changes.adjusted,
			coalesce(m.student_id=r.student_user_id AND a.status='approved' AND a.type='recognition' AND a.activity_id IS NULL
				AND NOT d.is_internal AND d.occurred_at=r.occurred_at AND isfinite(r.occurred_at) AND d.target_semester_id=t.semester_id
				AND (t.points_awarded=t.base_points OR changes.adjusted) AND t.weighted_points=t.base_points
				AND (m.policy_key,m.interpretation_revision)=(p.policy_key,p.interpretation_revision),false) AS valid
		FROM "Recognition" r JOIN "TrainingScore" t USING (recognition_id) JOIN "Appeal" a USING (appeal_id)
		CROSS JOIN LATERAL (SELECT EXISTS (SELECT FROM "ScoreChange" sc WHERE sc.score_id=t.score_id) AS adjusted) changes
		LEFT JOIN "RecognitionRequestDetail" d USING (appeal_id)
		LEFT JOIN "RecognitionEntitlement" m ON m.score_id=t.score_id
		LEFT JOIN "SemesterTrainingPolicy" p ON p.semester_id=t.semester_id
		WHERE r.student_user_id=ANY($1::text[])
		ORDER BY t.score_id
	`,[[...new Set(requested.map(row => row.studentId))]]);
	for (const row of rows) {
		if (row.valid && row.adjusted && requested.some(item => item.studentId === row.studentId && item.ref === row.ref)) {
			row.valid = await hasConsistentAdjustments(db,row.scoreId,null,row.studentId,row.rawPoints);
		}
	}
	return rows;
}

function recognitionClaim(policy: PolicyInterpretation, row: RecognitionClaim) {
	const rule = policy.rules.get(row.ruleKey);
	const valid = !!(row.valid && row.ref && rule && row.entitlementRef === policyOccurrenceEntitlementRef(row.studentId,row.ref,rule.group));
	return { ...row,valid,group:rule?.group ?? '',section:rule?.section ?? '' };
}

/** Also serializes exact semester-assessment reads before a state row exists. */
export function trainingEvidenceLockKey(scope: EvidenceScope, identity: EvidenceIdentity) {
	const ref = identity.occurrenceRef ?? (scope.kind === 'activity' ? scope.activityId : undefined);
	return ref === undefined
		? JSON.stringify([identity.studentId, scope.semesterId, identity.group])
		: policyOccurrenceKey(identity.studentId, ref);
}

/** Call in a READ COMMITTED transaction before reading the current claims, with Activity locked first where applicable. */
export async function lockTrainingPolicyOccurrences(db: Query, keys: readonly string[]) {
	for (const key of [...new Set(keys)].sort()) {
		await db.query("SELECT pg_advisory_xact_lock(hashtextextended('training-evidence-occurrence:' || $1, 0))", [key]);
	}
}

async function readEvidenceOccurrenceClaims(db: Query, requested: readonly Occurrence[], verify = false) {
	const { rows } = await db.query<Claim & { activityId: string | null; attested: boolean; verified:boolean }>(`
		SELECT s.student_user_id AS "studentId", scope.ref, s.semester_id::text AS "semesterId",
			s.activity_id AS "activityId", s.group_key AS "group", e.rule_key AS "ruleKey", e.evidence_id::text AS "evidenceId",
			s.record_id::text || ':' || s.current_revision::text AS "sourceRevision",
			nullif(btrim(e.reason),'') IS NOT NULL AS attested,
			${verify ? `EXISTS (SELECT FROM "TrainingPolicyEvidence" proof WHERE proof.evidence_id=e.evidence_id
				AND proof.student_user_id=s.student_user_id AND proof.semester_id=s.semester_id
				AND proof.activity_id IS NOT DISTINCT FROM s.activity_id AND proof.policy_key=s.policy_key
				AND proof.rule_key=e.rule_key AND proof.reviewed_points=e.points
				AND proof.verified_by_user_id=e.actor_user_id AND proof.status='verified'
				AND proof.occurrence_key='function7:'||s.record_id::text||':'||e.revision::text
				AND proof.evidence_ref='function7-review:'||e.review_id::text||':rows:'||array_to_string(e.input_rows,','))` : 'false'} AS verified
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "TrainingEvidenceState" s ON s.student_user_id=scope.student_id
			AND (s.occurrence_ref=scope.ref OR (s.occurrence_ref IS NULL AND s.activity_id=scope.ref))
		JOIN "TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision=s.current_revision
		WHERE e.effect_status='confirmed' AND e.rule_key IS NOT NULL
	`, [requested.map(item => item.studentId), requested.map(item => item.ref)]);
	return rows;
}

async function readMappedBaseOccurrences(db: Query, requested: readonly Occurrence[], includeInactive = false) {
	if (!await hasActivityPolicyAccess(db, ['TrainingScoreRuleLink','ActivityScoreAwardClaim','TrainingScore','Participation','Registration'])) return [];
	const { rows } = await db.query<Claim>(`
		SELECT c.student_id AS "studentId", c.activity_id AS ref, m.semester_id::text AS "semesterId",
			m.rule_key AS "ruleKey", m.evidence_id::text AS "evidenceId", '' AS "group",t.score_id::text AS "sourceRevision"
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "ActivityScoreAwardClaim" c ON c.student_id=scope.student_id AND c.activity_id=scope.ref
		JOIN "TrainingScoreRuleLink" m USING (score_id,activity_id)
		JOIN "TrainingScore" t USING (score_id)
		JOIN "Participation" p USING (participation_id)
		JOIN "Registration" r USING (registration_id)
		WHERE c.state='claimed'
			AND (c.origin='internal_appeal' OR (c.origin='participation' AND
				($3 OR (p.invalidated_at IS NULL AND r.status='confirmed'))))
	`, [requested.map(item => item.studentId), requested.map(item => item.ref), includeInactive]);
	return rows;
}

async function readUnmappedBaseOccurrences(db: Query, requested: readonly Occurrence[], bases: readonly Claim[]) {
	if (!await hasActivityPolicyAccess(db,['ActivityAwardCandidate',...baseRelations])) return new Set<string>();
	const { rows } = await db.query<Occurrence>(`
		SELECT c.student_id AS "studentId", c.activity_id AS ref
		FROM unnest($1::text[], $2::text[]) AS scope(student_id,ref)
		JOIN "ActivityAwardCandidate" c ON c.student_id=scope.student_id AND c.activity_id=scope.ref
		JOIN "TrainingScore" t USING (score_id)
		JOIN "Participation" p USING (participation_id) JOIN "Registration" r USING (registration_id)
		WHERE ((r.status='confirmed' AND p.invalidated_at IS NULL)
			OR EXISTS (SELECT FROM "ActivityScoreAwardClaim" a WHERE a.score_id=t.score_id AND a.origin='internal_appeal'))
			AND NOT (t.score_id=ANY($3::bigint[]))
	`,[requested.map(item => item.studentId),requested.map(item => item.ref),bases.map(row => row.sourceRevision)]);
	return new Set(rows.map(row => policyOccurrenceKey(row.studentId,row.ref)));
}

/** Recognition must compare all semesters on the same occurrence key before claiming. */
export async function readRecognitionOccurrenceComparison(db: Query, policy: PolicyInterpretation, occurrence: Occurrence, reviewed = false) {
	if (!await hasCompleteScoringInventory(db,[occurrence.studentId],[...evidenceRelations,'ActivityAwardCandidate',...baseRelations])) return null;
	const recognitions = await readRecognitionClaims(db,[occurrence],true);
	if (!recognitions) return null;
	const relevant = recognitions.filter(row => row.ref === occurrence.ref || !row.ref && !reviewed);
	if (relevant.some(row => !recognitionClaim(policy,row).valid)) return null;
	const evidence = await readEvidenceOccurrenceClaims(db,[occurrence],true);
	const bases = await readMappedBaseOccurrences(db,[occurrence]);
	if ((await readUnmappedBaseOccurrences(db,[occurrence],bases)).size) return null;
	const stored = evidence.filter(row => !row.evidenceId || !bases.some(base => base.evidenceId === row.evidenceId));
	if (stored.some(row => !row.verified)) return null;
	const effectiveBases = bases.filter(base => !stored.some(row => row.activityId === row.ref && row.attested &&
		row.semesterId === base.semesterId && isActivityBaseReplacement(policy,base.ruleKey,row.ruleKey)));
	return [...relevant.map(row => recognitionClaim(policy,row)), ...[
		...stored,...effectiveBases.map(base => ({ ...base,activityId:base.ref,attested:true,verified:true })),
	].map(row => {
		const rule = policy.rules.get(row.ruleKey);
		const group = row.group || rule?.group || '';
		return { ...row,group,section:rule?.section ?? '',
			entitlementRef:group && (row.activityId === row.ref && row.attested || row.activityId === null && row.verified)
				? policyOccurrenceEntitlementRef(row.studentId,row.ref,group) : undefined };
	})].sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/** Legacy numeric writers lack a rule binding for comparing a relevant Recognition. */
export async function hasLegacyActivityRecognitionConflict(db: Query, activityId: string, students: readonly string[], lock: boolean) {
	const requested = students.map(studentId => ({ studentId,ref:activityId }));
	if (!requested.length) return false;
	if (lock) await lockTrainingPolicyOccurrences(db,requested.map(row => policyOccurrenceKey(row.studentId,row.ref)));
	const rows = await readRecognitionClaims(db,requested);
	return !rows || rows.some(row => !row.ref || row.ref === activityId);
}

/** Call after locking Activity, including participants removed by reconfirmation. */
export async function findActivityBaseOccurrenceConflicts(db: Query,
	config: Extract<ActivityBaseConfiguration, { mode:'required_numeric_base' }>,
	students: readonly string[], previous: readonly string[], lock: boolean) {
	const ref = config.binding.activityId;
	if (lock) await lockTrainingPolicyOccurrences(db, [...students,...previous].map(id => policyOccurrenceKey(id,ref)));
	if (!students.length) return false;
	if (!await hasCompleteScoringInventory(db,students,[...evidenceRelations,...baseRelations])) return true;
	const requested = students.map(studentId => ({ studentId,ref }));
	const recognitions = await readRecognitionClaims(db,requested);
	if (!recognitions) return true;
	const current = await readEvidenceOccurrenceClaims(db,requested,!!recognitions.length);
	if (!current.length && !recognitions.length) return false;
	const bases = await readMappedBaseOccurrences(db,requested,true);
	return students.some(studentId => {
		const recognition = recognitions.filter(row => row.studentId === studentId && (!row.ref || row.ref === ref));
		if (recognition.some(row => !recognitionClaim(config.interpretation,row).valid)) return true;
		const alias = bases.find(row => row.studentId === studentId)?.evidenceId;
		const evidence = current.filter(row => row.studentId === studentId && (!alias || alias !== row.evidenceId));
		if (recognition.length && evidence.some(row => !row.verified)) return true;
		const replacesBase = evidence.some(row => row.activityId === ref && row.attested && row.semesterId === config.semesterId &&
			isActivityBaseReplacement(config.interpretation,config.rule.key,row.ruleKey));
		return conflictsOnPolicyOccurrence([
			...(!replacesBase ? [{ semesterId:config.semesterId, group:config.rule.group, ruleKey:config.rule.key, section:config.rule.section,
				entitlementRef:activityPolicyEntitlementRef(studentId,ref,config.rule.group) }] : []),
			...evidence.map(row => ({ ...row, section:config.interpretation.rules.get(row.ruleKey)?.section ?? '',
				entitlementRef:row.activityId === ref && row.attested || recognition.length && row.activityId === null && row.verified
					? policyOccurrenceEntitlementRef(studentId,ref,row.group) : undefined })),
			...recognition.map(row => recognitionClaim(config.interpretation,row)),
		], config.interpretation);
	});
}
