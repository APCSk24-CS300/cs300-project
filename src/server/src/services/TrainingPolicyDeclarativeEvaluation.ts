import { usesOfficialBase, type OfficialBase } from './OfficialBase.ts';
import type { DeclarativePolicyInterpretation, DeclarativeRuleCapability, OccurrenceKind,
	PolicyLane } from './TrainingPolicyDeclarativeModel.ts';
import { evaluatePolicyPredicates, parsePolicyDecimal, scopedFactValue, type ScopedPolicyFacts } from './TrainingPolicyFacts.ts';

export type PolicyUnit = { kind: 'semester' } |
	{ kind: 'occurrence'; occurrenceKind: OccurrenceKind; occurrenceRef: string };

/** A projection of a rule-bound attestation independently checked by the evidence owner. */
export interface ScopedPolicyAttestation {
	readonly ruleKey: string;
	readonly packageDigest: string;
	readonly subjectRef: string;
	readonly semesterId: string;
	readonly lane: PolicyLane;
	readonly unit: PolicyUnit;
	readonly eligible: boolean;
}

/** The caller supplies only facts and evidence already checked for this exact evaluation context. */
export interface DeclarativeCandidateContext {
	readonly subjectRef: string;
	readonly semesterId: string;
	readonly lane: PolicyLane;
	readonly unit: PolicyUnit;
	readonly facts: ScopedPolicyFacts;
	readonly attestation?: ScopedPolicyAttestation;
	readonly officialBase?: OfficialBase;
	readonly reviewPending?: true;
}

export type DeclarativePolicyEntry =
	| { kind: 'rule'; ruleKey: string; points?: number }
	| { kind: 'measurement'; group: string }
	| { kind: 'assessment_zero'; group: string };

type UnavailableReason = 'FACT_REQUIRED' | 'FACT_AUTHORITY_INVALID' | 'REVIEW_REQUIRED' | 'MEASUREMENT_GAP';
type InvalidReason = 'INVALID_REFERENCE' | 'INVALID_SCOPE' | 'LANE_NOT_ALLOWED' | 'INVALID_AMOUNT' |
	'INVALID_MEASUREMENT' | 'ZERO_NOT_ALLOWED';
export type DeclarativeEntryResult =
	| { status: 'eligible'; group: string; category: number; points: number; capability: Readonly<DeclarativeRuleCapability> }
	| { status: 'confirmed_zero'; group: string; category: number; points: 0; capability?: Readonly<DeclarativeRuleCapability> }
	| { status: 'not_applicable'; group: string }
	| { status: 'ineligible'; group: string; code: 'VERIFIED_INELIGIBLE' }
	| { status: 'unavailable'; group: string; code: UnavailableReason }
	| { status: 'invalid'; group?: string; code: InvalidReason };

function sameUnit(a: PolicyUnit, b: PolicyUnit): boolean {
	if (a.kind === 'semester') return b.kind === 'semester';
	return b.kind === 'occurrence' && a.occurrenceKind === b.occurrenceKind && a.occurrenceRef === b.occurrenceRef;
}

function ineligible(group: string): DeclarativeEntryResult {
	return { status: 'ineligible', group, code: 'VERIFIED_INELIGIBLE' };
}

function unavailable(group: string, code: UnavailableReason): DeclarativeEntryResult {
	return { status: 'unavailable', group, code };
}

function invalid(group: string | undefined, code: InvalidReason): DeclarativeEntryResult {
	return { status: 'invalid', group, code };
}

type BandSelection = { capability: Readonly<DeclarativeRuleCapability> } | { result: DeclarativeEntryResult };
export function allowsDeclarativePolicyLane(policy:DeclarativePolicyInterpretation, capability:Readonly<DeclarativeRuleCapability>, lane:PolicyLane) {
	const { rule,group } = capability;
	if (rule.metadata.scoring.allowedLanes.includes(lane)) return true;
	// The technical zero band measures the same semester Base assessment as its positive band.
	return lane === 'base_activity' && group.key === '2.2' && group.scope === 'semester' &&
		rule.metadata.points === 0 && !!rule.metadata.scoring.measurement &&
		(policy.rulesByGroup[group.key] ?? []).some(option => option.baseProjection === 'semester_assessment');
}

