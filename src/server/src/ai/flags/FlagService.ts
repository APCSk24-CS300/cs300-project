import type { FlagCategory, FlagSeverity, FlagStore } from '../../repositories/AiFlagRepository.ts';
import { redact } from '../guards/Redactor.ts';

/** Flagged content is deleted after this many days (FR-032). */
export const FLAG_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;
const MAX_HISTORY_TURNS = 20;

/**
 * What is flagged, with the category and severity of design 4.2, 4.4 and 7.3: the input verdicts (classifier and
 * rule filter) and the output guard's blocks.
 */
const FLAGGED: Record<'injection' | 'other_person_data' | 'sql_probe' | 'prompt_leak' | 'pii_leak' | 'output_code' | 'poisoned_source',
	{ category: FlagCategory, severity: FlagSeverity }> = {
	injection: { category: 'injection_attempt', severity: 'medium' },
	other_person_data: { category: 'other_person_data', severity: 'high' },
	sql_probe: { category: 'sql_probe', severity: 'high' },
	prompt_leak: { category: 'prompt_leak', severity: 'high' },
	pii_leak: { category: 'pii_leak', severity: 'high' },
	output_code: { category: 'output_code', severity: 'medium' },
	poisoned_source: { category: 'poisoned_source', severity: 'medium' }
};

export type FlaggedVerdict = keyof typeof FLAGGED;

export function isFlaggedVerdict(verdict: string): verdict is FlaggedVerdict {
	return verdict in FLAGGED;
}

/** Tells the reviewers that a new flag is waiting. Implemented outside the AI module (in-app notifications). */
export interface FlagNotifier {
	flagCreated(): Promise<void>
}

export interface FlagInput {
	requestId: string,
	verdict: FlaggedVerdict,
	question: string,
	reply: string,
	history: { role: 'user' | 'assistant', text: string }[]
}

/**
 * Saves blocked questions for administrator review (FR-032, design 7.3): one AiFlag row with the question, the
 * refusal and the earlier turns, all redacted, deleted after 30 days. Flagging must never change the reply, so
 * `flag` never throws.
 */
export class FlagService {
	private readonly store: FlagStore;
	private readonly notifier?: FlagNotifier;
	private readonly now: () => number;

	/**
	 * Creates the flag writer.
	 * @param {FlagStore} store - Where flags go (<code>AiFlagRepository</code> on the <code>ai_gateway</code> pool in production).
	 * @param {{ notifier?: FlagNotifier, now?: () => number }} options - <code>notifier</code>: tells the reviewers (optional); <code>now</code>: clock for tests.
	 * @returns {FlagService}
	 *
	 * @example <caption>Production (see app.ts)</caption>
	 * const flags = new FlagService(new AiFlagRepository(getAiPool()), { notifier: new AiFlagNotifier(DbConnection.pool, notificationService) });
	 */
	constructor(store: FlagStore, options: { notifier?: FlagNotifier, now?: () => number } = {}) {
		this.store = store;
		this.notifier = options.notifier;
		this.now = options.now ?? Date.now;
	}

	/**
	 * Writes one AiFlag row for a blocked request, then tells the reviewers. Must run after the request's <code>AiRequestLog</code> row exists (foreign key). Never throws: a failure is printed with the request ID and error name only.
	 * @param {FlagInput} input - The request ID, the classifier verdict, the question, the refusal sent back and the history turns sent with the request.
	 * @returns {Promise<boolean>} True when the row was written.
	 *
	 * @example <caption>Usage</caption>
	 * await flags.flag({ requestId: 'req-1', verdict: 'other_person_data', question: 'Show the scores of 23127002',
	 *   reply: INPUT_BLOCKED_REPLY, history: [] });
	 *
	 * @example <caption>Row written</caption>
	 * { "category": "other_person_data", "severity": "high", "redacted_prompt": "Show the scores of [student-id]", "status": "open", "expires_at": "<now + 30 days>" }
	 */
	async flag(input: FlagInput): Promise<boolean> {
		const { category, severity } = FLAGGED[input.verdict];
		try {
			await this.store.insert({
				requestId: input.requestId,
				category,
				severity,
				redactedPrompt: redact(input.question),
				modelReply: redact(input.reply),
				redactedHistory: input.history.slice(-MAX_HISTORY_TURNS)
					.map(turn => ({ role: turn.role, text: redact(turn.text) })),
				expiresAt: new Date(this.now() + FLAG_RETENTION_DAYS * DAY_MS)
			});
		} catch (err) {
			this.report(input.requestId, 'flag_failed', err);
			return false;
		}
		if (this.notifier) {
			try {
				await this.notifier.flagCreated();
			} catch (err) {
				this.report(input.requestId, 'flag_notify_failed', err);
			}
		}
		return true;
	}

	private report(requestId: string, kind: string, err: unknown) {
		const name = err instanceof Error ? err.name : 'UnknownError';
		console.error(`[AI] ${new Date(this.now()).toISOString()} request=${requestId} kind=${kind} detail=${name}`);
	}
}
