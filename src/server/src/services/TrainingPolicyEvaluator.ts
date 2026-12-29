import { categoryCaps, distinctEntitlementRevision, type ConfiguredAssessment, type PolicyInterpretation, type Rule } from './TrainingPolicyInterpretation.ts';
import { conflictsOnPolicyOccurrence } from './TrainingPolicyOccurrence.ts';
import type { PolicyProof } from './TrainingEvidenceProof.ts';

export { boundDeclarativePolicyCategories, classifyDeclarativePolicyScore, evaluateDeclarativeAssessmentCoverage,
	validateDeclarativePolicyEntry } from './TrainingPolicyDeclarativeEvaluation.ts';
export type { DeclarativeCandidateContext, DeclarativeEntryResult, DeclarativePolicyEntry, ExactPolicyScore,
	PolicyUnit, ScopedPolicyAttestation } from './TrainingPolicyDeclarativeEvaluation.ts';
export { evaluatePolicyPredicates } from './TrainingPolicyFacts.ts';
export type { PolicyFactId, ScopedPolicyFacts } from './TrainingPolicyFacts.ts';

export type PolicyEntry =
	| { kind: 'rule'; ruleKey: string; points?: number; policyProof?: PolicyProof; measurement?: string }
	| { kind: 'fact_attestation'; policyProof: PolicyProof; outcome: import('./TrainingPolicyDeclarativeEvaluation.ts').DeclarativeEntryResult['status'] }
	| { kind: 'points'; group: string; points: number }
	| { kind: 'measurement'; group: string; measurement: number }
	| { kind: 'unknown'; group: string }
	| { kind: 'orientation'; status: 'completed' | 'mandatory_not_completed' | 'unknown' };

type AcceptedEntry = { kind: 'accepted'; group: string; rule?: Rule; points: number | null;
	orientation?: 'completed' | 'mandatory_not_completed' | 'unknown' };
type EntryResult = AcceptedEntry | { kind: 'invalid' | 'unsupported'; reason: string };

export function validateTrainingPolicyEntry(policy: PolicyInterpretation, entry: PolicyEntry): EntryResult {
	if (entry.kind === 'fact_attestation' || entry.kind === 'rule' && entry.policyProof) {
		return { kind: 'unsupported', reason: 'declarative_proof' };
	}
	if (entry.kind === 'orientation') {
		return policy.assessments.has('orientation') ? { kind: 'accepted', group: 'orientation',
			points: null, orientation: entry.status } : { kind: 'unsupported', reason: 'orientation' };
	}
	if (entry.kind === 'unknown') {
		return policy.assessments.has(entry.group) ? { kind: 'accepted', group: entry.group, points: null }
			: { kind: 'unsupported', reason: 'assessment_group' };
	}
	if (entry.kind === 'measurement') {
		const rules = [...policy.rules.values()].filter(rule => rule.group === entry.group && rule.measurement);
		const { measurement } = entry;
		const domain = policy.assessments.get(entry.group)?.domain ??
			{ minimum: entry.group === 'gpa-improvement' ? -10 : 0, maximum: 10 };
		if (!rules.length || !Number.isFinite(measurement) || measurement < domain.minimum || measurement > domain.maximum) {
			return { kind: 'invalid', reason: 'measurement_outside_rule' };
		}
		const matches = rules.filter(({ measurement: band }) => band &&
			(measurement < band.maximumExclusive || (band.inclusiveMaximum && measurement === band.maximumExclusive)) &&
			(band.strictMinimum ? measurement > band.minimum : measurement >= band.minimum));
		if (matches.length === 1) return acceptRule(matches[0]);
		if (!matches.length && measurement <= Math.min(...rules.map(rule => rule.measurement!.minimum)) &&
			policy.assessments.get(entry.group)?.zero) {
			return { kind: 'accepted', group: entry.group, points: 0 };
		}
		return { kind: 'invalid', reason: 'measurement_outside_rule' };
	}
	if (entry.kind === 'points') {
		if (!Number.isSafeInteger(entry.points)) return { kind: 'invalid', reason: 'integer_required' };
		if (entry.points === 0 && policy.assessments.get(entry.group)?.zero) {
			return { kind: 'accepted', group: entry.group, points: 0 };
		}
		const rules = [...policy.rules.values()].filter(rule => rule.scope === 'semester' &&
			rule.group === entry.group && (rule.points === null || rule.points === entry.points));
		if (rules.length !== 1) return { kind: 'invalid', reason: 'select_rule_or_permitted_points' };
		return validateTrainingPolicyEntry(policy, { kind: 'rule', ruleKey: rules[0].key, points: entry.points });
	}
	const rule = policy.rules.get(entry.ruleKey);
	if (!rule) return { kind: 'unsupported', reason: 'rule' };
	return acceptRule(rule, entry.points);
}

