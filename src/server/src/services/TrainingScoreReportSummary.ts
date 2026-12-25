import { bindF7ScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import type { PoolClient } from 'pg';
import { distributionOf } from '../helper/reportBands.ts';
import { readAuthoritativeTrainingScore } from './OwnedTrainingPolicyScore.ts';
import { readRequestScoringContext } from './RequestScoringContext.ts';
import { boundPolicyCategories } from './TrainingPolicyEvaluator.ts';

export interface ReportScoreCoverage {
	scored: number;
	confirmedZero: number;
	incomplete: number;
	unavailable: number;
	noRecords: number;
	notAssessed: number;
}

export interface ReportScoreSubject {
	studentId: string;
	semesterId: string | null;
	activityIds?: ReadonlySet<string>;
}

type ReportScore = { status: Exclude<keyof ReportScoreCoverage,'confirmedZero'>; total: number; contributions: number };
type AwardDateRange = { from?: string; to?: string };

async function scoreSubject(db: PoolClient, subject: ReportScoreSubject, dates?: AwardDateRange): Promise<ReportScore> {
	const empty = { total:0,contributions:0 };
	const { studentId,semesterId,activityIds } = subject;
	if (!semesterId) return { ...empty,status:'unavailable' };
	await bindF7ScoringSubjects(db,[studentId],'staff_report');
	const score = await readAuthoritativeTrainingScore(db,studentId,semesterId,readRequestScoringContext);
	const { summary,items,reportItems } = score;
	if (summary.total === null) {
		const status = summary.status === 'no_records' ? 'noRecords' : summary.status === 'not_assessed' ? 'notAssessed'
			: summary.status === 'incomplete' ? 'incomplete' : 'unavailable';
		return { ...empty,status };
	}
	// The existing report bands use a 0–100 scale. Scoped declarative metrics need
	// an owner definition for shared caps and assessment exceptions.
	if (score.profile === 'declarative' && (activityIds || dates || summary.minimum !== 0 || summary.maximum !== 100)) {
		return { ...empty,status:'unavailable' };
	}
	if (!activityIds && !dates) return { status:'scored',total:summary.total,contributions:0 };

	if (score.profile !== 'legacy') return { ...empty,status:'unavailable' };
	const selected = items.filter(item => {
		const source = reportItems.get(item.contributionId)!;
		return item.rawPoints !== null && item.state !== 'excluded' &&
			(!activityIds || source.activityId !== null && activityIds.has(source.activityId)) &&
			(!dates || source.recordedOn && (!dates.from || source.recordedOn >= dates.from) &&
				(!dates.to || source.recordedOn <= dates.to));
	});
	if (!selected.length) return { ...empty,status:'noRecords' };
	// A rule limit shared by several contributions may have no attributable amount.
	// Otherwise apply the shared category and semester caps to the scoped amounts.
	const subtotals: bigint[] = [];
	for (const item of selected) {
		if (item.effectivePoints === null) return { ...empty,status:'incomplete' };
		const index = item.category-1;
		subtotals[index] = (subtotals[index] ?? 0n)+BigInt(item.effectivePoints);
	}
	const total = boundPolicyCategories(subtotals,'not_applicable',score.policy).total;
	return { status:'scored',total,contributions:selected.length };
}

/** Existing report authorization selects the cohort and activity scope before this read. */
export async function summarizeTrainingScoreReport(db: PoolClient, subjects: readonly ReportScoreSubject[], dates?: AwardDateRange) {
	const byStudent = new Map<string,ReportScore[]>();
	for (const subject of subjects) {
		const scores = byStudent.get(subject.studentId) ?? [];
		scores.push(await scoreSubject(db,subject,dates));
		byStudent.set(subject.studentId,scores);
	}
	const coverage: ReportScoreCoverage = { scored:0,confirmedZero:0,incomplete:0,unavailable:0,noRecords:0,notAssessed:0 };
	const totals: number[] = [];
	let verifiedAwards = 0;
	for (const scores of byStudent.values()) {
		const statuses = new Set(scores.map(score => score.status));
		const status = statuses.has('unavailable') ? 'unavailable'
			: statuses.size > 1 ? 'incomplete' : scores[0].status;
		coverage[status]++;
		if (status === 'scored') {
			const total = scores.reduce((sum,score) => sum+score.total,0);
			totals.push(total);
			if (total === 0) coverage.confirmedZero++;
			verifiedAwards += scores.reduce((sum,score) => sum+score.contributions,0);
		}
	}
	return { coverage,verifiedAwards,totalStudents:byStudent.size,distribution:distributionOf(totals),
		averageScore:totals.length ? Math.round(totals.reduce((sum,total) => sum+total,0)*100/totals.length)/100 : null };
}