export function selectBand(policy: DeclarativePolicyInterpretation, key: string, facts: ScopedPolicyFacts): BandSelection {
	const measurement = policy.groups[key]?.assessment?.measurement;
	if (!measurement) return { result: invalid(key, 'INVALID_MEASUREMENT') };
	const value = parsePolicyDecimal(scopedFactValue(facts, measurement.fact));
	if (value === undefined) return { result: unavailable(key, 'FACT_REQUIRED') };
	if (value < parsePolicyDecimal(measurement.domain.minimum)! || value > parsePolicyDecimal(measurement.domain.maximum)!) {
		return { result: invalid(key, 'INVALID_MEASUREMENT') };
	}
	const effect = policy.rulesByGroup[key]?.find(({ rule }) => {
		const band = rule.metadata.scoring.measurement!;
		const lower = parsePolicyDecimal(band.lower)!;
		const upper = parsePolicyDecimal(band.upper)!;
		return (value > lower || value === lower && band.lowerInclusive) &&
			(value < upper || value === upper && band.upperInclusive);
	});
	if (!effect) return { result: unavailable(key, 'MEASUREMENT_GAP') };
	return { capability: effect };
}

export function validateDeclarativePolicyEntry(policy: DeclarativePolicyInterpretation, entry: DeclarativePolicyEntry,
	context: DeclarativeCandidateContext): DeclarativeEntryResult {
	const explicitRule = entry.kind === 'rule' ? policy.rules[entry.ruleKey] : undefined;
	const key = entry.kind === 'rule' ? explicitRule?.group.key : entry.group;
	const group = key && policy.groups[key];
	if (!group) return invalid(key, 'INVALID_REFERENCE');
	const { facts, unit, lane } = context;
	const groupKey = group.key;
	if (group.scope !== unit.kind || unit.kind === 'occurrence' &&
		(unit.occurrenceKind !== group.occurrenceKind || !unit.occurrenceRef.trim())) {
		return invalid(groupKey, 'INVALID_SCOPE');
	}
	if (explicitRule && !allowsDeclarativePolicyLane(policy,explicitRule,lane)) return invalid(groupKey, 'LANE_NOT_ALLOWED');
	// B1 is an alternative authority for internal Base only. It asserts no reviewed facts.
	if (lane === 'base_activity' && usesOfficialBase(policy)) {
		const basis = context.officialBase;
		if (!explicitRule || entry.kind !== 'rule' || explicitRule.baseProjection === 'none' ||
			!basis || basis.kind !== 'official_base_v1' || basis.packageDigest !== policy.packageDigest ||
			basis.ruleKey !== entry.ruleKey || basis.studentId !== context.subjectRef || basis.semesterId !== context.semesterId ||
			!basis.registrationId || !basis.activityId || basis.lane !== lane || !sameUnit(unit,basis.unit) ||
			unit.kind === 'occurrence' && unit.occurrenceRef !== basis.activityId || context.attestation || context.reviewPending ||
			scopedFactValue(facts,'participation.officialEligible') !== true) return unavailable(groupKey,'FACT_AUTHORITY_INVALID');
		const { category,rule } = explicitRule;
		const { points } = rule.metadata;
		if (points <= 0 || entry.points !== undefined && entry.points !== points) return invalid(groupKey,'INVALID_AMOUNT');
		return { status:'eligible', group:groupKey, category, points, capability:explicitRule };
	}
	const applicability = evaluatePolicyPredicates(group.assessment?.appliesWhen, facts);
	const measurementFact = group.assessment?.measurement?.fact;
	if (applicability === 'false' || measurementFact && facts[measurementFact]?.status === 'non_applicable') {
		return { status: 'not_applicable', group: groupKey };
	}
	if (entry.kind === 'assessment_zero') {
		if (lane !== 'non_activity' || group.assessment?.confirmation !== 'allow_attested_zero') return invalid(groupKey, 'ZERO_NOT_ALLOWED');
		if (applicability === 'unknown') return unavailable(groupKey, 'FACT_REQUIRED');
		const zero = scopedFactValue(facts, 'assessment.zeroVerified');
		if (zero === false) return ineligible(groupKey);
		if (zero !== true) return unavailable(groupKey, 'FACT_REQUIRED');
		return { status: 'confirmed_zero', group: groupKey, category: policy.rulesByGroup[groupKey]![0].category, points: 0 };
	}
	const explicitPredicate = explicitRule && evaluatePolicyPredicates(explicitRule.rule.metadata.scoring.allOf, facts);
	if (explicitPredicate === 'false') return ineligible(groupKey);
	let capability = explicitRule;
	if (group.assessment?.measurement || entry.kind === 'measurement') {
		const selection = selectBand(policy, groupKey, facts);
		if ('result' in selection) return selection.result;
		if (explicitRule && explicitRule !== selection.capability) return ineligible(groupKey);
		capability = selection.capability;
	}
	if (!capability) return invalid(groupKey, 'INVALID_REFERENCE');
	const { rule, category } = capability;
	const { scoring, points } = rule.metadata;
	if (!allowsDeclarativePolicyLane(policy,capability,lane)) return invalid(groupKey, 'LANE_NOT_ALLOWED');
	if (entry.kind === 'rule' && entry.points !== undefined && entry.points !== points) return invalid(groupKey, 'INVALID_AMOUNT');
	if (scoring.eligibility === 'review_required') return unavailable(groupKey, 'REVIEW_REQUIRED');
	const predicate = explicitPredicate ?? evaluatePolicyPredicates(scoring.allOf, facts);
	const official = lane === 'base_activity' && capability.baseProjection === 'native_occurrence'
		? scopedFactValue(facts, 'participation.officialEligible') : true;
	if (predicate === 'false' || official === false) return ineligible(groupKey);
	const attestation = context.attestation;
	if (attestation) {
		if (attestation.ruleKey !== rule.ruleKey || attestation.packageDigest !== policy.packageDigest ||
			attestation.subjectRef !== context.subjectRef || attestation.semesterId !== context.semesterId ||
			attestation.lane !== lane || !sameUnit(attestation.unit, unit)) {
			return unavailable(groupKey, 'FACT_AUTHORITY_INVALID');
		}
		if (attestation.eligible === false) return ineligible(groupKey);
	}
	if (predicate === 'unknown' || official !== true || applicability === 'unknown' || context.reviewPending ||
		scoring.attestationRequired && attestation?.eligible !== true) {
		return unavailable(groupKey, 'FACT_REQUIRED');
	}
	return points === 0 ? { status: 'confirmed_zero', group: groupKey, category, points, capability } :
		{ status: 'eligible', group: groupKey, category, points, capability };
}