function acceptRule(rule: Rule, supplied?: number): EntryResult {
	if (rule.config?.eligibility === 'review_required') return { kind: 'unsupported', reason: 'interpretation_requires_review' };
	if (rule.override) return { kind: 'invalid', reason: 'select_orientation_status' };
	const points = supplied ?? rule.points;
	if (points === null || !Number.isSafeInteger(points)) return { kind: 'invalid', reason: 'integer_required' };
	if (rule.points !== null ? points !== rule.points : points < 0 || rule.maxPoints === undefined || points > rule.maxPoints) {
		return { kind: 'invalid', reason: 'points_outside_rule' };
	}
	return { kind: 'accepted', group: rule.group, rule, points };
}

export type Orientation = 'not_applicable' | 'completed' | 'mandatory_not_completed' | 'unknown';

/**
 * Calculate the upstream Topic A/B deduction from supplied completion inputs.
 * Posting rule 6.4 requires reviewed evidence for the specific orientation round.
 */
export function civicOrientationDeduction(status: {
	topicACompleted: boolean;
	topicBCompletedCount: number;
	postASubmitted: boolean;
	requiredTopicBCount?: number;
}): { ruleKey: '6.4.incomplete-attendance' | '6.4.failed-assessment'; category: 6; points: -20 | -10 } | null {
	const requiredTopicBCount = status.requiredTopicBCount ?? 2;
	const missingA = !status.topicACompleted;
	const missingB = status.topicBCompletedCount < requiredTopicBCount;
	const missingAssessment = !status.postASubmitted;
	if (!missingA && !missingB && !missingAssessment) return null;
	if (missingA && missingB) {
		return { ruleKey: '6.4.incomplete-attendance', category: 6, points: -20 };
	}
	return { ruleKey: '6.4.failed-assessment', category: 6, points: -10 };
}
export interface ClassificationContext {
	discipline: 'none' | 'reprimand' | 'warning';
	disability: boolean;
	suspended: boolean;
	expelled: boolean;
	handbookStatus?: 'temporary_leave' | 'within_training_period_no_registered_courses'
		| 'completed_program_awaiting_graduation_eligibility' | 'requires_review' | null;
}

const grades = ['poor', 'weak', 'average', 'fairly_good', 'good', 'excellent'] as const;
export function classifyTrainingPolicyScore(score: number | null, context?: ClassificationContext, assessment?: ConfiguredAssessment) {
	if (context?.suspended || context?.expelled ||
		assessment && context?.handbookStatus === 'completed_program_awaiting_graduation_eligibility') return { status: 'not_assessed' } as const;
	if (score === null || !context) return { status: 'incomplete' } as const;
	if (!Number.isFinite(score) || score < (assessment?.minimum ?? 0) || score > (assessment?.maximum ?? 100) ||
		(assessment?.classificationMode !== 'continuous' && !Number.isInteger(score))) {
		return { status: 'requires_review' } as const;
	}
	const ceiling = context.discipline === 'none' ? 5 :
		assessment?.ceilings[context.discipline] ?? (context.discipline === 'warning' ? 2 : 3);
	const floor = !assessment && context.disability ? 3 : 0;
	if (floor > ceiling) return { status: 'requires_review' } as const;
	const normal = (assessment?.thresholds ?? [35, 50, 65, 80, 90]).filter(minimum => score >= minimum).length;
	return { status: 'classified', grade: grades[Math.max(floor, Math.min(ceiling, normal))] } as const;
}

