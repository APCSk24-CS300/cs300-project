// The two usage bars of a user (specs/003 FR-015 to FR-018, design 7.5).

export type BarName = '5h' | 'week';

export const FIVE_HOURS_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;
const SAIGON_OFFSET_MS = 7 * 3_600_000;   // Asia/Saigon is UTC+7 all year (no daylight saving time)

/** One AiUsageWindow row. */
export interface UsageWindowRow {
	windowType: BarName,
	windowStart: Date,
	windowEnd: Date,
	unitsUsed: number,
	requests: number
}

/** What one request adds, with the windows a new or restarted bar gets. */
export interface UsageCharge {
	now: Date,
	units: number,
	fiveHourEnd: Date,
	weekStart: Date,
	weekEnd: Date
}

export interface UsageWindowStore {
	read(userId: string): Promise<UsageWindowRow[]>,
	add(userId: string, charge: UsageCharge): Promise<void>
}

/** One bar as the user sees it. `resetsAt` is null for the 5-hour bar when no window is running. */
export interface Bar {
	used: number,
	limit: number,
	resetsAt: Date | null
}

export type Bars = Record<BarName, Bar>;

/**
 * The weekly window that contains a moment: from Monday 00:00 Asia/Saigon (Sunday 17:00 UTC) for 7 days (FR-015).
 * @param {number} nowMs - The moment, in milliseconds since the epoch.
 * @returns {{ start: Date, end: Date }}
 *
 * @example <caption>Usage (Monday 21/12/2026 10:00 in Vietnam)</caption>
 * weekWindow(Date.parse('2026-12-21T03:00:00Z'));
 *
 * @example <caption>Result</caption>
 * { start: 2026-12-20T17:00:00.000Z, end: 2026-12-27T17:00:00.000Z }
 */
export function weekWindow(nowMs: number): { start: Date, end: Date } {
	const local = nowMs + SAIGON_OFFSET_MS;
	const dayStart = Math.floor(local / DAY_MS) * DAY_MS;            // 00:00 of the local day, in shifted time
	const sinceMonday = (new Date(dayStart).getUTCDay() + 6) % 7;    // Monday 0 ... Sunday 6
	const start = dayStart - sinceMonday * DAY_MS - SAIGON_OFFSET_MS;
	return { start: new Date(start), end: new Date(start + 7 * DAY_MS) };
}

/**
 * Both bars from the stored rows. The 5-hour bar counts only while its window runs; once it has ended, the bar is empty and has no reset time until the next question starts a new window. The weekly bar counts only rows of the current week and always resets at the next Monday 00:00 Asia/Saigon.
 * @param {UsageWindowRow[]} rows - The user's rows.
 * @param {{ h5: number, week: number }} limits - The bar sizes in units.
 * @param {number} nowMs - The current time.
 * @returns {Bars}
 *
 * @example <caption>Result (no question yet this week)</caption>
 * { "5h": { used: 0, limit: 200000, resetsAt: null }, week: { used: 0, limit: 1000000, resetsAt: 2026-12-27T17:00:00.000Z } }
 */
export function barsOf(rows: readonly UsageWindowRow[], limits: { h5: number, week: number }, nowMs: number): Bars {
	const running = (row: UsageWindowRow | undefined) =>
		row !== undefined && row.windowStart.getTime() <= nowMs && nowMs < row.windowEnd.getTime() ? row : undefined;
	const five = running(rows.find(r => r.windowType === '5h'));
	const week = running(rows.find(r => r.windowType === 'week'));
	return {
		'5h': { used: five?.unitsUsed ?? 0, limit: limits.h5, resetsAt: five?.windowEnd ?? null },
		week: { used: week?.unitsUsed ?? 0, limit: limits.week, resetsAt: weekWindow(nowMs).end }
	};
}

/** The first full bar (5-hour before weekly), or null when both have room (FR-016). */
export function fullBar(bars: Bars): BarName | null {
	if (bars['5h'].used >= bars['5h'].limit) return '5h';
	if (bars.week.used >= bars.week.limit) return 'week';
	return null;
}

/** Reads and charges the bars of a user. The clock is injectable so tests can cross window boundaries. */
export class UsageBars {
	private readonly store: UsageWindowStore;
	private readonly now: () => number;

	constructor(store: UsageWindowStore, now: () => number = Date.now) {
		this.store = store;
		this.now = now;
	}

	/**
	 * Both bars of a user now (FR-018).
	 * @param {string} userId - The verified caller.
	 * @param {{ h5: number, week: number }} limits - The bar sizes: role defaults from AISettings, or the user's AiUserQuota overrides.
	 * @returns {Promise<Bars>}
	 */
	async status(userId: string, limits: { h5: number, week: number }): Promise<Bars> {
		return barsOf(await this.store.read(userId), limits, this.now());
	}

	/**
	 * Adds one request's units and one request to both bars, in one transaction (FR-016).
	 * @param {string} userId - The verified caller.
	 * @param {number} units - Units to add; whole and not negative.
	 * @returns {Promise<void>}
	 *
	 * @example <caption>Usage</caption>
	 * await bars.charge('23127001', Math.max(usedTokens, snap.minUnits));
	 */
	async charge(userId: string, units: number): Promise<void> {
		const now = this.now();
		const week = weekWindow(now);
		await this.store.add(userId, {
			now: new Date(now),
			units: Math.max(0, Math.round(units)),
			fiveHourEnd: new Date(now + FIVE_HOURS_MS),
			weekStart: week.start,
			weekEnd: week.end
		});
	}
}