/** Coverage uses a selected group result from B2, after any entitlement arbitration. */
export function evaluateDeclarativeAssessmentCoverage(policy: DeclarativePolicyInterpretation, group: string,
	facts: ScopedPolicyFacts, effective?: DeclarativeEntryResult) {
	const assessment = policy.groups[group]?.assessment;
	if (!policy.groups[group]) return { status: 'invalid_group' } as const;
	const applies = evaluatePolicyPredicates(assessment?.appliesWhen, facts);
	const measurementFact = assessment?.measurement?.fact;
	if (applies === 'false' || measurementFact && facts[measurementFact]?.status === 'non_applicable') {
		return { status: 'not_applicable' } as const;
	}
	if (applies === 'true' && effective?.group === group &&
		(effective.status === 'eligible' || effective.status === 'confirmed_zero')) {
		return { status: 'assessed', points: effective.points } as const;
	}
	if (assessment?.required) return { status: 'incomplete', code: 'FACT_REQUIRED' } as const;
	if (applies === 'unknown' || effective?.group === group && effective.status === 'unavailable') return { status: 'unknown' } as const;
	return { status: 'optional' } as const;
}

/** Apply configured category limits to resolved signed subtotals, then clamp the exact sum. */
export function boundDeclarativePolicyCategories(policy: DeclarativePolicyInterpretation, subtotals: ReadonlyMap<number, bigint>) {
	const definitions = Object.values(policy.categoriesById).filter(category => category !== undefined)
		.sort((a, b) => a.order - b.order);
	for (const [category, raw] of subtotals) {
		const definition = policy.categoriesById[category];
		if (!definition) return { status: 'invalid', category, code: 'INVALID_REFERENCE' } as const;
		if (definition.polarity === 'deduction' && raw > 0n) return { status: 'invalid', category, code: 'INVALID_AMOUNT' } as const;
	}
	const categories = definitions.map(({ category, cap }) => {
		const raw = subtotals.get(category) ?? 0n;
		const effective = cap === null ? raw : raw < 0n ? 0n : raw > BigInt(cap) ? BigInt(cap) : raw;
		return { category, cap, raw, effective };
	});
	const sum = categories.reduce((total, category) => total + category.effective, 0n);
	const minimum = BigInt(policy.assessment.minimum);
	const maximum = BigInt(policy.assessment.maximum);
	const total = sum < minimum ? minimum : sum > maximum ? maximum : sum;
	return { status: 'bounded', categories, total: Number(total), semesterCapExcess: sum > maximum ? sum - maximum : 0n } as const;
}

