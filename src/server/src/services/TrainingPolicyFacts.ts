import type { Immutable, OccurrenceKind, PolicyPredicate, PolicyScope, ReportPolicyIssue } from './TrainingPolicyDeclarativeModel.ts';
import { canonicalPolicyJson } from './TrainingPolicyJson.ts';

type FactDefinition = { scope: PolicyScope; occurrenceKinds?: readonly OccurrenceKind[] } & (
	| { type: 'boolean' }
	| { type: 'enum'; values: readonly string[] }
	| { type: 'integer'; minimum: number; maximum: number }
	| { type: 'decimal'; minimum: number; maximum: number; unit: string }
);

const levels = ['class', 'faculty', 'university', 'vnu', 'provincial', 'national', 'international'] as const;
const activityFact = { scope: 'occurrence', type: 'boolean' } as const;
const termFact = { scope: 'semester', type: 'boolean' } as const;
const competitionKinds = ['competition', 'program'] as const;
const competitionFact = { ...activityFact, occurrenceKinds: competitionKinds } as const;
const donationFact = { ...activityFact, occurrenceKinds: ['donation'] } as const;

const registry = {
	'academic.gpa': { scope: 'semester', type: 'decimal', unit: 'grade_0_10', minimum: 0, maximum: 10 },
	'academic.gpaImprovement': { scope: 'semester', type: 'decimal', unit: 'grade_delta', minimum: -10, maximum: 10 },
	'academic.courseFeedbackRatio': { scope: 'semester', type: 'decimal', unit: 'ratio', minimum: 0, maximum: 1 },
	'academic.registeredCourses': { scope: 'semester', type: 'integer', minimum: 0, maximum: 10000000 },
	'academic.completedCourseFeedback': { scope: 'semester', type: 'integer', minimum: 0, maximum: 10000000 },
	'academic.finalYear': termFact,
	'academic.programFeedbackCompleted': termFact,
	'academic.currentExcellent': termFact,
	'academic.precedingExcellent': termFact,
	'participation.officialEligible': activityFact,
	'participation.requiredSessionsMet': activityFact,
	'competition.firstRoundCompleted': competitionFact,
	'competition.qualifyingType': competitionFact,
	'survey.qualifyingType': { scope: 'occurrence', occurrenceKinds: ['survey'], type: 'enum', values: ['social', 'course_feedback', 'program_feedback'] },
	'survey.completed': activityFact,
	'consultation.qualifyingContribution': activityFact,
	'media.authorOrCoauthor': activityFact,
	'media.officialPublication': activityFact,
	'service.durationBand': { scope: 'occurrence', type: 'enum', values: ['short','medium','long'] },
	'service.qualifyingService': activityFact,
	'donation.successful': donationFact,
	'donation.certificateVerified': donationFact,
	'health.titleVerified': { ...activityFact, occurrenceKinds: ['health_title'] },
	'team.representativeMember': competitionFact,
	'team.representativeLevel': { scope: 'occurrence', occurrenceKinds: competitionKinds, type: 'enum', values: levels },
	'event.organizingLevel': { scope: 'occurrence', type: 'enum', values: levels },
	'competition.teamCount': { scope: 'occurrence', occurrenceKinds: competitionKinds, type: 'integer', minimum: 0, maximum: 10000000 },
	'competition.prizeLevel': { scope: 'occurrence', occurrenceKinds: [...competitionKinds, 'prize'], type: 'enum', values: [
		'championship', 'special', 'first', 'second', 'third', 'consolation', 'supplementary', 'gold', 'silver',
		'bronze', 'approved_other',
	] },
	'participation.activityRole': { scope: 'occurrence', type: 'enum',
		values: ['participant', 'organizer', 'collaborator', 'representative_member'] },
	'compliance.academicSatisfied': termFact,
	'compliance.universitySatisfied': termFact,
	'compliance.residenceConfirmed': termFact,
	'discipline.decisionLevel': { scope: 'occurrence', occurrenceKinds: ['disciplinary_decision'], type: 'enum', values: ['reprimand', 'warning'] },
	'assessment.discipline': { scope: 'semester', type: 'enum', values: ['none', 'reprimand', 'warning'] },
	'assessment.suspended': termFact,
	'assessment.expelled': termFact,
	'assessment.specialStatus': { scope: 'semester', type: 'enum', values: [
		'ordinary', 'temporary_leave', 'within_training_period_no_registered_courses',
		'completed_program_awaiting_graduation_eligibility', 'requires_review',
	] },
	'assessment.obligationApplies': termFact,
	'assessment.zeroVerified': termFact,
} as const satisfies Record<string, FactDefinition>;

