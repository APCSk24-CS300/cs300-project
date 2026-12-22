/** Deletes expired AI flags (FR-032: flagged content is kept 30 days). */
export interface ExpiredFlagCleaner {
	deleteExpired(now: Date): Promise<number>
}

export const AI_MAINTENANCE_INTERVAL_MS = 24 * 3_600_000;

/**
 * Starts the AI maintenance job (tasks T059): deletes AiFlag rows past <code>expires_at</code> now and then every 24 hours. The timer is unref'd, so it never keeps the process (or a test run) alive. A failure is logged with the error name only and the next run still happens.
 * @param {ExpiredFlagCleaner} flags - <code>AdminAiFlagRepository</code> on the main pool in production.
 * @param {{ intervalMs?: number, now?: () => Date }} options - Interval and clock, for tests.
 * @returns {() => void} Stops the job.
 *
 * @example <caption>Usage (index.ts)</caption>
 * const stopAiMaintenance = startAiMaintenance(new AdminAiFlagRepository(DbConnection.pool));
 * // on shutdown
 * stopAiMaintenance();
 */
export function startAiMaintenance(flags: ExpiredFlagCleaner, options: { intervalMs?: number, now?: () => Date } = {}): () => void {
	const intervalMs = options.intervalMs ?? AI_MAINTENANCE_INTERVAL_MS;
	const now = options.now ?? (() => new Date());
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const run = async () => {
		try {
			const deleted = await flags.deleteExpired(now());
			if (deleted > 0) console.log(`[AI] ${now().toISOString()} kind=flags_expired deleted=${deleted}`);
		} catch (error) {
			console.error(`[AI] ${now().toISOString()} kind=flag_cleanup_failed detail=${error instanceof Error ? error.name : 'unknown'}`);
		} finally {
			if (!stopped) {
				timer = setTimeout(() => void run(), intervalMs);
				timer.unref();
			}
		}
	};
	void run();
	return () => { stopped = true; clearTimeout(timer); };
}
