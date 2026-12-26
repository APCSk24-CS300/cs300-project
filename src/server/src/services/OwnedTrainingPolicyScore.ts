import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../repositories/AdminAudit.ts';
import {
	readOwnedTrainingPolicySnapshot, type ApprovedPolicyEffect, type ApprovedPolicySourceReader,
	type LegacyAward, type OwnedTrainingPolicySnapshot, type PolicyContributionSource,
} from '../repositories/OwnedTrainingPolicyScoreRepository.ts';
import { Function7Error, function7StudentIdentity, missing } from './Function7Access.ts';
import { bindPrivateScoringScope, privateScoringScopeRequired } from '../repositories/PrivateScoringScope.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { evaluateTrainingPolicy, validateTrainingPolicyEntry, type EffectivePolicyInput } from './TrainingPolicyEvaluator.ts';
import { activityAwardEligible, activityAwardRule } from './ActivityAwardEligibility.ts';
import { isActivityBaseReplacement, policyOccurrenceEntitlementRef, policyOccurrenceKey, spansScoringSemesters } from './TrainingPolicyOccurrence.ts';
import { currentStudentSemester } from './StudentScoreSemesterService.ts';
import { readBoundDeclarativeTrainingPolicy, readDeclarativeWorkflowPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { schoolWidePopulation } from './TrainingPolicyDeclarativeModel.ts';
import { hasCertifiedSchoolMembership, presentDeclarativeTrainingScore, readDeclarativeScoreAssessment,
	readDeclarativeScoreEntitlements } from './DeclarativeTrainingScore.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { aggregateFinalTrainingScores, type ConductCalendarTerm } from './FinalTrainingScoreAggregate.ts';

/** Staff and owned readers call this inside their authorized scoring snapshot with certified applicability. */
export async function readResolvedDeclarativeContributions(db: PoolClient, studentId: string, semesterId: string,
	certifiedPopulationRef: string) {
	const binding = await readBoundDeclarativeTrainingPolicy(db, semesterId, certifiedPopulationRef);
	if (binding.kind !== 'resolved') return binding;
	if (binding.binding.populationRef === schoolWidePopulation && !await hasCertifiedSchoolMembership(db,studentId,semesterId)) {
		return { kind:'unavailable', reason:'policy_applicability_unavailable' } as const;
	}
	return readDeclarativeScoreEntitlements(db,binding,studentId,semesterId);
}

export type OwnedContributionPopulation = (db:PoolClient,studentId:string,semesterId:string) => Promise<string|null>;
export type TrainingResultStage = 'live' | 'preliminary' | 'pending_finalization' | 'final';

/** Caller owns identity authorization and the repeatable-read scoring scope. */
export async function readAuthoritativeTrainingScore(db: PoolClient, studentId: string, semesterId: string,
	sources?: ApprovedPolicySourceReader, certifiedPopulation?: OwnedContributionPopulation) {
	const bound = await readDeclarativeWorkflowPolicy(db,semesterId);
	if (!bound) {
		const snapshot = await readOwnedTrainingPolicySnapshot(db,studentId,semesterId,sources);
		const result = evaluateOwnedTrainingPolicy(studentId,semesterId,snapshot);
		return { ...result, profile:'legacy' as const, ruleKeys:result.policy && new Set(result.policy.rules.keys()) };
	}
	if (bound.kind !== 'resolved') {
		return presentDeclarativeTrainingScore(semesterId,null,null,{ kind:'unavailable',reason:'policy_binding_unavailable' });
	}
	const { populationRef } = bound.binding;
	const eligible = populationRef === schoolWidePopulation ? await hasCertifiedSchoolMembership(db,studentId,semesterId)
		: await certifiedPopulation?.(db,studentId,semesterId) === populationRef;
	if (!eligible) {
		return presentDeclarativeTrainingScore(semesterId,bound,null,{ kind:'unavailable',reason:'policy_applicability_unavailable' });
	}
	const result = await readDeclarativeScoreEntitlements(db,bound,studentId,semesterId);
	const assessment = result.kind === 'resolved' ? await readDeclarativeScoreAssessment(db,studentId,semesterId) : null;
	return presentDeclarativeTrainingScore(semesterId,bound,assessment,result);
}

type Normalized = { input: EffectivePolicyInput; kind: PolicyContributionSource; raw: string | null; adjustment: string | null;
	activityBase?: boolean; activityId?: string | null; recordedOn?: string };
type Finding = { status: 'unavailable' | 'integrity_exception'; reason: string };
type Amounts = { raw: string; effective: string | null };

function scaled(value: string | null) {
	const match = value === null ? null : /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
	return match ? BigInt(match[1] + match[2] + (match[3] ?? '').padEnd(2, '0')) : null;
}
function decimal(cents: bigint) {
	if (cents % 100n === 0n) return String(cents / 100n);
	const digits = (cents < 0n ? -cents : cents).toString().padStart(3,'0');
	return (cents < 0n ? '-' : '') + digits.slice(0,-2) + '.' + digits.slice(-2);
}
function integer(value: string) {
	const cents = scaled(value);
	return cents !== null && cents % 100n === 0n ? String(cents / 100n) : value;
}
const unique = <T>(values: readonly T[]) => [...new Set(values)];
const nonblank = (value: string) => Boolean(value.trim());

function approvedAmount(effect: ApprovedPolicyEffect, award?: LegacyAward) {
	const raw = scaled(effect.rawPoints), effective = scaled(effect.effectivePoints);
	const ids = effect.adjustments.map(item => item.id);
	if (raw === null || effective === null || ids.some(id => !nonblank(id)) || new Set(ids).size !== ids.length) return;
	let delta = 0n;
	for (const adjustment of effect.adjustments) {
		const points = scaled(adjustment.delta);
		if (points === null) return;
		delta += points;
	}
	if (raw + delta !== effective) return;
	if (award) {
		if (scaled(award.rawPoints) !== raw || scaled(award.awardedPoints) !== effective ||
			award.adjustments.length !== ids.length || award.changeCount !== ids.length) return;
		let current = raw;
		for (const item of award.adjustments) {
			const expected = effect.adjustments.find(value => value.id === item.id);
			const change = scaled(item.delta);
			if (!expected || change === null || scaled(expected.delta) !== change ||
				scaled(item.old) !== current || scaled(item.next) !== current + change) return;
			current += change;
		}
		if (current !== effective) return;
	}
	return { raw, adjustment: ids.length ? decimal(delta) : null };
}

function conflictIds(entries: readonly { id: string; key: string | null; semesterId: string }[], semesterId: string) {
	const byKey = new Map<string, { ids: Set<string>; relevant: boolean }>();
	for (const entry of entries) {
		if (!entry.key) continue;
		const group = byKey.get(entry.key) ?? { ids: new Set(), relevant: false };
		group.ids.add(entry.id);
		group.relevant ||= entry.semesterId === semesterId;
		byKey.set(entry.key, group);
	}
	return new Set([...byKey.values()].flatMap(group => group.relevant && group.ids.size > 1 ? [...group.ids] : []));
}

export function evaluateOwnedTrainingPolicy(studentId: string, semesterId: string, snapshot: OwnedTrainingPolicySnapshot) {
	const policy = snapshot.binding.kind === 'resolved' ? snapshot.binding.policy : undefined;
	const findings: Finding[] = [...(snapshot.approved.findings ?? []),
		...snapshot.unavailable.map(reason => ({ status:'unavailable' as const,reason }))];
	const add = (status: Finding['status'], reason: string) => findings.push({ status,reason });
	const normalized: Normalized[] = [];
	const legacy = new Map(snapshot.awards.map(award => [award.id,award]));
	const contributions = snapshot.evidence.filter(item => item.entry?.kind !== 'fact_attestation');
	const evidence = new Map(contributions.filter(item => item.evidenceId).map(item => [item.evidenceId!,item]));
	const legacyDuplicates = conflictIds(snapshot.awards.flatMap(award => {
		const key = award.activityId ? 'activity:' + award.activityId : award.recognitionId ? 'recognition:' + award.recognitionId : null;
		return [{ id:award.id,key,semesterId:award.semesterId },{ id:award.id,key,semesterId:award.targetSemesterId ?? award.semesterId }];
	}),semesterId);
	const external = snapshot.approved.effects;
	const externalRelevant = (effect: ApprovedPolicyEffect) => effect.input.semesterId === semesterId ||
		!!effect.linkedEvidenceId && evidence.get(effect.linkedEvidenceId)?.semesterId === semesterId ||
		!!effect.legacyScoreId && [legacy.get(effect.legacyScoreId)?.semesterId,legacy.get(effect.legacyScoreId)?.targetSemesterId].includes(semesterId);
	const externalDuplicates = conflictIds(external.flatMap((effect,index) =>
		[effect.sourceId && 'source:' + effect.sourceId, effect.entitlementRef && 'entitlement:' + effect.entitlementRef,
			effect.legacyScoreId && 'score:' + effect.legacyScoreId, effect.linkedEvidenceId && 'evidence:' + effect.linkedEvidenceId,
			...effect.adjustments.map(adjustment => adjustment.id && 'adjustment:' + adjustment.id)]
			.filter((key): key is string => !!key)
			.map(key => ({ id:String(index),key,semesterId:externalRelevant(effect) ? semesterId : effect.input.semesterId }))),semesterId);
	const occurrences = new Map<string, typeof snapshot.evidence[number][]>();
	for (const row of contributions) {
		const ref = row.occurrenceRef ?? row.activityId;
		if (!ref || row.status !== 'confirmed' || !row.ruleKey) continue;
		const key = policyOccurrenceKey(row.studentId, ref);
		const claims = occurrences.get(key) ?? [];
		claims.push(row);
		occurrences.set(key, claims);
	}
	const localDuplicates = new Set([...occurrences.values()].flatMap(claims =>
		claims.some(row => row.semesterId === semesterId) && spansScoringSemesters(claims) ? claims.map(row => row.recordId) : []));
	const crossTermRecognitionRefs = new Set(external.flatMap(effect => {
		const ref = effect.input.occurrenceRef;
		if (!ref || effect.kind !== 'approved_recognition') return [];
		const otherClaims = [
			...(occurrences.get(policyOccurrenceKey(studentId,ref)) ?? []),
			...snapshot.awards.filter(award => award.activityId === ref && !award.recognitionId &&
				(award.participationActive || award.claimOrigin === 'internal_appeal')),
			...external.filter(other => other !== effect && other.input.occurrenceRef === ref).map(other => other.input),
		];
		return otherClaims.some(other => other.semesterId !== effect.input.semesterId &&
			(other.semesterId === semesterId || effect.input.semesterId === semesterId)) ? [ref] : [];
	}));
	if (legacyDuplicates.size || externalDuplicates.size || localDuplicates.size || crossTermRecognitionRefs.size) {
		add('integrity_exception','conflicting_entitlement');
	}
	const linked = new Set<string>();
	const claimed = new Set<string>();
	const heldScores = new Set(snapshot.approved.heldNative?.scoreIds);
	for (const [index,effect] of external.entries()) {
		if (!externalRelevant(effect)) continue;
		const award = effect.legacyScoreId ? legacy.get(effect.legacyScoreId) : undefined;
		if (award) claimed.add(award.id);
		if (externalDuplicates.has(String(index)) || award && (legacyDuplicates.has(award.id) || heldScores.has(award.id)) ||
			effect.input.occurrenceRef && crossTermRecognitionRefs.has(effect.input.occurrenceRef)) continue;
		if (!nonblank(effect.sourceId) || !nonblank(effect.entitlementRef) || !nonblank(effect.approvalRef) ||
			effect.input.studentId !== studentId || effect.input.semesterId !== semesterId ||
			effect.input.provenance !== 'verified' || effect.input.state !== 'confirmed' ||
			(!!effect.legacyScoreId && !award) || (!award && effect.kind === 'base_award')) {
			add('integrity_exception','invalid_source'); continue;
		}
		if (award && (award.semesterId !== semesterId || award.targetSemesterId !== semesterId || award.claimState === 'quarantined' ||
			(award.claimState === 'claimed' && award.claimScoreId !== award.id) ||
			(award.recognitionId ? effect.kind !== 'approved_recognition' || !!award.activityId
				: effect.kind === 'approved_recognition' || ((effect.kind === 'approved_appeal') !== (award.claimOrigin === 'internal_appeal'))))) {
			add('integrity_exception','invalid_award_source'); continue;
		}
		const inactiveBase = award && effect.kind === 'base_award' && !award.participationActive;
		if (inactiveBase && !effect.linkedEvidenceId) continue;
		if (!policy || effect.policyKey !== policy.policyKey || effect.interpretationRevision !== policy.revision) {
			add('unavailable','policy_mapping_unavailable'); continue;
		}
		const accepted = validateTrainingPolicyEntry(policy,effect.input.entry);
		const amount = approvedAmount(effect,award);
		if (!amount || accepted.kind !== 'accepted' || accepted.points === null || BigInt(accepted.points) * 100n !== amount.raw) {
			add('integrity_exception','effective_amount_requires_review'); continue;
		}
		if (effect.linkedEvidenceId) {
			const alias = evidence.get(effect.linkedEvidenceId);
			if (!alias || alias.studentId !== studentId || alias.semesterId !== semesterId || alias.status !== 'confirmed' ||
				localDuplicates.has(alias.recordId) || alias.policyKey !== effect.policyKey || alias.interpretationRevision !== effect.interpretationRevision ||
				alias.ruleKey !== accepted.rule?.key || (alias.occurrenceRef ?? alias.activityId) !== (effect.input.occurrenceRef ?? null) ||
				scaled(alias.points === null ? null : String(alias.points)) !== amount.raw || !validLink(alias,snapshot)) {
				add('integrity_exception','invalid_evidence_link'); continue;
			}
			linked.add(effect.linkedEvidenceId);
		}
		if (inactiveBase) continue;
		normalized.push({ kind:effect.kind,raw:effect.rawPoints,adjustment:amount.adjustment,
			activityId:award?.activityId,recordedOn:award?.recordedOn,
			activityBase:effect.kind === 'base_award' || effect.kind === 'approved_appeal' && !!award?.activityId, input:{
			...effect.input,id:'approved:'+effect.sourceId, entitlementRef:effect.entitlementRef,
			effectivePoints:integer(effect.effectivePoints),
		} });
	}
	for (const award of snapshot.awards) {
		if (claimed.has(award.id) || heldScores.has(award.id) || legacyDuplicates.has(award.id) ||
			![award.semesterId,award.targetSemesterId].includes(semesterId)) continue;
		if (award.claimState === 'quarantined' || award.targetSemesterId !== award.semesterId ||
			award.recognitionId && award.activityId) {
			add('integrity_exception','invalid_award_source');
		} else if (award.changeCount || award.adjustments.length) {
			add('integrity_exception','effective_amount_requires_review');
		} else if (award.participationActive || award.recognitionId || award.claimOrigin !== 'participation') {
			add('unavailable','policy_mapping_unavailable');
		}
	}
	const recognitionRefs = new Set(normalized.flatMap(row => row.kind === 'approved_recognition' && row.input.occurrenceRef ? [row.input.occurrenceRef] : []));
	const requestEvidence = new Map(snapshot.approved.evidenceProvenance?.map(row => [row.recordId,row]));
	const heldEvidence = new Set(snapshot.approved.heldNative?.evidence.map(row => `${row.recordId}:${row.revision}`));
	for (const row of contributions) {
		const occurrenceRef = row.occurrenceRef ?? row.activityId ?? undefined;
		if (row.semesterId !== semesterId || localDuplicates.has(row.recordId) || row.evidenceId && linked.has(row.evidenceId) ||
			occurrenceRef && crossTermRecognitionRefs.has(occurrenceRef) || heldEvidence.has(`${row.recordId}:${row.revision}`)) continue;
		if (!policy || row.policyKey !== policy.policyKey || row.interpretationRevision !== policy.revision) {
			add('unavailable','policy_mapping_unavailable'); continue;
		}
		if (!row.entry || !validLink(row,snapshot)) { add('integrity_exception','invalid_evidence_link'); continue; }
		const accepted = validateTrainingPolicyEntry(policy,row.entry);
		const attestation = row.evidenceId && snapshot.links.get(row.evidenceId)?.attestation?.trim();
		if (accepted.kind !== 'accepted' || accepted.group !== row.group || (accepted.rule?.key ?? null) !== row.ruleKey ||
			accepted.points !== row.points || (accepted.rule?.scope === 'occurrence' && !row.occurrenceRef && !row.activityId) ||
			(policy.config && row.evidenceId && !attestation)) {
			add('integrity_exception','invalid_evidence_link'); continue;
		}
		const official = row.activityId ? snapshot.activityVersions?.get(row.activityId) : undefined;
		if (row.activityId && (!official || official.semesterId !== row.semesterId ||
			official.policyKey !== row.policyKey || official.revision !== row.interpretationRevision)) {
			add('unavailable','activity_award_official_evidence_unavailable'); continue;
		}
		if (row.activityId && (!accepted.rule || !activityAwardRule(accepted.rule) ||
			row.occurrenceRef !== null && row.occurrenceRef !== row.activityId)) {
			add('integrity_exception','invalid_activity_award_identity'); continue;
		}
		const eligible = !official || activityAwardEligible(accepted.rule!,row.studentId,official.snapshot);
		const approval = requestEvidence.get(row.recordId);
		const approvedRevision = approval?.revision === row.revision ? approval : undefined;
		const entitlementRef = accepted.rule && occurrenceRef && (row.activityId || approvedRevision || recognitionRefs.has(occurrenceRef))
			? policyOccurrenceEntitlementRef(row.studentId,occurrenceRef,accepted.rule.group) : undefined;
		const base = eligible && row.activityId && accepted.rule ? normalized.find(item =>
			item.activityBase && item.input.occurrenceRef === row.activityId &&
			item.input.entitlementRef === entitlementRef && item.input.entry.kind === 'rule' &&
			isActivityBaseReplacement(policy,item.input.entry.ruleKey,accepted.rule!.key)) : undefined;
		normalized.push({ kind:row.activityId ? 'additional_award' : approvedRevision ? 'approved_appeal' : 'non_activity',
			raw:row.points === null ? null : String(row.points),adjustment:null,activityId:row.activityId,recordedOn:row.recordedOn,input:{
				id:'evidence:'+row.recordId,studentId,semesterId,state:row.status,entry:row.entry,provenance:'verified',eligibility:eligible ? 'verified' : 'ineligible',
				occurrenceRef,entitlementRef,
				requiredSessionsMet:row.activityId ? eligible : approvedRevision?.requiredSessionsMet,
				firstRoundCompleted:accepted.rule?.config?.eligibility === 'first_round'
					? approvedRevision ? approvedRevision.firstRoundCompleted : !!attestation : undefined,
				...(base && { replacesId:base.input.id }),
			} });
	}

	const result = evaluateTrainingPolicy({ policy,studentId,semesterId,contributions:normalized.map(row=>row.input),
		orientation:snapshot.approved.orientation ?? (normalized.length ? 'unknown' : 'not_applicable'),
		classification:snapshot.context,requiredGroups:snapshot.approved.requiredGroups });
	const status = findings.some(issue=>issue.status === 'integrity_exception') || result.status === 'integrity_exception' ? 'integrity_exception'
		: findings.length || result.status === 'unavailable' ? 'unavailable'
			: result.classification.status === 'not_assessed' ? 'not_assessed' : result.status;
	const reasonCodes = unique([...findings.map(finding=>finding.reason),...result.issues.filter(issue=>!issue.id).map(issue=>issue.reason)]);
	const excluded = new Set(result.excludedIds);
	const rowFindings = new Map<string,string[]>();
	for (const finding of result.issues) if (finding.id) {
		const reasons = rowFindings.get(finding.id) ?? [];
		reasons.push(finding.reason);
		rowFindings.set(finding.id,reasons);
		if (!reasonCodes.includes(finding.reason)) reasonCodes.push(finding.reason);
	}
	const items = normalized.flatMap(row=>{
		if (!policy) return [];
		const validated = validateTrainingPolicyEntry(policy,row.input.entry);
		if (validated.kind !== 'accepted') return [];
		const rule = validated.rule;
		const sectionKey = rule?.section ?? policy.assessments.get(validated.group)?.section;
		if (!sectionKey) return [];
		const effect = result.contributionEffects.get(row.input.id);
		const reasons = rowFindings.get(row.input.id) ?? [];
		const state = reasons.length ? 'requires_review'
			: excluded.has(row.input.id) || rule && !effect ? 'excluded'
				: row.input.state === 'unknown' ? 'unknown' : scaled(row.raw) === 0n ? 'confirmed_zero' : 'included';
		return [{ contributionId:fingerprint([row.input.id]), category:Number(sectionKey[0]), sectionKey,
			ruleKey:rule?.key ?? null, groupKey:validated.group, state, source:row.kind, sourceLabel:rule?.key ?? validated.group,
			rawPoints:row.raw, effectivePoints:effect?.points ?? (state === 'confirmed_zero' || state === 'excluded' ? '0' : null),
			adjustmentPoints:row.adjustment, reasonCodes:unique([...reasons,...(effect?.reason ? [effect.reason] : [])]) }];
	}).sort((a,b)=>a.category-b.category || a.sectionKey.localeCompare(b.sectionKey) || a.contributionId.localeCompare(b.contributionId));
	const totals = status === 'available' ? result.total : null;
	const summary = {
		semesterId,policyKey:policy?.policyKey ?? null,interpretationRevision:policy?.revision ?? null,status,total:totals,
		minimum:policy ? policy.config?.assessment.minimum ?? 0 : null,
		maximum:policy ? policy.config?.assessment.maximum ?? 100 : null,
		provisionalTotal:totals !== null && result.classification.status === 'incomplete' ? totals
			: status === 'incomplete' ? result.verifiedSubtotal : null,
		confirmedZero:totals === 0 && result.classification.status === 'classified',
		semesterCapExcess:totals === null ? null : result.semesterCapExcess,
		classificationStatus:result.classification.status === 'not_assessed' ? 'not_assessed'
			: status === 'integrity_exception' || status === 'unavailable' ? 'unavailable' : result.classification.status,
		classification:totals !== null && result.classification.status === 'classified' ? result.classification.grade : null,
		reasonCodes, categories:policy ? result.categories.map((category,index)=>{
			const sections = new Map<string,{ ruleKey:string;rawPoints:string;effectivePoints:string|null;reasonCodes:string[] }[]>();
			for (const [ruleKey,amount] of result.breakdown) {
				const rule=policy.rules.get(ruleKey)!;
				if (rule.category !== index+1) continue;
				const entries = sections.get(rule.section) ?? [];
				entries.push({ ruleKey,rawPoints:amount.raw,effectivePoints:category.overridden ? '0' : amount.effective,
					reasonCodes:unique([...(amount.raw !== amount.effective ? ['rule_limit',
						...(rule.maxOccurrences === undefined ? [] : ['rule_occurrence_limit:'+rule.maxOccurrences]),
						...(rule.maxPoints === undefined ? [] : ['rule_points_limit:'+rule.maxPoints]),
					] : []),
						...(category.overridden ? ['orientation_override'] : [])]) });
				sections.set(rule.section,entries);
			}
			for (const item of items) if (item.category === index+1 && !sections.has(item.sectionKey)) sections.set(item.sectionKey,[]);
			const sum = (values: readonly (string|null)[]) => values.some(value=>value === null) ? null
				: String(values.reduce<bigint>((total,value)=>total+BigInt(value!),0n));
			const hasRows = items.some(item=>item.category === index+1 && item.rawPoints !== null);
			const semantics = policy.config?.categories[index];
			return { category:index+1,maximum:category.maximum,
				...(semantics && { label:semantics.label, polarity:semantics.polarity }),rawPoints:hasRows ? category.raw : null,
				effectivePoints:hasRows || category.overridden ? String(category.effective) : null,
				reasonCodes:category.maximum === null ? [] : category.overridden ? ['orientation_override'] : BigInt(category.raw)>BigInt(category.maximum) ? ['category_limit']
					: BigInt(category.raw)<0n ? ['category_floor'] : [],
				sections:[...sections].sort(([a],[b])=>a.localeCompare(b)).map(([sectionKey,rules])=>{
					const groupItems=items.filter(item=>item.sectionKey===sectionKey);
					const empty: Amounts|null = groupItems.some(item=>item.state==='confirmed_zero') ? { raw:'0',effective:'0' } : null;
					return { sectionKey,rawPoints:rules.length ? sum(rules.map(rule=>rule.rawPoints)) : empty?.raw ?? null,
						effectivePoints:rules.length ? sum(rules.map(rule=>rule.effectivePoints)) : empty?.effective ?? null,
						reasonCodes:unique(groupItems.flatMap(item=>item.reasonCodes)),
						rules:rules.sort((a,b)=>a.ruleKey.localeCompare(b.ruleKey)) };
				}) };
		}) : [],
	};
	// Report filters apply to verified source metadata without exposing it on the student API.
	const reportItems = new Map(normalized.map(row => [fingerprint([row.input.id]),
		{ activityId:row.activityId ?? null,recordedOn:row.recordedOn }]));
	return { summary,items,policy,reportItems };
}

function validLink(row: OwnedTrainingPolicySnapshot['evidence'][number],snapshot: OwnedTrainingPolicySnapshot) {
	if (!row.ruleKey) return row.evidenceId === null;
	const link = row.evidenceId ? snapshot.links.get(row.evidenceId) : undefined;
	return Boolean(link && link.studentId === row.studentId && link.semesterId === row.semesterId &&
		link.activityId === row.activityId && link.policyKey === row.policyKey && link.ruleKey === row.ruleKey &&
		row.points !== null && scaled(link.points) === BigInt(row.points)*100n &&
		link.occurrenceKey === 'function7:'+row.recordId+':'+row.revision &&
		link.ref.startsWith('function7-review:'+link.reviewId+':rows:') && link.status === 'verified' && link.actor === link.eventActor &&
		(!row.activityId || link.attestation?.trim()));
}

export class OwnedTrainingPolicyScoreService {
	constructor(private readonly pool: Pick<Pool,'connect'>, private readonly sources?: ApprovedPolicySourceReader,
		private readonly scopedPool?: Pick<Pool,'connect'>, private readonly contributionPopulation?:OwnedContributionPopulation) {}

	async read(actor: string, semesterId: string, includeFinalAggregates = false) {
		return this.withOwnedSnapshot(actor,async (db,studentId)=>{
			const exists = await db.query('SELECT semester_id FROM "Semester" WHERE semester_id=$1',[semesterId]);
			if (!exists.rowCount) return missing();
			const score = await this.readStage(db,studentId,semesterId);
			return includeFinalAggregates ? { ...score,finalAggregates:await this.readAggregates(db,studentId,semesterId) } : score;
		});
	}

	async contributions(actor:string,semesterId:string) {
		return this.read(actor,semesterId);
	}

	private async readAggregates(db: PoolClient, student: string, semester: string) {
		const available = await hasScoringRoutine(db,'public.d2b_owned_aggregate(text)');
		type Row = { term_ref: string; academic_year: string; term_code: ConductCalendarTerm['kind'];
			semester_id: string; ended: boolean; final_summary: null | {
				status: string; total: number | null; minimum: number; maximum: number;
				policyKey: string; interpretationRevision: string;
			} };
		const rows = available ? (await db.query<Row>('SELECT * FROM public.d2b_owned_aggregate($1)',[student])).rows : [];
		const terms: ConductCalendarTerm[] = rows.map(row => ({
			termRef:row.term_ref,academicYear:row.academic_year,kind:row.term_code,semesterId:row.semester_id,
			applicability:'applicable',timing:row.ended ? 'ended' : 'ongoing',
		}));
		const results = rows.flatMap(({ semester_id:semesterId, final_summary:result }):
			Parameters<typeof aggregateFinalTrainingScores>[0]['results'][number][] => {
			if (!result) return [];
			if (result.status === 'not_assessed') return [{ semesterId,status:'not_assessed' }];
			if (result.status !== 'available' || result.total === null) return [{ semesterId,status:'unavailable' }];
			return [{ semesterId,status:'assessed',total:result.total,scale:{
				ref:JSON.stringify([result.policyKey,result.interpretationRevision]),
				minimum:result.minimum,maximum:result.maximum,
			} }];
		});
		// Individual pinned terms establish known coverage. There is no certified complete curriculum list.
		const aggregate = (scope: Parameters<typeof aggregateFinalTrainingScores>[1]) => {
			const value = aggregateFinalTrainingScores({ calendar:rows.length ? 'incomplete' : 'unavailable',terms,results }, scope);
			return { ...value,mean:value.mean && {
				numerator:String(value.mean.numerator),denominator:String(value.mean.denominator),
			} };
		};
		const year = rows.find(row => row.semester_id === semester)?.academic_year ?? null;
		return { academicYear:year,...(year ? { annual:aggregate({ kind:'year',academicYear:year }) } : {}),
			degree:aggregate({ kind:'degree' }) };
	}

	private async readStage(db: PoolClient, student: string, semester: string) {
		type Evaluation = Awaited<ReturnType<typeof readAuthoritativeTrainingScore>>;
		type Snapshot = { published_at: Date; feedback_until: Date; feedback_open: boolean } & (
			{ stage:'final'; summary:Evaluation['summary']; contributions:Evaluation['items'] } |
			{ stage:'preliminary'; summary:null; contributions:null });
		let publication: { resultStage: TrainingResultStage; publishedAt?: string; feedbackUntil?: string } = { resultStage:'live' };
		if (await hasScoringRoutine(db,'public.d2b_owned_result(text,integer)')) {
			const { rows: [result] } = await db.query<Snapshot>(
				'SELECT * FROM public.d2b_owned_result($1,$2)',[student,semester]);
			if (result) {
				const resultStage: TrainingResultStage = result.stage === 'final' ? 'final'
					: result.feedback_open ? 'preliminary' : 'pending_finalization';
				publication = { resultStage,publishedAt:result.published_at.toISOString(),feedbackUntil:result.feedback_until.toISOString() };
				if (result.stage === 'final') return {
					summary: { ...result.summary,...publication },
					profile:'declarative' as const, items:result.contributions,
					ruleKeys:undefined, reportItems:new Map<string,{activityId:string|null}>(),
				};
			}
		}
		const live = await this.withActivityLabels(db,
			await readAuthoritativeTrainingScore(db,student,semester,this.sources,this.contributionPopulation));
		return { ...live,summary:{ ...live.summary,...publication } };
	}

	private async withActivityLabels<T extends { items:{ contributionId:string; sourceLabel:string }[];
		reportItems:ReadonlyMap<string,{ activityId:string|null }> }>(db:PoolClient,evaluated:T):Promise<T> {
		// Only resolve titles for contributions already admitted by the owned evaluator.
		// Keep internal activity IDs and report metadata off the student response.
		const activityIds = [...new Set(evaluated.items.flatMap(item => {
			const id = evaluated.reportItems.get(item.contributionId)?.activityId;
			return id ? [id] : [];
		}))];
		if (!activityIds.length) return evaluated;
		const { rows: [access] } = await db.query<{ readable: boolean }>(`
			SELECT coalesce(has_column_privilege(to_regclass('public."Activity"'),'activity_id','SELECT')
				AND has_column_privilege(to_regclass('public."Activity"'),'title','SELECT'),false) AS readable`);
		if (!access?.readable) return evaluated;
		const { rows } = await db.query<{ activityId: string; title: string }>(`
			SELECT activity_id AS "activityId", title FROM "Activity" WHERE activity_id=ANY($1::text[])`, [activityIds]);
		const titles = new Map(rows.map(row => [row.activityId,row.title?.trim()]));
		return { ...evaluated, items:evaluated.items.map(item => {
			const id = evaluated.reportItems.get(item.contributionId)?.activityId;
			const title = id ? titles.get(id) : undefined;
			return title ? { ...item, sourceLabel:title } : item;
		}) };
	}

	async current(actor: string) {
		return this.withOwnedSnapshot(actor,async (db,studentId,runtime)=>{
			const semester = await currentStudentSemester(runtime,studentId);
			return semester ? (await this.readStage(db,studentId,semester)).summary : null;
		});
	}

	private withOwnedSnapshot<T>(actor: string, read: (db: PoolClient, studentId: string, runtime: PoolClient) => Promise<T>) {
		return withTransaction(this.pool,async db=>{
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
			if (this.scopedPool && this.scopedPool !== this.pool && await privateScoringScopeRequired(db)) {
				return withTransaction(this.scopedPool,async scoped=>{
					await scoped.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
					const studentId = await function7StudentIdentity(scoped,actor,['score.read_own']);
					if (!await bindPrivateScoringScope(scoped,{ operation:'owned_score',actor,student:studentId,semester:null })) {
						throw new Function7Error(503,'SCORE_UNAVAILABLE','The authorized score source is unavailable');
					}
					return read(scoped,studentId,db);
				});
			}
			const studentId = await function7StudentIdentity(db,actor,['score.read_own']);
   if (await privateScoringScopeRequired(db) &&
       !await bindPrivateScoringScope(db,{operation:'owned_score',actor,student:studentId,semester:null})) {
    throw new Function7Error(503,'SCORE_UNAVAILABLE','The authorized score source is unavailable');
   }
   return read(db,studentId,db);
		});
	}

}
