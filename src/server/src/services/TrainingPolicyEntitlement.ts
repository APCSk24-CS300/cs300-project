import { validateDeclarativePolicyEntry, type DeclarativeCandidateContext } from './TrainingPolicyDeclarativeEvaluation.ts';
import { canonicalPolicyJson, comparePolicyText } from './TrainingPolicyJson.ts';
import type { DeclarativePolicyInterpretation, PolicyRelationship } from './TrainingPolicyDeclarativeModel.ts';

/** Only verified source projections enter the resolver. A source ref identifies the effect, not the attachment. */
export interface PolicyEntitlementCandidate {
	id: string;
	sourceRef: string;
	sourceRevision: string;
	ruleKey: string;
	context: DeclarativeCandidateContext;
	activityId: string | null;
	achievementRef?: string;
}

export type HistoricalEntitlementClaim = {
	value: PolicyEntitlementCandidate;
	policy: DeclarativePolicyInterpretation;
};

type State = 'effective' | 'held' | 'suppressed' | 'ineligible' | 'not_applicable' | 'duplicate';
type Resolution = { id: string; state: State; points: number | null; reason?: string; sharedPointLimit?: true };
type Candidate = { value: PolicyEntitlementCandidate; group: string; category: number; points: number; resolution: Resolution };

/** Revision changes are applied only after the caller locks and authorizes the exact current record. */
export type VerifiedEntitlementTransition = {
	currentId: string;
	expectedRevision: string;
	replacement?: PolicyEntitlementCandidate;
};

const byAmount = (a: Candidate, b: Candidate) => b.points - a.points || comparePolicyText(
	canonicalPolicyJson([a.value.context.unit,a.value.activityId,a.value.achievementRef ?? null,a.value.sourceRef]),
	canonicalPolicyJson([b.value.context.unit,b.value.activityId,b.value.achievementRef ?? null,b.value.sourceRef]));
const effective = (candidate: Candidate) => candidate.resolution.state === 'effective';

function set(candidate: Candidate, state: State, reason: string) {
	candidate.resolution.state = state;
	candidate.resolution.points = null;
	candidate.resolution.reason = reason;
}

function occurrence(value: PolicyEntitlementCandidate) {
	const unit = value.context.unit;
	return unit.kind === 'occurrence' ? canonicalPolicyJson([unit.occurrenceKind,unit.occurrenceRef]) : null;
}

function compareIdentity(a: string | null | undefined, b: string | null | undefined) {
	return a && b ? (a === b ? 'same' : 'different') : 'unknown';
}

function overlap(a: PolicyEntitlementCandidate, b: PolicyEntitlementCandidate) {
	const unit = compareIdentity(occurrence(a), occurrence(b));
	const achievement = compareIdentity(a.achievementRef, b.achievementRef);
	if (unit === 'same' || achievement === 'same') return 'same';
	if (achievement === 'different') return 'different';
	if (a.context.unit.kind === 'semester' || b.context.unit.kind === 'semester') return 'different';
	if (unit === 'different' && a.context.unit.occurrenceKind === b.context.unit.occurrenceKind) return 'different';
	if (compareIdentity(a.activityId, b.activityId) === 'different') return 'different';
	return 'unknown';
}

function matches(scope: PolicyRelationship['scope'], a: PolicyEntitlementCandidate, b: PolicyEntitlementCandidate) {
	if (scope === 'same_semester') return a.context.semesterId === b.context.semesterId ? 'same' : 'different';
	if (scope === 'same_activity') return compareIdentity(a.activityId, b.activityId);
	if (scope === 'same_achievement') return compareIdentity(a.achievementRef, b.achievementRef);
	return compareIdentity(occurrence(a), occurrence(b));
}

function groupBy<K>(items: readonly Candidate[], key: (value: Candidate) => K) {
	const grouped = new Map<K, Candidate[]>();
	for (const item of items) {
		const id = key(item);
		const group = grouped.get(id) ?? [];
		group.push(item);
		grouped.set(id, group);
	}
	return grouped;
}

