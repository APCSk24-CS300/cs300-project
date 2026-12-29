// When the assistant is paused for a user (specs/003 FR-020, design 7.5 layer B).
import type { UserQuotaRow } from '../../repositories/AiUserQuotaRepository.ts';

export const FLAGS_TO_PAUSE = 3;
export const FLAG_WINDOW_MS = 3_600_000;        // the 3 flags must fall within 1 hour
export const PAUSE_MS = 24 * 3_600_000;         // the pause lasts 24 hours from the third flag
/** How far back flags can still pause: a pause of 24 h plus the 1-hour window it started in. */
export const FLAG_LOOKBACK_MS = PAUSE_MS + FLAG_WINDOW_MS;

/** Times of the user's flagged requests (AiRequestLog rows blocked as injection or other person's data). */
export interface FlagHistorySource {
	flaggedRequestTimes(userId: string, since: Date): Promise<Date[]>
}

export interface PauseState {
	paused: boolean,
	/** When the user may ask again; null when an administrator switched the assistant off for them (no end). */
	resumesAt: Date | null
}

/**
 * The end of the pause the flags cause, or null when they cause none. Any 3 flags within 1 hour pause the assistant for 24 hours from the third of them; with several such groups the latest end counts.
 * @param {number[]} flagTimes - Times of the user's flagged requests, in milliseconds, in any order.
 * @param {number} nowMs - The current time.
 * @returns {number | null} The end of the pause, or null when it has passed or never started.
 *
 * @example <caption>Usage (flags at 10:00, 10:20 and 10:50; now 12:00 the same day)</caption>
 * flagPauseEnd([t1000, t1020, t1050], t1200);
 *
 * @example <caption>Result</caption>
 * t1050 + 24 h
 */
export function flagPauseEnd(flagTimes: readonly number[], nowMs: number): number | null {
	const times = [...flagTimes].sort((a, b) => a - b);
	let end: number | null = null;
	for (let i = FLAGS_TO_PAUSE - 1; i < times.length; i++) {
		if (times[i] - times[i - FLAGS_TO_PAUSE + 1] <= FLAG_WINDOW_MS) {
			const candidate = times[i] + PAUSE_MS;
			if (end === null || candidate > end) end = candidate;
		}
	}
	return end !== null && end > nowMs ? end : null;
}

/**
 * Whether the assistant is paused for a user now, and until when. An administrator's <code>ai_disabled</code> pauses with no end; otherwise the later of <code>cooldown_until</code> and the end of a flag pause counts. Flags at or before <code>pause_cleared_at</code> are ignored.
 * @param {UserQuotaRow | null} quota - The user's AiUserQuota row, if any.
 * @param {number[]} flagTimes - Times of the user's flagged requests, in milliseconds.
 * @param {number} nowMs - The current time.
 * @returns {PauseState}
 *
 * @example <caption>Result (paused by three flags)</caption>
 * { paused: true, resumesAt: 2026-12-22T03:50:00.000Z }
 */
export function pauseOf(quota: UserQuotaRow | null, flagTimes: readonly number[], nowMs: number): PauseState {
	if (quota?.aiDisabled) return { paused: true, resumesAt: null };
	// An administrator lifted the pause: flags up to that moment no longer count.
	const cleared = quota?.pauseClearedAt ? quota.pauseClearedAt.getTime() : null;
	if (cleared !== null) flagTimes = flagTimes.filter(t => t > cleared);
	const cooldown = quota?.cooldownUntil ? quota.cooldownUntil.getTime() : null;
	const ends = [cooldown !== null && cooldown > nowMs ? cooldown : null, flagPauseEnd(flagTimes, nowMs)]
		.filter((t): t is number => t !== null);
	return ends.length === 0 ? { paused: false, resumesAt: null } : { paused: true, resumesAt: new Date(Math.max(...ends)) };
}
