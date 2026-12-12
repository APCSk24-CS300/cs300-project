import { fingerprint } from './Function7PreviewService.ts';

type ScoreState = 'authoritative' | 'no_records' | 'configuration_unavailable' | 'integrity_exception';
type IntegrityCode = 'DUPLICATE_ACTIVITY_AWARD' | 'INVALID_AWARD_SOURCE';
type Issue = { code: IntegrityCode; issueRef: string };
type Adjustment = { adjustmentId: string; appliedAt: string; signedChange: string };

type Source =
	| {
		type: 'activity_participation'; activityId: string | null; scoringSemesterId: string | null;
		participation: 'verified' | 'invalidated' | 'attendance_only';
		independent: 'approved' | 'none' | 'unresolved';
	}
	| {
		type: 'recognition'; recognitionId: string | null; targetSemesterId: string | null;
		approval: 'approved' | 'pending' | 'unresolved'; approvedBase: string | null;
	}
	| { type: 'non_activity'; eventId: string | null; committed: boolean; beforeCount: number; afterCount: number };

/** Evidence supplied by an authorized, student-owned read. Adjustments describe approved effects already applied. */
export interface ScoreEvidence {
	contributionId: string;
	criterionId: string;
	semesterId: string;
	policyVersionId: string;
	occurredAt: string;
	amount: string;
	appliedAdjustments: readonly Adjustment[];
	source: Source;
}

export interface ScoreCriterion {
	criterionId: string;
	code: string;
	label: string;
	/** The approved binding for the selected semester. */
	policy: { versionId: string; maximum: string | null; fixedPoints: string | null } | null;
}

interface Contribution {
	contributionId: string;
	sourceType: Source['type'];
	sourceRef: string;
	occurredAt: string;
	amount: string;
	policyVersionId: string;
	appliedAdjustments: readonly Adjustment[];
	occurrenceChange?: { beforeCount: number; afterCount: number };
}