export function resolveTrainingPolicyEntitlements(policy: DeclarativePolicyInterpretation, subject: {
	studentId: string; semesterId: string; inventoryComplete: boolean;
}, inventory: readonly PolicyEntitlementCandidate[], transition?: VerifiedEntitlementTransition,
	history: readonly HistoricalEntitlementClaim[] = []) {
	let values = inventory.filter(row => row.context.subjectRef === subject.studentId && row.context.semesterId === subject.semesterId);
	const outcomes: Resolution[] = [];
	const subtotals = new Map<number, bigint>();
	const removed = transition && values.find(row => row.id === transition.currentId && row.sourceRevision === transition.expectedRevision);
	if (transition && (!removed || transition.replacement &&
		(transition.replacement.context.subjectRef !== subject.studentId ||
			transition.replacement.context.semesterId !== subject.semesterId))) {
		return { kind: 'conflict' as const, outcomes, subtotals };
	}
	if (removed) values = values.filter(row => row !== removed).concat(transition?.replacement ? [transition.replacement] : []);
	if (!subject.inventoryComplete) return { kind: 'unavailable' as const, outcomes, subtotals };
	values.sort((a,b) => comparePolicyText(a.id,b.id));
	const candidates: Candidate[] = [];
	for (const value of values) {
		const result = validateDeclarativePolicyEntry(policy, { kind: 'rule', ruleKey: value.ruleKey }, value.context);
		const resolved = result.status === 'eligible' || result.status === 'confirmed_zero';
		const resolution: Resolution = {
			id: value.id, points: resolved ? result.points : null,
			state: resolved ? 'effective' : result.status === 'not_applicable' || result.status === 'ineligible' ? result.status : 'held',
			...('code' in result && { reason: result.code }),
		};
		outcomes.push(resolution);
		const group = result.group;
		if (!group || resolution.state === 'not_applicable' || resolution.state === 'ineligible') continue;
		candidates.push({ value, group, category: resolved ? result.category : 0,
			points: resolved ? result.points : policy.rules[value.ruleKey]?.rule.metadata.points ?? 0, resolution });
	}

	for (const aliases of groupBy(candidates, row => row.value.sourceRef).values()) {
		if (aliases.length === 1) continue;
		const key = ({ value: { id, ...identity } }: Candidate) => canonicalPolicyJson(identity);
		if (new Set(aliases.map(key)).size !== 1) {
			for (const row of aliases) set(row, 'held', 'SOURCE_REVISION_CONFLICT');
		} else {
			for (const row of aliases.slice(1)) set(row, 'duplicate', 'SOURCE_ALIAS');
		}
	}
	const contenders = candidates.filter(row => row.resolution.state !== 'duplicate');
	const claims = history.flatMap(({ value, policy: source }) => {
		if (value.context.subjectRef !== subject.studentId || value.context.semesterId === subject.semesterId) return [];
		const result = validateDeclarativePolicyEntry(source, { kind:'rule', ruleKey:value.ruleKey }, value.context);
		return result.status === 'not_applicable' || result.status === 'ineligible' ? [] : [{ value, source, group:result.group }];
	});
	for (const a of contenders) {
		const edges = policy.compatibility.byGroup[a.group] ?? [];
		for (const { value, source, group } of claims) {
			const sameActivity = compareIdentity(a.value.activityId,value.activityId) === 'same';
			const native = a.value.context.lane === 'base_activity' && value.context.lane === 'base_activity' && sameActivity;
			const linked = edges.some(edge => edge.sourceGroup === group || edge.targetGroup === group);
			const samePolicy = source.packageDigest === policy.packageDigest && source.policyKey === policy.policyKey;
			const aUnit = a.value.context.unit;
			const bUnit = value.context.unit;
			const canonicalOverlap = aUnit.kind === 'occurrence' && bUnit.kind === 'occurrence' &&
				(aUnit.occurrenceRef === bUnit.occurrenceRef || aUnit.occurrenceRef === value.achievementRef ||
					bUnit.occurrenceRef === a.value.achievementRef);
			if (native || a.value.sourceRef === value.sourceRef ||
				overlap(a.value,value) === 'same' && samePolicy && (a.group === group || linked)) {
				set(a, 'held', 'CROSS_TERM_DUPLICATE');
				break;
			}
			if (!samePolicy && (overlap(a.value,value) === 'same' || canonicalOverlap ||
				sameActivity && aUnit.kind === 'occurrence' && bUnit.kind === 'occurrence')) {
				set(a, 'held', 'CROSS_TERM_POLICY_REVIEW');
				break;
			}
			// For a cross-term directed dependency to decide eligibility, its source
			// must be effective in its own term. A projected proof alone cannot establish that.
			if (samePolicy && edges.some(edge => (edge.op === 'requires' && edge.sourceGroup === a.group && edge.targetGroup === group ||
				edge.op === 'priority' && edge.targetGroup === a.group && edge.sourceGroup === group) &&
				matches(edge.scope,a.value,value) === 'same')) {
				set(a, 'held', 'RELATION_IDENTITY_OR_PROOF_REQUIRED');
				break;
			}
		}
	}
	for (const variants of groupBy(contenders, row => canonicalPolicyJson([
		row.value.context.semesterId,row.group,row.group === '5.2' && row.value.achievementRef ? row.value.achievementRef : occurrence(row.value),
	])).values()) {
		const eligible = variants.filter(effective).sort(byAmount);
		// B1 feedback is one positive semester entitlement, with no measured zero band.
		if (eligible.length > 1 && eligible.every(row => row.group === '2.2' && row.value.context.officialBase)) {
			const existing = eligible.find(row => row.value.id.startsWith('native:')) ?? eligible[0];
			for (const row of eligible) if (row !== existing) set(row,'duplicate','SEMESTER_ALREADY_CONFIRMED');
			continue;
		}
		const winner = eligible[0];
		if (!winner) continue;
		const single = policy.groups[winner.group]?.outcome === 'single';
		const uncertain = variants.some(row => row.resolution.state === 'held' && (single || row.points >= winner.points));
		// Distinct evidence with equal amounts is an unresolved tie. Aliases already coalesced.
		if (uncertain || eligible.length > 1 && (single || eligible[1].points === winner.points)) {
			for (const row of eligible) set(row, 'held', single ? 'SINGLE_VARIANT_CONFLICT' : 'HIGHEST_TIE_REVIEW');
		} else {
			for (const row of eligible.slice(1)) set(row, 'suppressed', 'LOWER_VARIANT');
		}
	}

	const decisions = new Map<Candidate, Candidate[]>();
	const byGroup = groupBy(contenders, row => row.group);
	for (const group of policy.compatibility.directedOrder) {
		for (const row of (byGroup.get(group) ?? []).filter(effective)) {
			const dependencies: Candidate[] = [];
			for (const edge of policy.compatibility.byGroup[group] ?? []) {
				const priority = edge.op === 'priority' && edge.targetGroup === group;
				const requires = edge.op === 'requires' && edge.sourceGroup === group;
				if (!priority && !requires) continue;
				const comparisons = (byGroup.get(priority ? edge.sourceGroup : edge.targetGroup) ?? [])
					.filter(other => effective(other) || other.resolution.state === 'held')
					.map(other => ({ other, scope: matches(edge.scope,row.value,other.value) }));
				const active = comparisons.filter(({ other, scope }) => scope === 'same' && effective(other)).map(({ other }) => other);
				const unknown = comparisons.some(({ other, scope }) => scope === 'same' && other.resolution.state === 'held' ||
					scope === 'unknown' && row.value.context.semesterId === other.value.context.semesterId &&
					(edge.scope === 'same_achievement' || overlap(row.value,other.value) !== 'different'));
				if (requires && active.length) dependencies.push(...active);
				else if (priority && active.length) {
					set(row, 'suppressed', 'PRIORITY_SUPPRESSED');
					dependencies.push(...active);
				} else if (unknown) set(row, 'held', 'RELATION_IDENTITY_OR_PROOF_REQUIRED');
				else if (requires) set(row, 'suppressed', 'PREREQUISITE_NOT_EFFECTIVE');
				if (!effective(row)) break;
			}
			decisions.set(row, dependencies);
		}
	}
	const survivors = contenders.filter(effective);
	for (const [index,a] of survivors.entries()) {
		for (const b of survivors.slice(index + 1)) {
			if (a.value.context.semesterId !== b.value.context.semesterId) continue;
			const bothNative = a.value.context.lane === 'base_activity' && b.value.context.lane === 'base_activity' &&
				compareIdentity(a.value.activityId,b.value.activityId) === 'same';
			const repeatDiscipline = a.group === b.group && a.value.context.unit.kind === 'occurrence' &&
				a.value.context.unit.occurrenceKind === 'disciplinary_decision';
			const edges = (policy.compatibility.byGroup[a.group] ?? []).filter(edge =>
				(edge.sourceGroup === b.group || edge.targetGroup === b.group));
			const applicable = edges.filter(edge => matches(edge.scope,a.value,b.value) === 'same');
			const independent = overlap(a.value,b.value) === 'different';
			if (bothNative || repeatDiscipline || applicable.some(edge => edge.op === 'exclusive' || edge.op === 'review') ||
				!applicable.some(edge => edge.op === 'allow') && !independent) {
				set(a, 'held', bothNative ? 'NATIVE_ACTIVITY_DUPLICATE' : 'OVERLAP_REVIEW');
				set(b, 'held', bothNative ? 'NATIVE_ACTIVITY_DUPLICATE' : 'OVERLAP_REVIEW');
			}
		}
	}
	// Later pairwise holds cannot leave a dependency enabled or silently promote an alternate.
	for (const group of policy.compatibility.directedOrder) {
		for (const row of byGroup.get(group) ?? []) {
			if (decisions.get(row)?.some(other => other.resolution.state === 'held')) set(row, 'held', 'DEPENDENCY_HELD');
		}
	}

	function limit(rows: Candidate[], max: number | undefined) {
		if (max === undefined) return;
		for (const row of rows.filter(effective).sort(byAmount).slice(max)) set(row, 'suppressed', 'OCCURRENCE_LIMIT');
	}
	const term = contenders.filter(row => row.value.context.semesterId === subject.semesterId);
	const ruleLimit = (key: string) => policy.rules[key]?.rule.metadata.scoring.limits;
	for (const [key, rows] of groupBy(term, row => row.value.ruleKey)) limit(rows, ruleLimit(key)?.maxOccurrences);
	for (const [key, rows] of groupBy(term, row => row.group)) limit(rows, policy.groups[key]?.limits?.maxOccurrences);
	let capExcess = 0n;
	const ruleTotals = new Map<string, { raw: bigint; effective: bigint | null }>();
	const groupTotals = new Map<string, { raw: bigint; effective: bigint }>();
	for (const [key, rows] of groupBy(term.filter(effective), row => row.group)) {
		let subtotal = 0n;
		let raw = 0n;
		for (const [rule, variants] of groupBy(rows, row => row.value.ruleKey)) {
			const amount = variants.reduce((sum,row) => sum + BigInt(row.points),0n);
			const cap = ruleLimit(rule)?.maxPoints;
			const limited = cap !== undefined && amount > BigInt(cap) ? BigInt(cap) : amount;
			if (limited !== amount) for (const row of variants) row.resolution.sharedPointLimit = true;
			ruleTotals.set(rule, { raw:amount,effective:limited });
			capExcess += amount - limited;
			raw += amount;
			subtotal += limited;
		}
		const cap = policy.groups[key]?.limits?.maxPoints;
		const limited = cap !== undefined && subtotal > BigInt(cap) ? BigInt(cap) : subtotal;
		if (limited !== subtotal) {
			const rules = new Set(rows.map(row => row.value.ruleKey));
			for (const rule of rules) ruleTotals.get(rule)!.effective = rules.size === 1 ? limited : null;
			for (const row of rows) row.resolution.sharedPointLimit = true;
		}
		groupTotals.set(key, { raw, effective:limited });
		capExcess += subtotal - limited;
		const category = rows[0].category;
		subtotals.set(category, (subtotals.get(category) ?? 0n) + limited);
	}
	return { kind: 'resolved' as const, outcomes, subtotals, capExcess, ruleTotals, groupTotals };
}
