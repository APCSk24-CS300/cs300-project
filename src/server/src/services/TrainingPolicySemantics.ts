import type { DeclarativeAssessment, DeclarativePolicyGroup, DeclarativePolicyPackage, DeclarativePolicyRule,
	PolicyBand, PolicyCategoryDefinition, PolicyLocalization, PolicyMeasurement,
	ReportPolicyIssue } from './TrainingPolicyDeclarativeModel.ts';
import { parsePolicyDecimal, policyFactDefinition, validatePolicyPredicates } from './TrainingPolicyFacts.ts';
import { canonicalPolicyJson, pointer } from './TrainingPolicyJson.ts';
import { validatePolicyRelations } from './TrainingPolicyRelations.ts';

function uniqueBy<T, K>(items: readonly T[], key: (item: T) => K, path: string, field: keyof T & string,
	report: ReportPolicyIssue): Map<K, T> {
	const index = new Map<K, T>();
	for (const [position, item] of items.entries()) {
		const id = key(item);
		if (index.has(id)) report('DUPLICATE_ID', path + '/' + position + '/' + field, 'Value must be unique in this collection.');
		else index.set(id, item);
	}
	return index;
}

function visible(text: string): boolean {
	return /[^\p{White_Space}\p{C}\p{Default_Ignorable_Code_Point}]/u.test(text);
}

function checkRef(text: string | undefined, path: string, report: ReportPolicyIssue) {
	if (text !== undefined && (!visible(text) || text !== text.trim())) {
		report('SCHEMA_VIOLATION', path, 'Use a visible reference without leading or trailing whitespace.');
	}
}

function checkMeasurement(measurement: PolicyMeasurement, path: string, report: ReportPolicyIssue) {
	const fact = policyFactDefinition(measurement.fact);
	const min = parsePolicyDecimal(measurement.domain.minimum);
	const max = parsePolicyDecimal(measurement.domain.maximum);
	if (fact?.type !== 'decimal' || fact.unit !== measurement.unit) {
		report('INVALID_MEASUREMENT', path + '/unit', 'Unit must match the registered measurement fact.');
	}
	if (min === undefined || max === undefined || min > max || fact?.type === 'decimal' &&
		(min < parsePolicyDecimal(String(fact.minimum))! || max > parsePolicyDecimal(String(fact.maximum))!)) {
		report('INVALID_MEASUREMENT', path + '/domain', 'Use an ordered exact decimal domain inside the registered fact range.');
	}
}

interface BandEdge {
	low: number;
	high: number;
	band: PolicyBand;
	path: string;
}

function checkBand(band: PolicyBand, domain: PolicyMeasurement['domain'], path: string,
	report: ReportPolicyIssue): BandEdge | undefined {
	const low = parsePolicyDecimal(band.lower);
	const high = parsePolicyDecimal(band.upper);
	if (low === undefined || high === undefined || low > high || low < parsePolicyDecimal(domain.minimum)! ||
		high > parsePolicyDecimal(domain.maximum)! ||
		low === high && !(band.lowerInclusive && band.upperInclusive) ||
		low < high && low + Number(!band.lowerInclusive) > high - Number(!band.upperInclusive)) {
		report('INVALID_MEASUREMENT', path, 'Use a nonempty exact decimal band inside the group measurement domain.');
		return;
	}
	return { low, high, band, path };
}

function checkBandOverlap(bands: BandEdge[], report: ReportPolicyIssue) {
	bands.sort((a, b) => a.low - b.low || Number(b.band.lowerInclusive) - Number(a.band.lowerInclusive));
	let previous: BandEdge | undefined;
	for (const current of bands) {
		if (previous && (current.low < previous.high ||
			current.low === previous.high && current.band.lowerInclusive && previous.band.upperInclusive)) {
			report('OVERLAPPING_BANDS', current.path, 'Band overlaps ' + previous.path + '.');
		}
		if (!previous || current.high > previous.high || current.high === previous.high && current.band.upperInclusive) {
			previous = current;
		}
	}
}

