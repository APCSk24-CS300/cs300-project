import { createHash } from 'node:crypto';
import type { ChatRequest, ChatResult } from '../../types/ChatResult.ts';

/** Design 7.5 layer B: the same question within 2 minutes is answered from the cache, without units or a model call. */
export const REPEAT_TTL_MS = 2 * 60_000;
const MAX_ENTRIES = 1000;

/**
 * Tools whose answers may be repeated: they read official documents only. Anything that reads the student's own
 * records or the activity list (seats, registrations, points) can be stale a minute later, so it is never cached.
 */
// Lookups of official, non-personal content only. Anything about the student (registrations, score, schedule, requests)
// or about activities (seats change) is never replayed.
const CACHEABLE_TOOLS = new Set(['search_policy', 'search_handbook', 'get_policy_section', 'find_university_service', 'list_activity_categories']);

/**
 * Repeat cache (T036). The key is the user, the exact message and the history, so a reply is never replayed to
 * another user or in another conversation. Only plain answers are stored: no activity cards, no registration
 * proposal, no registration results, and no lookups of personal or live data.
 */
export class RepeatCache {
	private readonly entries = new Map<string, { at: number, result: ChatResult }>();
	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	static key(userId: string, request: ChatRequest): string {
		const history = request.history.map(t => [t.role, t.text]);
		return createHash('sha256').update(JSON.stringify([userId, request.message.trim(), history])).digest('hex');
	}

	/**
	 * True when this answer may be replayed to the same user for the same question: an answer that looked nothing up
	 * (no tools) or only searched the policy or handbook. Anything that read the user's own records, showed activities,
	 * proposed registrations or summarised registration results could be stale, so it is never cached.
	 */
	static cacheable(request: ChatRequest, result: ChatResult, toolNames: string[]): boolean {
		// A follow-up about activities shown earlier depends on their current seats and status: never replayed.
		if (request.history.some(t => t.activityIds && t.activityIds.length > 0)) return false;
		return result.statusCode === 200 && result.outcome === 'answered' && !result.blocked
			&& !request.actionResult && !result.activities?.length && !result.proposal
			&& toolNames.every(name => CACHEABLE_TOOLS.has(name));
	}

	get(key: string): ChatResult | null {
		const entry = this.entries.get(key);
		if (!entry) return null;
		if (this.now() - entry.at >= REPEAT_TTL_MS) {
			this.entries.delete(key);
			return null;
		}
		return entry.result;
	}

	set(key: string, result: ChatResult): void {
		this.entries.delete(key);
		this.entries.set(key, { at: this.now(), result });
		const cutoff = this.now() - REPEAT_TTL_MS;
		for (const [k, e] of this.entries) {
			if (this.entries.size <= MAX_ENTRIES && e.at > cutoff) break;
			this.entries.delete(k);
		}
	}

	get size(): number {
		return this.entries.size;
	}
}