export type PolicyFactId = keyof typeof registry;
type FactValue<T> = T extends { type: 'decimal' } ? string : T extends { type: 'integer' } ? number :
	T extends { type: 'boolean' } ? boolean : T extends { values: readonly (infer E)[] } ? E : never;

/**
 * B1/B2 provide this projection after independent authority, subject, identity
 * and revision checks. These data types do not establish proof verification.
 */
export type ScopedPolicyFacts = {
	readonly [K in PolicyFactId]?:
		| { readonly status: 'verified'; readonly value: FactValue<typeof registry[K]> }
		| { readonly status: 'unknown' | 'non_applicable' | 'conflict' };
};

export function policyFactDefinition(id: string): FactDefinition | undefined {
	return Object.hasOwn(registry, id) ? registry[id as PolicyFactId] : undefined;
}

/** Base assessment uses the reviewed counts. Preserve which side of 50% a finite decimal represents. */
export function courseFeedbackFacts(facts: ScopedPolicyFacts): ScopedPolicyFacts {
	const registered = scopedFactValue(facts, 'academic.registeredCourses');
	const completed = scopedFactValue(facts, 'academic.completedCourseFeedback');
	const finalYear = scopedFactValue(facts, 'academic.finalYear');
	const program = scopedFactValue(facts, 'academic.programFeedbackCompleted');
	const result = { ...facts };
	if (registered === 0 || facts['academic.registeredCourses']?.status === 'non_applicable') {
		return { ...result, 'academic.courseFeedbackRatio': { status:'non_applicable' } };
	}
	if (typeof registered !== 'number' || typeof completed !== 'number' || completed > registered ||
		(completed * 2 > registered && (typeof finalYear !== 'boolean' || finalYear && typeof program !== 'boolean'))) {
		return { ...result, 'academic.courseFeedbackRatio': { status:'unknown' } };
	}
	const ratio = Math.floor(completed * decimalScale / registered);
	const scaled = ratio === decimalScale / 2 && completed * 2 > registered ? ratio + 1 : ratio;
	return { ...result, 'academic.courseFeedbackRatio': { status:'verified', value:String(scaled / decimalScale) } };
}

const decimalPattern = /^(?:0|-?(?:[1-9][0-9]{0,8}(?:\.[0-9]{0,5}[1-9])?|0\.[0-9]{0,5}[1-9]))$/;
const decimalScale = 1_000_000;

/** A canonical decimal fits exactly as a safe integer in millionths. */
export function parsePolicyDecimal(value: unknown): number | undefined {
	if (typeof value !== 'string' || !decimalPattern.test(value)) return;
	const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
	const scaled = Number(whole) * decimalScale + Number(fraction.padEnd(6, '0'));
	return value.startsWith('-') ? -scaled : scaled;
}

