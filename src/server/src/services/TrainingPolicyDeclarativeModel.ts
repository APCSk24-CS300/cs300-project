export const declarativePolicySchema = 'training-policy-schema-1';
export const declarativePolicyEvaluator = 'training-policy-declarative-1';
export const declarativePolicyCanonicalization = 'training-policy-c14n-1';
export const schoolWidePopulation = 'school-wide';
export type PolicyPopulation = 'standard-full-time' | typeof schoolWidePopulation;

export type PolicyLane = 'base_activity' | 'reviewed_activity' | 'non_activity' | 'recognition';
export type PolicyScope = 'semester' | 'occurrence';
export type OccurrenceKind = 'activity' | 'competition' | 'program' | 'donation' | 'health_title' | 'prize'
	| 'certification' | 'service' | 'survey' | 'publication' | 'orientation_round' | 'disciplinary_decision'
	| 'reviewed_occurrence' | 'round' | 'project';

export interface PolicyPredicate {
	fact: string;
	op: 'eq' | 'in' | 'lt' | 'lte' | 'gt' | 'gte';
	value: string | number | boolean | string[];
}

export interface PolicyLimits {
	maxOccurrences?: number;
	maxPoints?: number;
}

export interface PolicyMeasurement {
	fact: 'academic.gpa' | 'academic.gpaImprovement' | 'academic.courseFeedbackRatio';
	unit: 'grade_0_10' | 'grade_delta' | 'ratio';
	domain: { minimum: string; maximum: string };
}

export interface PolicyBand {
	lower: string;
	upper: string;
	lowerInclusive: boolean;
	upperInclusive: boolean;
}

export interface DeclarativePolicyGroup {
	key: string;
	sectionKey: string;
	scope: PolicyScope;
	occurrenceKind?: OccurrenceKind;
	outcome: 'single' | 'highest';
	limits?: PolicyLimits;
	assessment?: {
		required: boolean;
		confirmation: 'fact_only' | 'allow_attested_zero';
		appliesWhen?: PolicyPredicate[];
		measurement?: PolicyMeasurement;
	};
}

export interface DeclarativePolicyRule {
	ruleKey: string;
	sectionKey: string;
	metadata: {
		id: string;
		section: string;
		points: number;
		description?: string;
		sourceFrequency?: string;
		sourceRef?: string;
		scoring: {
			group: string;
			calculation: 'fixed_integer' | 'measurement_band';
			measurement?: PolicyBand;
			eligibility: 'reviewed' | 'review_required';
			attestationRequired: boolean;
			baseEligibility?: 'official_activity';
			allowedLanes: PolicyLane[];
			allOf?: PolicyPredicate[];
			limits?: PolicyLimits;
			tieOrder?: number;
		};
	};
}

export interface PolicyRelationship {
	op: 'allow' | 'exclusive' | 'priority' | 'requires' | 'review';
	sourceGroup: string;
	targetGroup: string;
	scope: 'same_activity' | 'same_occurrence' | 'same_achievement' | 'same_semester';
}

export interface PolicyCategoryDefinition {
	category: number;
	order: number;
	polarity: 'award' | 'deduction';
	cap: number | null;
}

type Discipline = 'reprimand' | 'warning';

export interface DeclarativeAssessment {
	minimum: number;
	maximum: number;
	gradeBands: { gradeKey: string; minimumInclusive: number }[];
	ceilings: { discipline: Discipline; gradeKey: string }[];
	exceptions: { key: string; when: PolicyPredicate[]; outcome: 'fixed_total' | 'not_assessed' | 'requires_review'; points?: number }[];
	aggregation: 'none' | 'assessed_semester_mean';
}

interface Label {
	label: string;
	description?: string;
}

export interface PolicyLocalization {
	kind: 'category' | 'section' | 'rule' | 'scoring_group' | 'grade';
	key: string;
	vi: Label;
	en: Label;
}

export interface DeclarativePolicyPackage {
	definition: {
		id: string;
		schemaVersion: typeof declarativePolicySchema;
		evaluator: typeof declarativePolicyEvaluator;
		source: { documentRef: string; interpretationRef: string; sourceDigest?: string; note?: string };
		populationRef: PolicyPopulation;
		effectiveFromSemesterId: string;
		categories: PolicyCategoryDefinition[];
		groups: DeclarativePolicyGroup[];
		assessment: DeclarativeAssessment;
		relationships: PolicyRelationship[];
		localization: PolicyLocalization[];
	};
	sections: { sectionKey: string; category: number }[];
	rules: DeclarativePolicyRule[];
}

export type Immutable<T> = T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;

export interface DeclarativeRuleCapability {
	rule: Immutable<DeclarativePolicyRule>;
	group: Immutable<DeclarativePolicyGroup>;
	category: number;
	baseProjection: 'native_occurrence' | 'semester_assessment' | 'none';
}

export interface DeclarativePolicyInterpretation {
	readonly policyKey: string;
	readonly revision: typeof declarativePolicyEvaluator;
	readonly packageDigest: string;
	readonly categoriesById: Readonly<Partial<Record<number, Immutable<PolicyCategoryDefinition>>>>;
	readonly groups: Readonly<Partial<Record<string, Immutable<DeclarativePolicyGroup>>>>;
	readonly rules: Readonly<Partial<Record<string, Readonly<DeclarativeRuleCapability>>>>;
	readonly rulesByGroup: Readonly<Partial<Record<string, readonly Readonly<DeclarativeRuleCapability>[]>>>;
	readonly assessment: Immutable<DeclarativeAssessment>;
	readonly compatibility: {
		readonly defaultOverlap: 'review';
		readonly byGroup: Readonly<Partial<Record<string, readonly Immutable<PolicyRelationship>[]>>>;
		readonly directedOrder: readonly string[];
	};
}

export type PolicyValidationCode = 'INVALID_DOCUMENT' | 'SCHEMA_VIOLATION' | 'UNSUPPORTED_PROFILE'
	| 'UNSUPPORTED_OPERATION' | 'DUPLICATE_ID' | 'INVALID_REFERENCE' | 'INCOMPATIBLE_GROUP' | 'INVALID_AMOUNT'
	| 'INVALID_MEASUREMENT' | 'OVERLAPPING_BANDS' | 'INVALID_PREDICATE' | 'CONTRADICTORY_OUTCOMES'
	| 'CONTRADICTORY_RELATION' | 'RELATION_CYCLE' | 'UNSUPPORTED_RELATION_SCOPE' | 'LOCALIZATION_INCOMPLETE';

export interface PolicyValidationIssue {
	code: PolicyValidationCode;
	path: string;
	message: string;
	/** UTF-16 code unit offset in the original decoded document, when available. */
	offset?: number;
}

export type ReportPolicyIssue = (code: PolicyValidationCode, path: string, message: string) => void;

export type PolicyCompilation = { status: 'invalid'; issues: readonly PolicyValidationIssue[] } | {
	status: 'valid';
	canonicalization: typeof declarativePolicyCanonicalization;
	canonicalPackage: Immutable<DeclarativePolicyPackage>;
	/** Each read returns an independent copy. */
	readonly canonicalBytes: Uint8Array;
	digest: string;
	policyKey: string;
	schemaVersion: typeof declarativePolicySchema;
	evaluator: typeof declarativePolicyEvaluator;
	scope: Pick<DeclarativePolicyPackage['definition'], 'populationRef' | 'effectiveFromSemesterId'>;
	interpretation: DeclarativePolicyInterpretation;
	warnings: readonly PolicyValidationIssue[];
};