/** Apply category limits before clamping the exact signed semester sum. */
export function boundPolicyCategories(subtotals: readonly bigint[], orientation: Orientation, policy?: PolicyInterpretation) {
	const maxima = policy?.config?.categories.map(category => category.cap) ?? categoryCaps;
	let sum = 0n;
	const categories = maxima.map((maximum, index) => {
		const raw = subtotals[index] ?? 0n;
		const overridden = !policy?.config && index === 1 && orientation === 'mandatory_not_completed';
		const cap = maximum === null ? null : BigInt(maximum);
		const effective = cap === null ? raw : overridden || raw < 0n ? 0n : raw > cap ? cap : raw;
		sum += effective;
		return { raw: raw.toString(), maximum, overridden, effective: Number(effective) };
	});
	const minimum = BigInt(policy?.config?.assessment.minimum ?? 0);
	const maximum = BigInt(policy?.config?.assessment.maximum ?? 100);
	const total = sum < minimum ? minimum : sum > maximum ? maximum : sum;
	return { categories, total: Number(total), semesterCapExcess: sum > maximum ? Number(sum - maximum) : 0 };
}

/** An absent or unassessed semester is outside the assessed population. */
export function aggregateAssessedSemesters(scores: readonly (number | null)[], policy: PolicyInterpretation) {
	if (policy.config?.assessment.aggregation !== 'assessed_semester_mean') return null;
	const assessed = scores.filter((score): score is number => score !== null);
	return assessed.length ? assessed.reduce((sum, score) => sum + score, 0) / assessed.length : null;
}

export interface EffectivePolicyInput {
	id: string;
	studentId: string;
	semesterId: string;
	state: 'confirmed' | 'unknown' | 'revoked' | 'pending' | 'unverified';
	entry: PolicyEntry;
	provenance: 'verified' | 'unresolved';
	eligibility: 'verified' | 'ineligible' | 'unknown';
	/** Stable real occurrence across related rules, e.g. a base and its supplement. */
	occurrenceRef?: string;
	/** Canonical entitlement attested by the source adapter, independent of rule and semester. */
	entitlementRef?: string;
	/** Verified effective replacement of an earlier outcome in the same entitlement. */
	replacesId?: string;
	/** Exact historical/effect amount from a verified reader, including any approved adjustment once. */
	effectivePoints?: string;
	requiredSessionsMet?: boolean;
	firstRoundCompleted?: boolean;
}

export interface PolicyEvaluationInput {
	policy?: PolicyInterpretation;
	studentId: string;
	semesterId: string;
	contributions: readonly EffectivePolicyInput[];
	orientation: Orientation;
	classification?: ClassificationContext;
	/** Only owner-confirmed required groups. Optional missing assessments do not imply zero or failure. */
	requiredGroups?: readonly string[];
}

function groupBy<T, Key>(items: readonly T[], keyOf: (item: T) => Key): Map<Key, T[]> {
	const groups = new Map<Key, T[]>();
	for (const item of items) {
		const key = keyOf(item);
		const group = groups.get(key);
		if (group) group.push(item);
		else groups.set(key, [item]);
	}
	return groups;
}

type Effect = { source: EffectivePolicyInput; value: AcceptedEntry; points: bigint | null; entitlement: string };

function fingerprint(source: EffectivePolicyInput): string {
	return JSON.stringify([source.studentId, source.semesterId, source.state, source.provenance, source.eligibility,
		source.occurrenceRef, source.entitlementRef, source.replacesId, source.effectivePoints, source.requiredSessionsMet, source.firstRoundCompleted,
		Object.entries(source.entry).sort(([a], [b]) => a.localeCompare(b))]);
}