function numericValue(type: 'decimal' | 'integer', value: unknown): number | undefined {
	return type === 'decimal' ? parsePolicyDecimal(value) :
		typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

function numericRange(fact: Extract<FactDefinition, { type: 'integer' | 'decimal' }>): [number, number] {
	const scale = fact.type === 'decimal' ? decimalScale : 1;
	return [fact.minimum * scale, fact.maximum * scale];
}

function validValue(fact: FactDefinition, value: unknown): boolean {
	if (fact.type === 'boolean') return typeof value === 'boolean';
	if (fact.type === 'enum') return typeof value === 'string' && fact.values.includes(value);
	const numeric = numericValue(fact.type, value);
	const [minimum, maximum] = numericRange(fact);
	return numeric !== undefined && numeric >= minimum && numeric <= maximum;
}

export function isPolicyFactValue(id: string, value: unknown): boolean {
	const fact = policyFactDefinition(id);
	return fact !== undefined && validValue(fact, value);
}

function validOperand(fact: FactDefinition, predicate: Immutable<PolicyPredicate>): boolean {
	if (predicate.op === 'in') {
		return fact.type === 'enum' && Array.isArray(predicate.value) && predicate.value.length > 0 &&
			predicate.value.every(value => validValue(fact, value));
	}
	return (predicate.op === 'eq' || fact.type === 'integer' || fact.type === 'decimal') &&
		validValue(fact, predicate.value);
}

export function validatePolicyPredicates(predicates: readonly Immutable<PolicyPredicate>[] | undefined,
	scope: PolicyScope, path: string, report: ReportPolicyIssue, occurrenceKind?: OccurrenceKind): boolean {
	const seen = new Set<string>();
	const byFact = new Map<string, Immutable<PolicyPredicate>[]>();
	let valid = true;
	for (const [index, predicate] of (predicates ?? []).entries()) {
		const property = path + '/' + index;
		const fact = policyFactDefinition(predicate.fact);
		const signature = canonicalPolicyJson(predicate);
		if (!fact || fact.scope !== scope ||
			fact.occurrenceKinds && (!occurrenceKind || !fact.occurrenceKinds.includes(occurrenceKind))) {
			report('INVALID_PREDICATE', property + '/fact', 'Use a registered fact with the applicable subject scope.');
			valid = false;
		} else if (!validOperand(fact, predicate)) {
			report('INVALID_PREDICATE', property, 'Use an operation and value allowed by the fact type and domain.');
			valid = false;
		} else if (seen.has(signature)) {
			report('INVALID_PREDICATE', property, 'Duplicate predicate.');
			valid = false;
		} else {
			const conditions = byFact.get(predicate.fact) ?? [];
			conditions.push(predicate);
			byFact.set(predicate.fact, conditions);
		}
		seen.add(signature);
	}
	for (const [id, conditions] of byFact) {
		const fact = policyFactDefinition(id)!;
		const possible = possibleValues(fact, conditions);
		if (!possible) {
			report('CONTRADICTORY_OUTCOMES', path, 'Conditions have no possible value for ' + id + '.');
			valid = false;
		}
	}
	return valid;
}

function possibleValues(fact: FactDefinition, predicates: readonly Immutable<PolicyPredicate>[]): boolean {
	if (fact.type === 'boolean' || fact.type === 'enum') {
		const values = fact.type === 'boolean' ? [true, false] : fact.values;
		return values.some(value => predicates.every(predicate => matches(fact, predicate, value)));
	}
	let [minimum, maximum] = numericRange(fact);
	for (const { op, value } of predicates) {
		const edge = numericValue(fact.type, value)!;
		if (op === 'eq' || op === 'gte' || op === 'gt') minimum = Math.max(minimum, edge + Number(op === 'gt'));
		if (op === 'eq' || op === 'lte' || op === 'lt') maximum = Math.min(maximum, edge - Number(op === 'lt'));
	}
	return minimum <= maximum;
}

function matches(fact: FactDefinition, predicate: Immutable<PolicyPredicate>, actual: unknown): boolean {
	if (predicate.op === 'eq') return actual === predicate.value;
	if (predicate.op === 'in') return (predicate.value as readonly unknown[]).includes(actual);
	if (fact.type !== 'decimal' && fact.type !== 'integer') return false;
	const left = numericValue(fact.type, actual)!;
	const right = numericValue(fact.type, predicate.value)!;
	switch (predicate.op) {
		case 'lt': return left < right;
		case 'lte': return left <= right;
		case 'gt': return left > right;
		case 'gte': return left >= right;
	}
}

export function scopedFactValue(facts: ScopedPolicyFacts, id: string) {
	const registration = policyFactDefinition(id);
	const fact = Object.hasOwn(facts, id) ? facts[id as PolicyFactId] : undefined;
	if (registration && fact?.status === 'verified' && validValue(registration, fact.value)) return fact.value;
}

export function evaluatePolicyPredicates(predicates: readonly Immutable<PolicyPredicate>[] = [], facts: ScopedPolicyFacts):
	'true' | 'false' | 'unknown' {
	let unknown = false;
	for (const predicate of predicates) {
		const value = scopedFactValue(facts, predicate.fact);
		const fact = policyFactDefinition(predicate.fact);
		if (value === undefined || !fact) unknown = true;
		else if (!matches(fact, predicate, value)) return 'false';
	}
	return unknown ? 'unknown' : 'true';
}