export type ExactPolicyScore = number | { readonly numerator: bigint; readonly denominator: bigint };

/** Classify an already resolved subtotal using only scoped assessment context. */
export function classifyDeclarativePolicyScore(policy: DeclarativePolicyInterpretation, score: ExactPolicyScore | null,
	facts: ScopedPolicyFacts) {
	const { assessment } = policy;
	const incomplete = (code: 'FACT_REQUIRED' | 'ASSESSMENT_EXCEPTION_CONFLICT' | 'REVIEW_REQUIRED') =>
		({ status: 'incomplete', code, total: null } as const);
	const discipline = scopedFactValue(facts, 'assessment.discipline');
	const evaluations = assessment.exceptions.map(exception => ({
		...exception, state: evaluatePolicyPredicates(exception.when, facts),
	}));
	const matched = evaluations.filter(effect => effect.state === 'true');
	const signature = (effect: typeof evaluations[number]) => effect.outcome + ':' + (effect.points ?? '');
	const selected = matched[0];
	if (selected && (matched.some(effect => signature(effect) !== signature(selected)) ||
		selected.outcome === 'fixed_total' && discipline !== undefined && discipline !== 'none')) {
		return incomplete('ASSESSMENT_EXCEPTION_CONFLICT');
	}
	if (selected?.outcome === 'requires_review') return incomplete('REVIEW_REQUIRED');
	if (evaluations.some(effect => effect.state === 'unknown' && (!selected || signature(effect) !== signature(selected)))) {
		return incomplete('FACT_REQUIRED');
	}
	if (selected?.outcome === 'not_assessed') return { status: 'not_assessed', total: null } as const;
	if ((selected?.outcome === 'fixed_total' || assessment.ceilings.length) && discipline === undefined) {
		return incomplete('FACT_REQUIRED');
	}
	const total = selected?.points ?? score;
	if (total === null) return incomplete('FACT_REQUIRED');
	if (typeof total === 'number' && !Number.isSafeInteger(total)) {
		return { status: 'invalid', code: 'INVALID_AMOUNT', total: null } as const;
	}
	const { numerator, denominator } = typeof total === 'number' ? { numerator: BigInt(total), denominator: 1n } : total;
	if (denominator <= 0n || numerator < BigInt(assessment.minimum) * denominator ||
		numerator > BigInt(assessment.maximum) * denominator) {
		return { status: 'invalid', code: 'INVALID_AMOUNT', total: null } as const;
	}
	const ceiling = assessment.ceilings.find(row => row.discipline === discipline);
	const gradeBands = assessment.gradeBands;
	const ceilingRank = ceiling ? gradeBands.findIndex(row => row.gradeKey === ceiling.gradeKey) : gradeBands.length - 1;
	const higher = gradeBands.findIndex(row => BigInt(row.minimumInclusive) * denominator > numerator);
	const rank = higher === -1 ? gradeBands.length - 1 : higher - 1;
	return { status: 'classified', total, gradeKey: gradeBands[Math.min(rank, ceilingRank)].gradeKey } as const;
}
