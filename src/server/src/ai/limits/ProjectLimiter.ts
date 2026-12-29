/**
 * Whole-project limits on Gemini calls (design 7.5 layer A, 7.6, contracts/ai-chat-api.md step 9, T038):
 * - requests per minute and per day (`ai.limit.project_rpm`, `ai.limit.project_rpd`), kept below the free-tier quota;
 * - at most 5 questions talking to Gemini at the same time; a question waits up to 5 s for a place.
 * Over a limit the user gets a local "busy" reply (503 with Retry-After) instead of a raw Google error.
 *
 * The day counter follows Gemini's own quota day (midnight in America/Los_Angeles) and is re-seeded from today's
 * AiRequestLog rows when the server starts or the day changes, so a restart does not reset it.
 */

export const MAX_CONCURRENT = 5;
export const WAIT_MS = 5_000;
const MINUTE_MS = 60_000;

/** Counts the model calls already made since a time (AiRequestLog: one call per row plus one per tool round). */
export interface ModelCallCounter {
	modelCallsSince(since: Date): Promise<number>
}

export type BusyReason = 'rpm' | 'rpd' | 'concurrency';

export class ProjectBusyError extends Error {
	readonly reason: BusyReason;
	readonly retryAfterSeconds: number;
	constructor(reason: BusyReason, retryAfterSeconds: number) {
		super(`Project limit reached (${reason})`);
		this.name = 'ProjectBusyError';
		this.reason = reason;
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

/** Start of the current Gemini quota day (midnight America/Los_Angeles) as a UTC instant. */
export function quotaDayStart(nowMs: number): Date {
	const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit',
		day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
		.formatToParts(new Date(nowMs)).reduce<Record<string, number>>((acc, p) => (p.type === 'literal' ? acc : { ...acc, [p.type]: Number(p.value) }), {});
	const sinceMidnightMs = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + (nowMs % 1000);
	return new Date(nowMs - sinceMidnightMs);
}

export interface ProjectLimits { rpm: number, rpd: number }

/** A place held by one question; `release` must be called once it is done with the model. */
export interface ProjectSlot {
	/** Records one model call; throws ProjectBusyError when the minute or day budget is used up. */
	beforeCall(): void,
	release(): void
}

export class ProjectLimiter {
	private readonly counter?: ModelCallCounter;
	private readonly now: () => number;
	private readonly sleep: (ms: number) => Promise<void>;
	private active = 0;
	private readonly waiting: (() => void)[] = [];
	private readonly minute: number[] = [];     // times of the calls in the last minute
	private day = { start: 0, count: 0, seeded: false };

	constructor(options: { counter?: ModelCallCounter, now?: () => number, sleep?: (ms: number) => Promise<void> } = {}) {
		this.counter = options.counter;
		this.now = options.now ?? Date.now;
		this.sleep = options.sleep ?? (ms => new Promise(res => setTimeout(res, ms)));
	}

	/**
	 * Waits for one of the 5 places (at most 5 s) and checks that the minute and day budgets have room for at least
	 * one call. Throws ProjectBusyError otherwise.
	 */
	async acquire(limits: ProjectLimits): Promise<ProjectSlot> {
		await this.seedDay();
		this.check(limits);
		if (this.active >= MAX_CONCURRENT) {
			// A releasing question hands its place straight to the first waiter, so `active` never goes over the limit.
			let handOver!: () => void;
			const wait = new Promise<void>(res => { handOver = res; });
			this.waiting.push(handOver);
			const timedOut = await Promise.race([wait.then(() => false), this.sleep(WAIT_MS).then(() => true)]);
			if (timedOut) {
				const i = this.waiting.indexOf(handOver);
				if (i >= 0) {
					this.waiting.splice(i, 1);
					throw new ProjectBusyError('concurrency', 5);
				}
				// The place was handed over just as the wait ended: keep it.
			}
		} else {
			this.active++;
		}
		let released = false;
		return {
			beforeCall: () => {
				this.check(limits);
				const t = this.now();
				this.minute.push(t);
				this.day.count++;
			},
			release: () => {
				if (released) return;
				released = true;
				const next = this.waiting.shift();
				if (next) next();          // the place moves to the waiter; `active` stays the same
				else this.active--;
			}
		};
	}

	get inUse(): number {
		return this.active;
	}

	private check(limits: ProjectLimits) {
		const t = this.now();
		this.rollDay(t);
		while (this.minute.length > 0 && t - this.minute[0]! >= MINUTE_MS) this.minute.shift();
		if (this.minute.length >= limits.rpm) {
			throw new ProjectBusyError('rpm', Math.max(1, Math.ceil((this.minute[0]! + MINUTE_MS - t) / 1000)));
		}
		if (this.day.count >= limits.rpd) {
			const next = quotaDayStart(t).getTime() + 26 * 3_600_000;   // past the next midnight, whatever the DST change
			throw new ProjectBusyError('rpd', Math.max(60, Math.ceil((quotaDayStart(next).getTime() - t) / 1000)));
		}
	}

	private rollDay(t: number) {
		const start = quotaDayStart(t).getTime();
		if (start !== this.day.start) this.day = { start, count: 0, seeded: false };
	}

	private async seedDay() {
		const t = this.now();
		this.rollDay(t);
		if (this.day.seeded || !this.counter) return;
		this.day.seeded = true;
		try {
			const used = await this.counter.modelCallsSince(new Date(this.day.start));
			this.day.count = Math.max(this.day.count, used);
		} catch {
			// The log cannot be read: count from zero rather than refuse every question.
		}
	}
}