const missingPolicy = 'SCORING_CONFIGURATION_REQUIRED';
const decimal = /^(?!-0(?:\.0{1,2})?$)(-?)(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/;

function hundredths(value: string | null): bigint | null {
	const match = value === null ? null : decimal.exec(value);
	if (!match) return null;
	const [, sign, whole, fraction = ''] = match;
	return BigInt(`${sign}${whole}${fraction.padEnd(2, '0')}`);
}

function serialize(value: bigint): string {
	const digits = (value < 0n ? -value : value).toString().padStart(3, '0');
	return `${value < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

function state(hasIntegrity: boolean, hasBlockers: boolean, hasContributions: boolean): ScoreState {
	if (hasIntegrity) return 'integrity_exception';
	if (hasBlockers) return 'configuration_unavailable';
	return hasContributions ? 'authoritative' : 'no_records';
}

function isExcluded(source: Source): boolean {
	switch (source.type) {
		case 'activity_participation': return source.participation !== 'verified' && source.independent === 'none';
		case 'recognition': return source.approval === 'pending';
		case 'non_activity': return !source.committed;
	}
}

function sourceRef(row: ScoreEvidence): string | null {
	const source = row.source;
	switch (source.type) {
		case 'activity_participation':
			return source.independent !== 'unresolved' && source.participation !== 'attendance_only' &&
				source.scoringSemesterId === row.semesterId ? source.activityId : null;
		case 'recognition':
			return source.approval === 'approved' && source.targetSemesterId === row.semesterId ? source.recognitionId : null;
		case 'non_activity':
			return source.eventId;
	}
}

const validCount = (count: number) => Number.isInteger(count) && count >= 0 && count <= 2147483647;

function matchesEffectiveValue(row: ScoreEvidence, amount: bigint, fixedPoints: bigint): boolean {
	const source = row.source;
	if (source.type === 'non_activity') {
		return row.appliedAdjustments.length === 0 && validCount(source.beforeCount) &&
			validCount(source.afterCount) && source.beforeCount !== source.afterCount &&
			amount === BigInt(source.afterCount - source.beforeCount) * fixedPoints;
	}
	let expected = source.type === 'activity_participation' ? fixedPoints : hundredths(source.approvedBase);
	if (expected === null || expected < 0n || amount < 0n) return false;
	const adjustmentIds = new Set<string>();
	for (const adjustment of row.appliedAdjustments) {
		const change = hundredths(adjustment.signedChange);
		if (!adjustment.adjustmentId || adjustmentIds.has(adjustment.adjustmentId) ||
			change === null || !Number.isFinite(Date.parse(adjustment.appliedAt))) return false;
		adjustmentIds.add(adjustment.adjustmentId);
		expected += change;
	}
	return amount === expected;
}

/** Evaluate controlled contributions from all terms for one student before applying selected-semester bounds. */
export function calculateStudentTrainingScores(
	studentId: string, semesterId: string, criteria: readonly ScoreCriterion[], evidence: readonly ScoreEvidence[],
) {
	const activityAwards = new Map<string, Set<string>>();
	const adjustmentAwards = new Map<string, Set<string>>();
	for (const { source, contributionId, appliedAdjustments } of evidence) {
		if (!isExcluded(source)) for (const { adjustmentId } of appliedAdjustments) {
			const awards = adjustmentAwards.get(adjustmentId) ?? new Set<string>();
			awards.add(contributionId);
			adjustmentAwards.set(adjustmentId, awards);
		}
		if (source.type !== 'activity_participation' || !source.activityId || source.participation === 'attendance_only') continue;
		const awards = activityAwards.get(source.activityId) ?? new Set<string>();
		awards.add(contributionId);
		activityAwards.set(source.activityId, awards);
	}
	const selected = evidence.filter(({ semesterId: stored, source }) =>
		stored === semesterId ||
		(source.type === 'activity_participation' && source.scoringSemesterId === semesterId) ||
		(source.type === 'recognition' && source.targetSemesterId === semesterId));
	const integrityIssues = new Map<string, Issue>();
	const findings = new Map<string, Map<string, Issue>>();
	const recordIssue = (row: ScoreEvidence, code: IntegrityCode, subject: string) => {
		const issueRef = fingerprint([code, studentId, subject]);
		const issue = { code, issueRef };
		integrityIssues.set(issueRef, issue);
		const criterionIssues = findings.get(row.criterionId) ?? new Map<string, Issue>();
		criterionIssues.set(issueRef, issue);
		findings.set(row.criterionId, criterionIssues);
	};

	const definitions = new Map(criteria.map(criterion => [criterion.criterionId, criterion]));
	const blocked = new Set<string>();
	const accepted = new Map<string, { amount: bigint; contribution: Contribution }[]>();
	const evidenceCounts = new Map<string, number>();
	for (const row of selected) {
		if (!isExcluded(row.source)) evidenceCounts.set(row.contributionId, (evidenceCounts.get(row.contributionId) ?? 0) + 1);
	}
	for (const row of selected) {
		const { source } = row;
		const activityId = source.type === 'activity_participation' ? source.activityId : null;
		const duplicate = activityId && (activityAwards.get(activityId)?.size ?? 0) > 1;
		if (isExcluded(source) && !duplicate) continue;
		if (!row.contributionId || (evidenceCounts.get(row.contributionId) ?? 0) > 1) {
			recordIssue(row, 'INVALID_AWARD_SOURCE', row.contributionId);
			continue;
		}

		const policy = definitions.get(row.criterionId)?.policy;
		const cap = hundredths(policy?.maximum ?? null);
		const fixedPoints = hundredths(policy?.fixedPoints ?? null);
		const missingBinding = !policy?.versionId || cap === null || cap <= 0n || fixedPoints === null;
		if (missingBinding && row.semesterId === semesterId) blocked.add(row.criterionId);
		if (duplicate) {
			recordIssue(row, 'DUPLICATE_ACTIVITY_AWARD', activityId);
			continue;
		}
		const ref = sourceRef(row);
		const amount = hundredths(row.amount);
		if (!ref || amount === null || !Number.isFinite(Date.parse(row.occurredAt)) ||
			row.appliedAdjustments.some(({ adjustmentId }) => (adjustmentAwards.get(adjustmentId)?.size ?? 0) > 1) ||
			(policy?.versionId && row.policyVersionId !== policy.versionId) ||
			(fixedPoints !== null && !matchesEffectiveValue(row, amount, fixedPoints))) {
			recordIssue(row, 'INVALID_AWARD_SOURCE', row.contributionId);
			continue;
		}
		if (missingBinding) continue;
		const contribution: Contribution = {
			contributionId: row.contributionId, sourceType: source.type, sourceRef: ref, occurredAt: row.occurredAt,
			amount: row.amount, policyVersionId: row.policyVersionId,
			appliedAdjustments: row.appliedAdjustments.map(({ adjustmentId, appliedAt, signedChange }) => ({
				adjustmentId, appliedAt, signedChange,
			})),
			...(source.type === 'non_activity' && { occurrenceChange: { beforeCount: source.beforeCount, afterCount: source.afterCount } }),
		};
		const values = accepted.get(row.criterionId) ?? [];
		values.push({ amount, contribution });
		accepted.set(row.criterionId, values);
	}

	let sum = 0n;
	const rows = criteria.map(({ criterionId, code, label, policy }) => {
		const values = accepted.get(criterionId) ?? [];
		const issues = [...(findings.get(criterionId)?.values() ?? [])];
		const hasBlocker = blocked.has(criterionId);
		const rowState = state(issues.length > 0, hasBlocker, values.length > 0);
		const cap = hundredths(policy?.maximum ?? null);
		const raw = values.reduce((total, row) => total + row.amount, 0n);
		const subtotal = cap !== null && cap > 0n && raw > cap ? cap : raw;
		if (rowState === 'authoritative') sum += subtotal;
		return {
			criterionId, code, label, state: rowState, cap: cap !== null && cap > 0n ? policy?.maximum ?? null : null,
			subtotal: rowState === 'authoritative' ? serialize(subtotal) : rowState === 'no_records' ? '0' : null,
			blockers: hasBlocker ? [missingPolicy] : [], integrityIssues: issues,
			contributions: values.map(row => row.contribution).sort((a, b) =>
				Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || b.sourceRef.localeCompare(a.sourceRef)),
		};
	});
	const semesterState = state(integrityIssues.size > 0, blocked.size > 0, accepted.size > 0);
	const bounded = sum < 0n ? 0n : sum > 10000n ? 10000n : sum;
	return {
		semesterId, state: semesterState,
		total: semesterState === 'authoritative' ? serialize(bounded) : semesterState === 'no_records' ? '0' : null,
		blockers: blocked.size ? [missingPolicy] : [], integrityIssues: [...integrityIssues.values()], criteria: rows,
	};
}
