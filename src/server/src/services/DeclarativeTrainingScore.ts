import type { PoolClient } from 'pg';
import { hasActivityPolicyAccess } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { readCertifiedFaculties } from '../repositories/FacultyAuthorityRepository.ts';
import type { PolicyContributionSource } from '../repositories/OwnedTrainingPolicyScoreRepository.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import type { PolicyDisplayText } from '../repositories/TrainingPolicyTextRepository.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { readCurrentAssessment, type CurrentAssessment } from './TrainingAssessmentPublisher.ts';
import { readTrainingPolicyEntitlements } from './TrainingEvidenceOccurrence.ts';
import type { BoundEvidencePolicy } from './TrainingEvidenceProof.ts';
import type { PolicyLocalization } from './TrainingPolicyDeclarativeModel.ts';
import { boundDeclarativePolicyCategories, classifyDeclarativePolicyScore, evaluateDeclarativeAssessmentCoverage,
	type DeclarativeEntryResult } from './TrainingPolicyDeclarativeEvaluation.ts';
import type { ScopedPolicyFacts } from './TrainingPolicyFacts.ts';

/** The certified roster establishes school membership for the selected student and term. */
export async function hasCertifiedSchoolMembership(db: PoolClient, studentId: string, semesterId: string) {
	if (!await hasScoringRoutine(db, 'public.certified_faculty_for(text[],integer)')) return false;
	const [fact, extra] = await readCertifiedFaculties(db, semesterId, [studentId]);
	return !extra && fact?.student_user_id === studentId && !!fact.faculty_id && fact.revision > 0;
}

/** The caller has authenticated the subject and established policy applicability in this snapshot. */
export async function readDeclarativeScoreEntitlements(db: PoolClient, binding: BoundEvidencePolicy, studentId: string, semesterId: string) {
	const resolution = await readTrainingPolicyEntitlements(db, binding, studentId, { kind:'read', semesterId });
	if (resolution.kind !== 'resolved' || !('candidates' in resolution)) {
		return { kind:'unavailable', reason:'entitlement_comparison_held' } as const;
	}
	if (resolution.outcomes.some(item => item.state === 'held')) {
		return { kind:'unavailable', reason:'entitlement_comparison_held' } as const;
	}
	const bounded = boundDeclarativePolicyCategories(binding.compiled.interpretation, resolution.subtotals);
	if (bounded.status !== 'bounded') return { kind:'unavailable', reason:'entitlement_comparison_held' } as const;
	return { kind:'resolved', binding, resolution, bounded } as const;
}

type ReadEntitlements = Awaited<ReturnType<typeof readDeclarativeScoreEntitlements>> |
	{ kind:'unavailable'; reason:'policy_binding_unavailable' | 'policy_applicability_unavailable' };
type Contribution = {
	contributionId: string; category: number; sectionKey: string; ruleKey: string; groupKey: string;
	state: 'confirmed_zero' | 'included'; source: PolicyContributionSource; sourceLabel: string;
	rawPoints: string; effectivePoints: string | null; adjustmentPoints: null; reasonCodes: string[];
	display?: PolicyDisplayText;
};

function assessmentFacts(context: CurrentAssessment | null): ScopedPolicyFacts {
	if (!context || !Number.isFinite(Date.parse(context.verifiedAt))) return {};
	return {
		'assessment.discipline': { status:'verified', value:context.discipline },
		'assessment.suspended': { status:'verified', value:context.suspended },
		'assessment.expelled': { status:'verified', value:context.expelled },
		'assessment.specialStatus': { status:'verified', value:context.handbookStatus ?? 'ordinary' },
	};
}

export async function readDeclarativeScoreAssessment(db: PoolClient, studentId: string, semesterId: string) {
	if (!await hasActivityPolicyAccess(db, ['TrainingAssessmentContext'])) return null;
	return readCurrentAssessment(db, studentId, semesterId);
}

