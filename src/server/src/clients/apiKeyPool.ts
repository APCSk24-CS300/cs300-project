/** First wait after a key returns HTTP 429. Gemini's free-tier limits are per minute. */
const BASE_COOLDOWN_MS = 60_000;
/** Longest wait. A key that keeps returning 429 (daily quota used up) is tried again at most once an hour. */
const MAX_COOLDOWN_MS = 60 * 60_000;

/** Seconds Google asked us to wait, read from the `RetryInfo.retryDelay` ("32s") it puts in a 429 error body. */
export function retryDelayOf(message: string): number | undefined {
	const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message);
	return m ? Math.max(1, Math.ceil(Number(m[1]))) : undefined;
}

/**
 * The backup keys from the environment: GEMINI_BACKUP_API_KEY_0, _1, _2, ... in number order (gaps are fine),
 * then the older single GEMINI_BACKUP_API_KEY if it is still set. Blank values are skipped.
 */
export function readBackupKeys(env: Record<string, string | undefined>): string[] {
	const numbered = Object.keys(env)
		.map(name => ({ name, n: /^GEMINI_BACKUP_API_KEY_(\d+)$/.exec(name)?.[1] }))
		.filter((e): e is { name: string, n: string } => e.n !== undefined)
		.sort((a, b) => Number(a.n) - Number(b.n))
		.map(e => env[e.name]);
	return [...numbered, env.GEMINI_BACKUP_API_KEY]
		.map(k => k?.trim())
		.filter((k): k is string => !!k);
}

/**
 * The Gemini keys of one client (the main key first, then the backups) and which of them are rate limited.
 * Each client keeps its own pool because Google counts quota per model. Keys are only ever used as values:
 * logs name a key by its position ("key 2 of 4"), never by its text.
 */
export class ApiKeyPool {
	private readonly keys: string[];
	private readonly limitedUntil = new Map<string, number>();
	private readonly strikes = new Map<string, number>();   // 429s in a row, to back off from a key whose daily quota is gone
	private readonly now: () => number;

	constructor(keys: (string | undefined)[], now: () => number = Date.now) {
		this.keys = [...new Set(keys.map(k => k?.trim()).filter((k): k is string => !!k))];
		this.now = now;
	}

	get size(): number {
		return this.keys.length;
	}

	/**
	 * Keys in the order to try them: the ones that are not limited, in configured order (so the main key is used
	 * whenever it can be), then the limited ones, the one that frees up soonest first. Every key is in the list,
	 * so a request still has a chance when all of them are limited.
	 */
	order(): string[] {
		const t = this.now();
		const until = (k: string) => this.limitedUntil.get(k) ?? 0;
		const ready = this.keys.filter(k => until(k) <= t);
		const waiting = this.keys.filter(k => until(k) > t).sort((a, b) => until(a) - until(b));
		return [...ready, ...waiting];
	}

	/** Records a 429. The wait doubles with each 429 in a row (1, 2, 4 ... 60 minutes), or is what Google asked for if longer. */
	markLimited(key: string, retryAfterSeconds?: number): void {
		const strikes = (this.strikes.get(key) ?? 0) + 1;
		this.strikes.set(key, strikes);
		const backoff = Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * 2 ** (strikes - 1));
		const asked = Math.min(MAX_COOLDOWN_MS, (retryAfterSeconds ?? 0) * 1000);
		this.limitedUntil.set(key, this.now() + Math.max(backoff, asked));
	}

	/** Records an answer that was not a 429, so the key is back to normal. */
	markOk(key: string): void {
		this.strikes.delete(key);
		this.limitedUntil.delete(key);
	}

	/** "key 2 of 4", for logs. */
	label(key: string): string {
		return `key ${this.keys.indexOf(key) + 1} of ${this.keys.length}`;
	}
}