function checkAssessment(assessment: DeclarativeAssessment, report: ReportPolicyIssue) {
	const root = '/definition/assessment';
	const { minimum, maximum, gradeBands, ceilings, exceptions } = assessment;
	if (minimum >= maximum) report('CONTRADICTORY_OUTCOMES', root + '/maximum', 'Maximum must exceed minimum.');
	const grades = uniqueBy(gradeBands, row => row.gradeKey, root + '/gradeBands', 'gradeKey', report);
	for (const [index, { minimumInclusive }] of gradeBands.entries()) {
		if (index === 0 ? minimumInclusive !== minimum :
			minimumInclusive <= gradeBands[index - 1].minimumInclusive || minimumInclusive > maximum) {
			report('CONTRADICTORY_OUTCOMES', root + '/gradeBands/' + index + '/minimumInclusive',
				'Start at the assessment minimum and use strictly increasing thresholds within the assessment range.');
		}
	}
	uniqueBy(ceilings, row => row.discipline, root + '/ceilings', 'discipline', report);
	for (const [index, ceiling] of ceilings.entries()) {
		if (!grades.has(ceiling.gradeKey)) report('INVALID_REFERENCE', root + '/ceilings/' + index + '/gradeKey', 'Ceiling grade does not exist.');
	}
	uniqueBy(exceptions, row => row.key, root + '/exceptions', 'key', report);
	const outcomes = new Map<string, string>();
	for (const [index, exception] of exceptions.entries()) {
		const path = root + '/exceptions/' + index;
		const { when, outcome, points } = exception;
		const valid = validatePolicyPredicates(when, 'semester', path + '/when', report);
		if (outcome === 'fixed_total' && (points! < minimum || points! > maximum)) {
			report('INVALID_AMOUNT', path + '/points', 'Fixed exception points must be inside the assessment range.');
		}
		if (valid) {
			const conditions = canonicalPolicyJson(when);
			const effect = canonicalPolicyJson([outcome, points ?? null]);
			const previous = outcomes.get(conditions);
			if (previous !== undefined && previous !== effect) {
				report('CONTRADICTORY_OUTCOMES', path, 'Identical conditions cannot configure different exception outcomes.');
			}
			outcomes.set(conditions, effect);
		}
	}
}

function checkLocalization(pkg: DeclarativePolicyPackage, report: ReportPolicyIssue) {
	const { categories, groups, assessment, localization } = pkg.definition;
	const expected: Record<PolicyLocalization['kind'], string[]> = {
		category: categories.map(row => String(row.category)),
		section: pkg.sections.map(row => row.sectionKey),
		rule: pkg.rules.map(row => row.ruleKey),
		scoring_group: groups.map(row => row.key),
		grade: assessment.gradeBands.map(row => row.gradeKey),
	};
	const remaining = new Set(Object.entries(expected).flatMap(([kind, keys]) => keys.map(key => kind + ':' + key)));
	for (const [index, row] of localization.entries()) {
		const path = '/definition/localization/' + index;
		if (!remaining.delete(row.kind + ':' + row.key)) {
			report('LOCALIZATION_INCOMPLETE', path + '/key', 'Localization entity is absent or has duplicate labels.');
		}
		for (const locale of ['en', 'vi'] as const) {
			if (!visible(row[locale].label)) report('LOCALIZATION_INCOMPLETE', path + '/' + locale + '/label', 'Provide a visible label.');
		}
	}
	for (const entity of remaining) {
		report('LOCALIZATION_INCOMPLETE', '/definition/localization', 'Missing Vietnamese and English labels for ' + entity + '.');
	}
}

