import type { Pool } from 'pg';
import { Function7Error } from '../../services/Function7Access.ts';

/** The per-category part of the student's own training score summary (OwnedTrainingPolicyScoreService.read). */
interface CategoryScore {
	category: number,
	maximum: number | string | null,
	effectivePoints: string | null
}

export interface OwnScoreReader {
	read(actor: string, semesterId: string): Promise<{ summary: { categories: CategoryScore[] } }>
}

/**
 * How many points the student is still missing in each score category ("Section 1" to "Section 6") this semester.
 * Used by recommend_activities to rank a student's open activities towards activities that fill the biggest gaps.
 */
export interface SectionGapSource {
	/** Missing points by category number; categories already full are left out. Empty when the score cannot be read. */
	missingPoints(userId: string): Promise<Map<number, number>>
}

/**
 * SectionGapSource over the same score the student sees on their training score page, so the assistant never
 * computes points its own way. The user id is the verified identity's; reading checks the score.read_own permission.
 * Use the student's most recent applicable calendar term and its bound policy.
 */
export class TrainingScoreSectionGaps implements SectionGapSource {
	private readonly pool: Pick<Pool, 'query'>;
	private readonly scores: OwnScoreReader;

	constructor(pool: Pick<Pool, 'query'>, scores: OwnScoreReader) {
		this.pool = pool;
		this.scores = scores;
	}

	async missingPoints(userId: string): Promise<Map<number, number>> {
		try {
			const { rows } = await this.pool.query<{ id: string }>(
				`SELECT semester_id::text AS id FROM "Semester" WHERE starts_at <= now()
				 ORDER BY (ends_at >= now()) DESC, starts_at DESC, semester_id DESC LIMIT 1`);
			if (!rows[0]) return new Map();
			const { summary } = await this.scores.read(userId, rows[0].id);
			return missingByCategory(summary.categories);
		} catch (err) {
			// No score (not a student, no permission, no policy for the semester): recommend from interests instead.
			if (!(err instanceof Function7Error)) console.error('recommend_activities: could not read section points for ranking', err);
			return new Map();
		}
	}

}

/** maximum − effective points for each category, keeping only categories with points still to earn. */
export function missingByCategory(categories: readonly CategoryScore[]): Map<number, number> {
	const gaps = new Map<number, number>();
	for (const c of categories) {
		if (c.maximum === null) continue;
		const maximum = Number(c.maximum), earned = c.effectivePoints === null ? 0 : Number(c.effectivePoints);
		if (!Number.isFinite(maximum) || !Number.isFinite(earned)) continue;
		const missing = maximum - earned;
		if (missing > 0) gaps.set(c.category, missing);
	}
	return gaps;
}
