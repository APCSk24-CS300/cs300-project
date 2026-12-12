import { categoryCaps, distinctEntitlementRevision, type PolicyInterpretation, type Rule } from './TrainingPolicyInterpretation.ts';
import { conflictsOnPolicyOccurrence } from './TrainingPolicyOccurrence.ts';

export type PolicyEntry =
	| { kind: 'rule'; ruleKey: string; points?: number }
	| { kind: 'points'; group: string; points: number }
	| { kind: 'measurement'; group: string; measurement: number }
	| { kind: 'unknown'; group: string }
	| { kind: 'orientation'; status: 'completed' | 'mandatory_not_completed' | 'unknown' };

type AcceptedEntry = { kind: 'accepted'; group: string; rule?: Rule; points: number | null;
	orientation?: 'completed' | 'mandatory_not_completed' | 'unknown' };
type EntryResult = AcceptedEntry | { kind: 'invalid' | 'unsupported'; reason: string };

export function validateTrainingPolicyEntry(policy: PolicyInterpretation, entry: PolicyEntry): EntryResult {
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
		const minimum = entry.group === 'gpa-improvement' ? -10 : 0;
		if (!rules.length || !Number.isFinite(measurement) || measurement < minimum || measurement > 10) {
			return { kind: 'invalid', reason: 'measurement_outside_rule' };
		}
		const matches = rules.filter(({ measurement: band }) => band && measurement < band.maximumExclusive &&
			(band.strictMinimum ? measurement > band.minimum : measurement >= band.minimum));
		if (matches.length === 1) return validateTrainingPolicyEntry(policy, { kind: 'rule', ruleKey: matches[0].key });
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
	if (rule.override) return { kind: 'invalid', reason: 'select_orientation_status' };
	const points = entry.points ?? rule.points;
	if (points === null || !Number.isSafeInteger(points)) return { kind: 'invalid', reason: 'integer_required' };
	if (rule.points !== null ? points !== rule.points : points < 0 || rule.maxPoints === undefined || points > rule.maxPoints) {
		return { kind: 'invalid', reason: 'points_outside_rule' };
	}
	return { kind: 'accepted', group: rule.group, rule, points };
}

export type Orientation = 'not_applicable' | 'completed' | 'mandatory_not_completed' | 'unknown';
export interface ClassificationContext {
	discipline: 'none' | 'reprimand' | 'warning';
	disability: boolean;
	suspended: boolean;
	expelled: boolean;
}

const grades = ['poor', 'weak', 'average', 'fairly_good', 'good', 'excellent'] as const;
export function classifyTrainingPolicyScore(score: number | null, context?: ClassificationContext) {
	if (context?.suspended || context?.expelled) return { status: 'not_assessed' } as const;
	if (score === null || !context) return { status: 'incomplete' } as const;
	if (!Number.isInteger(score) || score < 0 || score > 100) return { status: 'requires_review' } as const;
	const ceiling = context.discipline === 'warning' ? 2 : context.discipline === 'reprimand' ? 3 : 5;
	const floor = context.disability ? 3 : 0;
	if (floor > ceiling) return { status: 'requires_review' } as const;
	const normal = [35, 50, 65, 80, 90].filter(minimum => score >= minimum).length;
	return { status: 'classified', grade: grades[Math.max(floor, Math.min(ceiling, normal))] } as const;
}

/** Points are exact integers. Category values are bounded before conversion to numbers. */
export function boundPolicyCategories(subtotals: readonly bigint[], orientation: Orientation) {
	const categories = categoryCaps.map((maximum, index) => {
		const raw = subtotals[index] ?? 0n;
		const overridden = index === 1 && orientation === 'mandatory_not_completed';
		return { raw: raw.toString(), maximum, overridden,
			effective: overridden || raw < 0n ? 0 : raw > BigInt(maximum) ? maximum : Number(raw) };
	});
	const sum = categories.reduce((total, category) => total + category.effective, 0);
	return { categories, total: Math.min(100, sum), semesterCapExcess: Math.max(0, sum - 100) };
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
		source.occurrenceRef, source.entitlementRef, source.replacesId, source.effectivePoints, source.requiredSessionsMet,
		Object.entries(source.entry).sort(([a], [b]) => a.localeCompare(b))]);
}

export function evaluateTrainingPolicy(input: PolicyEvaluationInput) {
	const issues: { status: 'unavailable' | 'integrity_exception' | 'incomplete'; reason: string; id?: string }[] = [];
	const effects = new Map<string, Effect>();
	const seen = new Map<string, string>();
	const excluded = new Set<string>();
	const contributionEffects = new Map<string, { points: string | null; reason?: string }>();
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
		if (source.eligibility === 'ineligible' || (value.rule?.requiresSessions && source.requiredSessionsMet === false)) continue;
		if (source.eligibility === 'unknown' || (value.rule?.requiresSessions && source.requiredSessionsMet !== true)) {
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
		issues.push({ status: 'integrity_exception', reason: 'conflicting_entitlement', id: group[0].source.id });
		group.forEach(effect => excluded.add(effect.source.id));
	}

	const active = [...effects.values()].filter(effect => !excluded.has(effect.source.id));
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
		})), input.policy?.revision)) {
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
		const conductConflict = rule.key.endsWith('.compliance') && ['1.1', '2.1'].includes(rule.section) &&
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
	if (orientation === 'unknown') issues.push({ status: 'incomplete', reason: 'orientation_unknown' });
	for (const group of input.requiredGroups ?? []) {
		if (!valid.some(effect => effect.value.group === group && effect.points !== null)) {
			issues.push({ status: 'incomplete', reason: 'missing_assessment:' + group });
		}
	}

	const breakdown = new Map<string, { raw: string; effective: string | null }>();
	const subtotals = categoryCaps.map(() => 0n);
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
			const override = rule.category === 2 && orientation === 'mandatory_not_completed';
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
	const bounded = boundPolicyCategories(subtotals, orientation);
	const status = issues.some(issue => issue.status === 'integrity_exception') ? 'integrity_exception'
		: issues.some(issue => issue.status === 'unavailable') ? 'unavailable' : issues.length ? 'incomplete'
			: input.classification?.suspended || input.classification?.expelled ? 'not_assessed'
				: valid.some(effect => effect.points !== null) ? 'available' : valid.length ? 'incomplete' : 'no_records';
	const total = status === 'available' ? bounded.total : null;
	return { status, total, categories: bounded.categories, semesterCapExcess: total === null ? null : bounded.semesterCapExcess,
		classification: classifyTrainingPolicyScore(total, input.classification), orientation, issues, breakdown,
		assessmentStates: new Map(valid.filter(effect => !effect.value.rule || effect.value.rule.scope === 'semester')
			.map(effect => [effect.value.group, effect.source.state === 'unknown' || effect.points === null && !effect.value.orientation
				? 'unknown' : 'confirmed'] as const)),
		contributionEffects, excludedIds: [...excluded].sort(), contributions: input.contributions };
}