function checkRule(row: DeclarativePolicyRule, index: number, group: DeclarativePolicyGroup,
	category: PolicyCategoryDefinition | undefined, report: ReportPolicyIssue): BandEdge | undefined {
	const path = '/rules/' + index;
	const scoringPath = path + '/metadata/scoring';
	const { points, scoring } = row.metadata;
	const { allowedLanes, calculation, measurement, limits, allOf } = scoring;
	if (row.sectionKey !== group.sectionKey) report('INCOMPATIBLE_GROUP', scoringPath + '/group', 'Rule and group must belong to the same section.');
	validatePolicyPredicates(allOf, group.scope, scoringPath + '/allOf', report, group.occurrenceKind);
	if (category && (category.polarity === 'award' ? points < 0 : points > 0)) {
		report('INVALID_AMOUNT', path + '/metadata/points', 'Rule amount must agree with category polarity.');
	}
	if (group.outcome === 'highest' && points < 0) report('INVALID_AMOUNT', path + '/metadata/points', 'Highest groups require nonnegative amounts.');
	if (points === 0 && calculation === 'fixed_integer' && !scoring.attestationRequired &&
		!(group.assessment?.confirmation === 'allow_attested_zero' &&
			allOf?.some(predicate => predicate.fact === 'assessment.zeroVerified' && predicate.op === 'eq' && predicate.value === true))) {
		report('INVALID_AMOUNT', path + '/metadata/points', 'A fixed zero rule requires verified rule attestation or a configured zero confirmation fact.');
	}
	if (limits && (category?.polarity === 'deduction' || limits.maxOccurrences !== undefined && group.scope !== 'occurrence')) {
		report('INVALID_AMOUNT', scoringPath + '/limits', 'Caps require award rules. Occurrence count limits require occurrence scope.');
	}
	if (scoring.tieOrder !== undefined && group.outcome !== 'highest') {
		report('INCOMPATIBLE_GROUP', scoringPath + '/tieOrder', 'Tie order is only supported for highest groups.');
	}

	const termMeasurement = group.assessment?.measurement;
	const semesterBase = group.scope === 'semester' && calculation === 'measurement_band' && !!termMeasurement &&
		scoring.attestationRequired && allowedLanes.includes('base_activity');
	const activityBase = group.scope === 'occurrence' && allowedLanes.includes('base_activity');
	if (scoring.baseEligibility && !activityBase) {
		report('INCOMPATIBLE_GROUP', scoringPath + '/baseEligibility', 'Activity-specific Base eligibility requires a native Base lane.');
	}
	if (activityBase && allOf?.some(predicate => predicate.fact === 'participation.officialEligible' &&
		predicate.op === 'eq' && predicate.value === false)) {
		report('CONTRADICTORY_OUTCOMES', scoringPath + '/allOf', 'A native Base lane cannot require official Activity ineligibility.');
	}
	if (allowedLanes.includes('base_activity') && !semesterBase && (group.scope !== 'occurrence' ||
		!scoring.baseEligibility && !allOf?.some(predicate => predicate.fact === 'participation.officialEligible' &&
			predicate.op === 'eq' && predicate.value === true))) {
		report('INCOMPATIBLE_GROUP', scoringPath + '/allowedLanes',
			'Base requires official Activity eligibility or the attested semester measurement profile.');
	}
	if (allowedLanes.some(lane => lane !== 'non_activity') && (points <= 0 || calculation !== 'fixed_integer' && !semesterBase)) {
		report('INVALID_AMOUNT', scoringPath + '/allowedLanes', 'Activity and Recognition lanes require positive fixed amounts or attested semester Base measurements.');
	}
	if (allowedLanes.includes('reviewed_activity') && group.scope !== 'occurrence') {
		report('INCOMPATIBLE_GROUP', scoringPath + '/allowedLanes', 'Reviewed Activity requires an Activity-bearing occurrence.');
	}
	if (calculation === 'measurement_band' && allowedLanes.some(lane => lane !== 'non_activity' && !(semesterBase && lane === 'base_activity'))) {
		report('INCOMPATIBLE_GROUP', scoringPath + '/allowedLanes', 'Measurement bands support non-activity and the attested semester Base profile.');
	}
	if (!!termMeasurement !== (calculation === 'measurement_band')) {
		report('INVALID_MEASUREMENT', scoringPath + '/calculation', 'A measurement group must contain only measurement bands, each with a declared domain.');
	}
	if (measurement && termMeasurement) return checkBand(measurement, termMeasurement.domain, scoringPath + '/measurement', report);
}