export function evaluateTrainingPolicy(input: PolicyEvaluationInput) {
	const issues: { status: 'unavailable' | 'integrity_exception' | 'incomplete'; reason: string; id?: string }[] = [];
	const effects = new Map<string, Effect>();
	const seen = new Map<string, string>();
	const excluded = new Set<string>();
	const contributionEffects = new Map<string, { points: string | null; reason?: string }>();
	const config = input.policy?.config;
	const distinctEntitlements = input.policy?.revision === distinctEntitlementRevision;
	let orientation = input.orientation;
	if (!input.policy) issues.push({ status: 'unavailable', reason: 'historical_policy' });
	for (const source of input.contributions) {
		const problem = (status: typeof issues[number]['status'], reason: string) => issues.push({ status, reason, id: source.id });
		if (source.studentId !== input.studentId || source.semesterId !== input.semesterId) {
			problem('integrity_exception', 'source_scope');
			continue;
		}
		const signature = fingerprint(source);
		if (seen.has(source.id)) {
			if (seen.get(source.id) !== signature) problem('integrity_exception', 'conflicting_source');
			continue;
		}
		seen.set(source.id, signature);
		if (source.state !== 'confirmed' && source.state !== 'unknown') continue;
		if (source.provenance !== 'verified') {
			problem('integrity_exception', 'unresolved_provenance');
			continue;
		}
		if (!input.policy) continue;
		const value = validateTrainingPolicyEntry(input.policy, source.entry);
		if (value.kind !== 'accepted') {
			problem(value.kind === 'unsupported' ? 'unavailable' : 'integrity_exception', value.reason);
			continue;
		}
		const requirement = value.rule?.config?.eligibility === 'first_round' ? source.firstRoundCompleted :
			value.rule?.requiresSessions ? source.requiredSessionsMet : true;
		if (source.eligibility === 'ineligible' || requirement === false) continue;
		if (source.eligibility === 'unknown' || requirement !== true) {
			problem('incomplete', 'eligibility');
			continue;
		}
		if (value.rule?.scope === 'occurrence' && !source.occurrenceRef?.trim()) {
			problem('integrity_exception', 'occurrence_identity');
			continue;
		}
		const entitlement = JSON.stringify([value.group, value.rule?.scope === 'occurrence' ? source.occurrenceRef : null]);
		let points = value.points === null || source.state === 'unknown' ? null : BigInt(value.points);
		if (source.effectivePoints !== undefined) {
			if (points === null || !/^-?[0-9]+$/.test(source.effectivePoints)) {
				problem('integrity_exception', 'historical_amount_requires_review');
				points = null;
			} else {
				points = BigInt(source.effectivePoints);
				if (config && points !== BigInt(value.points!)) {
					problem('integrity_exception', 'effective_amount_requires_review');
					points = null;
				}
			}
		}
		effects.set(source.id, { source, value, points, entitlement });
	}
	for (const { source, entitlement } of effects.values()) {
		if (!source.replacesId) continue;
		const prior = effects.get(source.replacesId);
		if (!prior) continue; // A normalized snapshot can omit prior revisions.
		const replacement = effects.get(source.id)!;
		if (prior.source.id === source.id || prior.entitlement !== entitlement || replacement.points === null ||
			(distinctEntitlements && prior.source.entitlementRef && source.entitlementRef &&
				prior.source.entitlementRef !== source.entitlementRef)) {
			issues.push({ status: 'integrity_exception', reason: 'invalid_replacement', id: source.id });
			excluded.add(source.id);
			continue;
		}
		const visited = new Set([source.id]);
		let cursor: Effect | undefined = prior;
		while (cursor && !visited.has(cursor.source.id)) {
			visited.add(cursor.source.id);
			cursor = cursor.source.replacesId ? effects.get(cursor.source.replacesId) : undefined;
		}
		if (cursor) issues.push({ status: 'integrity_exception', reason: 'cyclic_replacement', id: source.id });
		excluded.add(prior.source.id);
	}
	const byEntitlement = groupBy([...effects.values()].filter(effect => !excluded.has(effect.source.id)),
		effect => effect.entitlement);
	for (const group of byEntitlement.values()) {
		if (group.length <= 1) continue;
		if (group.every(effect => effect.value.rule?.config?.outcome === 'highest' && effect.points !== null)) {
			// One real achievement can have several eligible forms. Tie-break by source identity.
			const ranked = [...group].sort((a, b) => a.points === b.points ? a.source.id.localeCompare(b.source.id)
				: a.points! > b.points! ? -1 : 1);
			ranked.slice(1).forEach(effect => excluded.add(effect.source.id));
			continue;
		}
		issues.push({ status: 'integrity_exception', reason: 'conflicting_entitlement', id: group[0].source.id });
		group.forEach(effect => excluded.add(effect.source.id));
	}

	const candidates = [...effects.values()].filter(effect => !excluded.has(effect.source.id));
	for (const effect of candidates) {
		const exclusion = effect.value.rule?.config?.excludes;
		if (exclusion && candidates.some(other => other.points !== null && other.value.rule &&
			exclusion.sections.includes(other.value.rule.section) &&
			(exclusion.scope === 'semester' || !!effect.source.occurrenceRef && effect.source.occurrenceRef === other.source.occurrenceRef))) {
			excluded.add(effect.source.id);
		}
	}
	const active = candidates.filter(effect => !excluded.has(effect.source.id));
	if (distinctEntitlements) {
		for (const group of groupBy(active.filter(effect => effect.source.entitlementRef), effect => effect.source.entitlementRef!).values()) {
			if (group.length < 2) continue;
			issues.push({ status: 'integrity_exception', reason: 'conflicting_entitlement', id: group[0].source.id });
			group.forEach(effect => excluded.add(effect.source.id));
		}
	}
	const byOccurrence = groupBy(active.filter(effect => !excluded.has(effect.source.id) &&
		effect.value.rule?.scope === 'occurrence' && effect.source.occurrenceRef && effect.points !== null),
		effect => effect.source.occurrenceRef!);
	for (const group of byOccurrence.values()) {
		if (conflictsOnPolicyOccurrence(group.map(effect => ({
			semesterId: effect.source.semesterId, group: effect.value.group, ruleKey: effect.value.rule!.key,
			section: effect.value.rule!.section, entitlementRef: effect.source.entitlementRef,
		})), input.policy)) {
			issues.push({ status: 'integrity_exception', reason: 'occurrence_overlap_requires_review', id: group[0].source.id });
			group.forEach(effect => excluded.add(effect.source.id));
		}
	}

	const eligible = active.filter(effect => !excluded.has(effect.source.id));
	const valid = eligible.filter(effect => {
		const rule = effect.value.rule;
		if (!rule) return true;
		const excludedBy = rule.excludesSection && eligible.some(candidate =>
			candidate.points !== null && candidate.value.rule?.section === rule.excludesSection);
		const conductConflict = !config && rule.key.endsWith('.compliance') && ['1.1', '2.1'].includes(rule.section) &&
			eligible.some(candidate => candidate.value.rule?.section === rule.section && (candidate.points ?? 0n) < 0n);
		if (excludedBy || conductConflict) { excluded.add(effect.source.id); return false; }
		if (rule.requires && !eligible.some(candidate => candidate.points !== null && candidate.value.rule?.key === rule.requires &&
			candidate.source.occurrenceRef === effect.source.occurrenceRef)) {
			issues.push({ status: 'integrity_exception', reason: 'missing_prerequisite', id: effect.source.id });
			excluded.add(effect.source.id);
			return false;
		}
		return true;
	});
	const orientationEffect = valid.find(effect => effect.value.group === 'orientation');
	if (orientationEffect) {
		const derived = orientationEffect.source.state === 'unknown' ? 'unknown' : orientationEffect.value.orientation ?? 'unknown';
		if (orientation !== 'unknown' && orientation !== derived) issues.push({ status: 'integrity_exception', reason: 'orientation_conflict' });
		orientation = derived;
	}
	if (!config && orientation === 'unknown') issues.push({ status: 'incomplete', reason: 'orientation_unknown' });
	if (config && valid.some(effect => effect.points === null)) issues.push({ status: 'incomplete', reason: 'unknown_assessment' });
	for (const group of groupBy(valid.filter(effect => effect.value.rule?.config?.reviewGroup && effect.points !== null),
		effect => effect.value.rule!.config!.reviewGroup!).values()) {
		if (group.length > 1) issues.push({ status: 'incomplete', reason: 'multiple_outcomes_require_review' });
	}
	for (const group of input.requiredGroups ?? []) {
		if (!valid.some(effect => effect.value.group === group && effect.points !== null)) {
			issues.push({ status: 'incomplete', reason: 'missing_assessment:' + group });
		}
	}

	const breakdown = new Map<string, { raw: string; effective: string | null }>();
	const subtotals = (config?.categories ?? categoryCaps).map(() => 0n);
	for (const [key, group] of groupBy(valid.filter(effect => effect.value.rule && effect.points !== null),
		effect => effect.value.rule!.key)) {
		const rule = group[0].value.rule!;
		const raw = group.reduce((sum, effect) => sum + effect.points!, 0n);
		let effective: bigint | null = raw;
		if (rule.maxOccurrences !== undefined && group.length > rule.maxOccurrences) {
			if (group.some(effect => effect.points !== group[0].points)) {
				issues.push({ status: 'integrity_exception', reason: 'unequal_occurrence_limit', id: group[0].source.id });
				effective = null;
			} else effective = group[0].points! * BigInt(rule.maxOccurrences);
		}
		if (effective !== null) {
			if (rule.maxPoints !== undefined && effective > BigInt(rule.maxPoints)) effective = BigInt(rule.maxPoints);
			subtotals[rule.category - 1] += effective;
		}
		for (const effect of group) {
			const override = !config && rule.category === 2 && orientation === 'mandatory_not_completed';
			const limited = effective !== raw;
			contributionEffects.set(effect.source.id, {
				points: override ? '0' : limited && group.length > 1 || effective === null ? null
					: limited ? effective.toString() : effect.points!.toString(),
				...(override ? { reason: 'orientation_override' } :
					limited ? { reason: effective === null ? 'unequal_occurrence_limit' : 'rule_limit' } : {}),
			});
		}
		breakdown.set(key, { raw: raw.toString(), effective: effective?.toString() ?? null });
	}
	const bounded = boundPolicyCategories(subtotals, orientation, input.policy);
	const assessment = config?.assessment;
	const context = input.classification;
	const special = assessment ? context?.handbookStatus : undefined;
	const fixed = special === 'temporary_leave' || special === 'within_training_period_no_registered_courses';
	const notAssessed = context?.suspended || context?.expelled || special === 'completed_program_awaiting_graduation_eligibility';
	const requiresReview = special === 'requires_review' ||
		fixed && (notAssessed || context?.discipline !== 'none' || valid.some(effect => effect.value.rule?.config?.reviewGroup));
	if (requiresReview) issues.push({ status: 'incomplete', reason: 'assessment_exception_requires_review' });
	const status = issues.some(issue => issue.status === 'integrity_exception') ? 'integrity_exception'
		: issues.some(issue => issue.status === 'unavailable') ? 'unavailable'
			: assessment && notAssessed && !requiresReview ? 'not_assessed' : issues.length ? 'incomplete'
			: notAssessed ? 'not_assessed'
				: fixed || valid.some(effect => effect.points !== null) ? 'available' : valid.length ? 'incomplete' : 'no_records';
	const total = status === 'available' ? fixed ? assessment!.fixedSemesterPoints : bounded.total : null;
	const verifiedSubtotal = status === 'incomplete' && valid.some(effect => effect.points !== null) &&
		issues.every(issue => issue.reason === 'unknown_assessment' || issue.reason.startsWith('missing_assessment:'))
		? bounded.total : null;
	return { status, total, verifiedSubtotal, categories: bounded.categories, semesterCapExcess: total === null ? null : bounded.semesterCapExcess,
		classification: requiresReview ? { status: 'requires_review' as const }
			: classifyTrainingPolicyScore(total, context, assessment), orientation, issues, breakdown,
		assessmentStates: new Map(valid.filter(effect => !effect.value.rule || effect.value.rule.scope === 'semester')
			.map(effect => [effect.value.group, effect.source.state === 'unknown' || effect.points === null && !effect.value.orientation
				? 'unknown' : 'confirmed'] as const)),
		contributionEffects, excludedIds: [...excluded].sort(), contributions: input.contributions };
}