/** Present the entitlement and assessment engines' results without reallocating shared caps. */
export function presentDeclarativeTrainingScore(semesterId: string, bound: BoundEvidencePolicy | null,
	assessment: CurrentAssessment | null, result: ReadEntitlements) {
	const policy = bound?.compiled.interpretation;
	const ruleKeys = policy && new Set(Object.keys(policy.rules));
	const labels = new Map(bound?.compiled.canonicalPackage.definition.localization.map(label => [label.kind + ':' + label.key, label]));
	function display(kind: PolicyLocalization['kind'], key: string): PolicyDisplayText | undefined {
		const label = labels.get(kind + ':' + key);
		if (label) return {
			vi:{ label:label.vi.label,description:label.vi.description ?? null },
			en:{ label:label.en.label,description:label.en.description ?? null },
		};
	}
	const base = {
		semesterId, policyKey:policy?.policyKey ?? null, interpretationRevision:policy?.revision ?? null,
		maximum:policy?.assessment.maximum ?? null, minimum:policy?.assessment.minimum ?? null,
		provisionalTotal:null, total:null, semesterCapExcess:null, classification:null,
		confirmedZero:false,
	};
	const reportItems = new Map<string,{ activityId:string|null; recordedOn?:string }>();
	const items: Contribution[] = [];
	const shared = { profile:'declarative' as const, items, ruleKeys, reportItems,
		evaluationProvenance:result.kind === 'resolved' ? result.resolution.candidates.flatMap(candidate => {
			if (candidate.context.semesterId !== semesterId) return [];
			const source = result.resolution.sources.get(candidate.id);
			const unit = candidate.context.unit;
			return [{ source:source?.reference,revision:candidate.sourceRevision,ruleKey:candidate.ruleKey,
				groupKey:policy?.rules[candidate.ruleKey]?.group.key,lane:candidate.context.lane,activityId:candidate.activityId,
				occurrenceRef:unit.kind === 'occurrence' ? unit.occurrenceRef : null,
				occurrenceKind:unit.kind === 'occurrence' ? unit.occurrenceKind : null,
				achievementRef:candidate.achievementRef ?? null }];
		}) : [],
		evaluationRevision:result.kind === 'resolved' ? result.resolution.comparison : null };
	if (!policy || result.kind !== 'resolved') {
		return { ...shared, summary:{ ...base, status:'unavailable' as const, classificationStatus:'unavailable' as const,
			reasonCodes:[result.kind === 'unavailable' ? result.reason : 'policy_binding_unavailable'], categories:[] } };
	}

	const { resolution, bounded } = result;
	const outcomes = new Map(resolution.outcomes.map(outcome => [outcome.id,outcome]));
	const facts = assessmentFacts(assessment);
	const groups = new Map<string, { facts: ScopedPolicyFacts; entry: DeclarativeEntryResult }>();
	for (const candidate of resolution.candidates) {
		if (candidate.context.semesterId !== semesterId) continue;
		const outcome = outcomes.get(candidate.id);
		const source = resolution.sources.get(candidate.id);
		const rule = policy.rules[candidate.ruleKey];
		if (outcome?.state !== 'effective' || outcome.points === null || !source || !rule) continue;
		const { group, category } = rule;
		const points = outcome.points;
		if (group.scope === 'semester') {
			groups.set(group.key, { facts:{ ...candidate.context.facts,...facts }, entry:points === 0
				? { status:'confirmed_zero', group:group.key, category, points, capability:rule }
				: { status:'eligible', group:group.key, category, points, capability:rule } });
		}
		const contributionId = fingerprint([source.reference]);
		reportItems.set(contributionId,{ activityId:candidate.activityId });
		items.push({ contributionId, category, sectionKey:group.sectionKey, ruleKey:candidate.ruleKey, groupKey:group.key,
			state:points === 0 ? 'confirmed_zero' : 'included', source:source.kind, sourceLabel:candidate.ruleKey,
			rawPoints:String(points), effectivePoints:outcome.sharedPointLimit ? null : String(points), adjustmentPoints:null,
			reasonCodes:outcome.sharedPointLimit ? ['rule_limit'] : [], display:display('rule',candidate.ruleKey) });
	}
	const order = new Map(bounded.categories.map(({ category },index) => [category,index]));
	items.sort((a,b) => order.get(a.category)! - order.get(b.category)! || a.sectionKey.localeCompare(b.sectionKey) ||
		a.contributionId.localeCompare(b.contributionId));
	const exception = classifyDeclarativePolicyScore(policy,null,facts);
	const exempt = exception.status === 'classified' || exception.status === 'not_assessed';
	const reasonCodes = exempt ? [] : Object.values(policy.groups).flatMap(group => {
		if (!group?.assessment) return [];
		const effective = groups.get(group.key);
		const known = resolution.coverageFacts.get(group.key);
		const coverage = evaluateDeclarativeAssessmentCoverage(policy,group.key,
			effective?.facts ?? { ...known,...facts },effective?.entry);
		return coverage.status === 'unknown' || coverage.status === 'incomplete' ? ['missing_assessment:' + group.key] : [];
	});
	const subtotal = items.length ? bounded.total : null;
	const classification = exempt ? exception
		: classifyDeclarativePolicyScore(policy,reasonCodes.length ? null : subtotal,facts);
	const total = classification.status === 'classified' && typeof classification.total === 'number' ? classification.total : null;
	const status = classification.status === 'not_assessed' ? 'not_assessed' : total !== null ? 'available'
		: subtotal !== null || reasonCodes.length || (classification.status === 'incomplete' && classification.code !== 'FACT_REQUIRED')
			? 'incomplete' : 'no_records';
	const provisionalTotal = status === 'incomplete' && classification.status === 'incomplete' &&
		classification.code === 'FACT_REQUIRED' ? subtotal : null;
	if (classification.status === 'incomplete' && status === 'incomplete') reasonCodes.push(classification.code);

	const categories = bounded.categories.map(({ category, cap, raw, effective }) => {
		const sectionGroups = new Map<string, string[]>();
		for (const [key] of resolution.groupTotals) {
			const rule = policy.rulesByGroup[key]?.[0];
			if (rule?.category !== category) continue;
			const keys = sectionGroups.get(rule.group.sectionKey) ?? [];
			keys.push(key);
			sectionGroups.set(rule.group.sectionKey,keys);
		}
		let original = 0n;
		const sections = [...sectionGroups].sort(([a],[b]) => a.localeCompare(b)).map(([sectionKey,keys]) => {
			const groupKeys = new Set(keys);
			const totals = keys.map(key => resolution.groupTotals.get(key)!);
			const rawPoints = totals.reduce((sum,row) => sum + row.raw,0n);
			const effectivePoints = totals.reduce((sum,row) => sum + row.effective,0n);
			original += rawPoints;
			return { sectionKey, display:display('section',sectionKey), rawPoints:String(rawPoints), effectivePoints:String(effectivePoints),
				reasonCodes:rawPoints === effectivePoints ? [] : ['rule_limit'],
				rules:[...resolution.ruleTotals].filter(([ruleKey]) => groupKeys.has(policy.rules[ruleKey]!.group.key))
					.sort(([a],[b]) => a.localeCompare(b)).map(([ruleKey,amount]) => ({
						ruleKey, display:display('rule',ruleKey), rawPoints:String(amount.raw),
						effectivePoints:amount.effective === null ? null : String(amount.effective),
						reasonCodes:amount.raw === amount.effective ? [] : ['rule_limit'],
					})) };
		});
		return { category, maximum:cap, polarity:policy.categoriesById[category]!.polarity,
			display:display('category',String(category)), rawPoints:sections.length ? String(original) : null,
			effectivePoints:sections.length ? String(effective) : null,
			reasonCodes:raw === effective ? [] : [raw > effective ? 'category_limit' : 'category_floor'], sections };
	});
	return { ...shared, summary:{ ...base, status, total, provisionalTotal, reasonCodes, categories,
		confirmedZero:total === 0,
		semesterCapExcess:subtotal !== null && (provisionalTotal !== null || total !== null && exception.status !== 'classified')
			? Number(bounded.semesterCapExcess) : null,
		classificationStatus:classification.status === 'invalid' ? 'unavailable' as const
			: classification.status === 'incomplete' && classification.code !== 'FACT_REQUIRED' ? 'requires_review' as const : classification.status,
		classification:classification.status === 'classified' ? classification.gradeKey : null,
		classificationDisplay:classification.status === 'classified' ? display('grade',classification.gradeKey) : undefined,
	} };
}