export function validatePolicySemantics(pkg: DeclarativePolicyPackage, report: ReportPolicyIssue) {
	const { definition: { categories, groups, source, effectiveFromSemesterId, assessment, relationships }, sections, rules } = pkg;
	checkRef(source.documentRef, '/definition/source/documentRef', report);
	checkRef(source.interpretationRef, '/definition/source/interpretationRef', report);
	if (Number(effectiveFromSemesterId) > 2147483647) {
		report('INVALID_REFERENCE', '/definition/effectiveFromSemesterId', 'Semester reference must be a positive int32 ID.');
	}
	const categoryIndex = uniqueBy(categories, row => row.category, '/definition/categories', 'category', report);
	uniqueBy(categories, row => row.order, '/definition/categories', 'order', report);
	for (const [index, category] of categories.entries()) {
		if ((category.polarity === 'award') !== (category.cap !== null)) {
			report('INVALID_AMOUNT', '/definition/categories/' + index + '/cap', 'Award categories need a finite cap. Deduction caps must be null.');
		}
	}
	const sectionIndex = uniqueBy(sections, row => row.sectionKey, '/sections', 'sectionKey', report);
	for (const [index, section] of sections.entries()) {
		if (!categoryIndex.has(section.category)) report('INVALID_REFERENCE', '/sections/' + index + '/category', 'Section category does not exist.');
	}
	const groupIndex = uniqueBy(groups, row => row.key, '/definition/groups', 'key', report);
	const rulesByGroup = new Map<string, DeclarativePolicyRule[]>();
	const bandsByGroup = new Map<string, BandEdge[]>();
	const tieOrders = new Set<string>();
	uniqueBy(rules, row => row.ruleKey, '/rules', 'ruleKey', report);
	for (const [index, row] of rules.entries()) {
		const path = '/rules/' + index;
		const { metadata } = row;
		const section = sectionIndex.get(row.sectionKey);
		const group = groupIndex.get(metadata.scoring.group);
		if (!section) report('INVALID_REFERENCE', path + '/sectionKey', 'Rule section does not exist.');
		if (metadata.id !== row.ruleKey) report('INVALID_REFERENCE', path + '/metadata/id', 'Metadata ID must match ruleKey.');
		if (metadata.section !== row.sectionKey) report('INVALID_REFERENCE', path + '/metadata/section', 'Metadata section must match sectionKey.');
		checkRef(metadata.sourceRef, path + '/metadata/sourceRef', report);
		if (!group) {
			report('INVALID_REFERENCE', path + '/metadata/scoring/group', 'Rule group does not exist.');
			continue;
		}
		const band = checkRule(row, index, group, section && categoryIndex.get(section.category), report);
		const members = rulesByGroup.get(group.key) ?? [];
		members.push(row);
		rulesByGroup.set(group.key, members);
		if (band) {
			const bands = bandsByGroup.get(group.key) ?? [];
			bands.push(band);
			bandsByGroup.set(group.key, bands);
		}
		if (metadata.scoring.tieOrder !== undefined) {
			const key = group.key + ':' + metadata.scoring.tieOrder;
			if (tieOrders.has(key)) report('DUPLICATE_ID', path + '/metadata/scoring/tieOrder', 'Tie order must be distinct within the group.');
			tieOrders.add(key);
		}
	}
	for (const [index, group] of groups.entries()) {
		const path = '/definition/groups/' + index;
		const section = sectionIndex.get(group.sectionKey);
		if (!section) report('INVALID_REFERENCE', path + '/sectionKey', 'Group section does not exist.');
		if (!rulesByGroup.has(group.key)) report('INCOMPATIBLE_GROUP', path, 'Group must have at least one rule.');
		const category = section && categoryIndex.get(section.category);
		if (group.outcome === 'highest' && category?.polarity === 'deduction') {
			report('INCOMPATIBLE_GROUP', path + '/outcome', 'Highest groups must belong to award categories.');
		}
		if (group.limits && (category?.polarity === 'deduction' || group.limits.maxOccurrences !== undefined && group.scope !== 'occurrence')) {
			report('INVALID_AMOUNT', path + '/limits', 'Caps require award groups. Occurrence count limits require occurrence scope.');
		}
		if (group.assessment) {
			const { appliesWhen, measurement, confirmation } = group.assessment;
			validatePolicyPredicates(appliesWhen, group.scope, path + '/assessment/appliesWhen', report);
			if (measurement) {
				checkMeasurement(measurement, path + '/assessment/measurement', report);
				checkBandOverlap(bandsByGroup.get(group.key) ?? [], report);
			}
			if (measurement && confirmation === 'allow_attested_zero') {
				report('INVALID_MEASUREMENT', path + '/assessment/confirmation', 'Use a zero band for a measured assessment.');
			}
		}
	}
	checkAssessment(assessment, report);
	checkLocalization(pkg, report);
	const endpoints = new Map([...groupIndex].map(([key, group]) => [key, { group, rules: rulesByGroup.get(key) ?? [] }]));
	const directedOrder = validatePolicyRelations(relationships, endpoints, report);
	return { directedOrder, sectionIndex };
}
