/**
 * The five fixed training-score bands of the distribution report. Only scored results enter a band.
 */
export const SCORE_BANDS: readonly { range: string, min: number, max: number }[] = [
	{ range: '0-49', min: 0, max: 49.999 },
	{ range: '50-64', min: 50, max: 64.999 },
	{ range: '65-79', min: 65, max: 79.999 },
	{ range: '80-89', min: 80, max: 89.999 },
	{ range: '90-100', min: 90, max: Number.POSITIVE_INFINITY }
];

/** The band label of a total (0 to 100; anything above 100 stays in the last band). */
export function bandOf(total: number): string {
	const t = Math.max(0, total);
	return SCORE_BANDS.find(b => t >= b.min && t <= b.max)?.range ?? SCORE_BANDS[SCORE_BANDS.length - 1].range;
}

/** All five bands with their counts, always in order, zero when empty. */
export function distributionOf(totals: number[]): { range: string, studentCount: number }[] {
	const counts = new Map(SCORE_BANDS.map(b => [b.range, 0]));
	for (const t of totals) counts.set(bandOf(t), (counts.get(bandOf(t)) ?? 0) + 1);
	return SCORE_BANDS.map(b => ({ range: b.range, studentCount: counts.get(b.range) ?? 0 }));
}

/** Monday of the week (Vietnam time) that contains an instant, as YYYY-MM-DD. Weeks start on Monday. */
export function weekStartOf(instant: Date): string {
	const local = new Date(instant.getTime() + 7 * 3_600_000);
	const day = (local.getUTCDay() + 6) % 7; // Monday = 0
	local.setUTCDate(local.getUTCDate() - day);
	return local.toISOString().slice(0, 10);
}
