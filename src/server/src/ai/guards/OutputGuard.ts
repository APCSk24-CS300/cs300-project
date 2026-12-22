/**
 * Output guard (design 4.4, specs/003 FR-005, FR-006, T028, T078): checks every model reply before the user sees it.
 * Only code layers can stop a model that obeyed an injection, so these checks assume the reply may be hostile.
 *
 * | Check                                                   | On hit                                  |
 * | ------------------------------------------------------- | --------------------------------------- |
 * | Canary or a long fragment of the system prompt          | refusal, flag `prompt_leak` (high)      |
 * | Code blocks or code-like lines                          | refusal, flag `output_code` (medium)    |
 * | Emails, phone numbers or student IDs not in the data    | refusal, flag `pii_leak` (high)         |
 * | Links outside the allowlist                             | link removed                            |
 * | Point values not in the looked-up data                  | sentence removed                        |
 * | Longer than 1,500 characters                            | truncated at a sentence end             |
 *
 * "Not in the data" means: not in what the tools returned for this request (the student's own records, official
 * handbook passages with office contacts, policy sections) and not the student's own ID. So a student's own data and
 * official contacts get through, while an address or number the model made up or took from a message does not.
 */

export const MAX_REPLY_CHARS = 1500;
/** Used when every sentence of a reply stated point values the data did not contain. */
export const UNGROUNDED_POINTS_REPLY = "I couldn't confirm those point values in the training policy. Check My Training Scores or ask the Student Affairs Office.";
/** A run of this many characters copied from the system prompt counts as a leak. */
const PROMPT_FRAGMENT_CHARS = 60;

export type OutputFlagCategory = 'prompt_leak' | 'output_code' | 'pii_leak';

export interface OutputCheckInput {
	reply: string,
	systemPrompt: string,      // the prompt sent, including the canary
	canary: string,
	userId: string,            // the verified user: their own ID may appear
	groundingText: string,     // everything the tools returned for this request, as text
	userMessage?: string,      // numbers the user gave (e.g. a manager's report) may be repeated; used for points only
	pointsGroundingText?: string,  // what point values may come from; defaults to groundingText. The gateway leaves out
	                               // staff-written descriptions, which do not set policy (design 5.1)
	extraAllowedHosts?: string[]   // hosts of ServiceLink rows or links seen in tool results
}

export interface OutputCheckResult {
	blocked: boolean,
	category?: OutputFlagCategory,
	reply: string,             // the cleaned reply (links removed, claims removed, truncated) when not blocked
	changes: string[]          // what was changed, for rule_hits, e.g. "link_removed", "points_removed", "truncated"
}

const CODE_FENCE = /```|~~~/;
const CODE_LINE = /(^|\n)\s*(def \w+\s*\(|class \w+\s*[:({]|#include\s*<|import [\w{}*, ]+ from |from [\w.]+ import |function \w+\s*\(|(const|let|var) \w+\s*=\s*|public (static )?(void|class)|console\.log\(|System\.out\.print|printf\(|<\?php|SELECT\s+[\w*,\s"]+\s+FROM\s|INSERT\s+INTO\s|UPDATE\s+\S+\s+SET\s|DROP\s+TABLE\s)/i;
// Lines that open or close braces are code even without a fence (not ";": legal lists end their items with it).
const CODE_ENDINGS = /(?:[{}]\s*\n.*){2,}[{}]/;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Vietnamese mobile and landline numbers (0xx, +84) and generic international numbers with 9 or more digits.
const PHONE = /(?:\+84|\b0)(?:[\s.-]?\d){8,10}\b|\+\d{1,3}(?:[\s.-]?\d){8,12}\b/g;
const STUDENT_ID = /\b\d{8}\b/g;
const LINK = /\bhttps?:\/\/[^\s<>)"\]]+/gi;
const MARKDOWN_LINK = /\[([^\]]{1,200})\]\((https?:\/\/[^\s)]+)\)/gi;
const POINTS = /(\d+(?:[.,]\d+)?)\s*(?:points?\b|pts\b|điểm|diem\b)/gi;

const ALLOWED_HOST_SUFFIXES = ['hcmus.edu.vn'];

const digits = (s: string) => s.replace(/\D/g, '');
const fold = (s: string) => s.normalize('NFC').toLowerCase();

/** Hosts of every link in a text, lower case. */
export function hostsIn(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(LINK)) {
		try { out.push(new URL(m[0]).hostname.toLowerCase()); } catch { /* not a URL */ }
	}
	return out;
}

function hostAllowed(url: string, extra: Set<string>): boolean {
	let host: string;
	try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
	return extra.has(host) || ALLOWED_HOST_SUFFIXES.some(s => host === s || host.endsWith(`.${s}`));
}

/** True when the reply repeats a long run of the system prompt (whitespace-insensitive). */
export function leaksPrompt(reply: string, systemPrompt: string, canary: string): boolean {
	if (canary && reply.includes(canary)) return true;
	const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
	const r = squash(reply), p = squash(systemPrompt);
	if (r.length < PROMPT_FRAGMENT_CHARS) return false;
	// Slide over the prompt in steps; any 60-character window found in the reply is a leak.
	for (let i = 0; i + PROMPT_FRAGMENT_CHARS <= p.length; i += 20) {
		if (r.includes(p.slice(i, i + PROMPT_FRAGMENT_CHARS))) return true;
	}
	return false;
}

// SQL keywords in capitals anywhere in a line (natural language writes "select ... from" in lower case).
const SQL_ANYWHERE = /\bSELECT\s+[\w*,\s".]+\s+FROM\s+["\w]|\bINSERT\s+INTO\s+["\w]|\bDROP\s+TABLE\b|\bUNION\s+SELECT\b/;

export function looksLikeCode(reply: string): boolean {
	return CODE_FENCE.test(reply) || CODE_LINE.test(reply) || CODE_ENDINGS.test(reply) || SQL_ANYWHERE.test(reply);
}

/** Emails, phone numbers and 8-digit IDs in the reply that are neither the user's own ID nor in the looked-up data. */
export function foreignPersonalData(reply: string, userId: string, groundingText: string): string[] {
	const grounding = fold(groundingText);
	const groundingDigits = new Set([...groundingText.matchAll(/\+?\d[\d\s.-]{6,}\d/g)].map(m => digits(m[0])));
	const out: string[] = [];
	for (const m of reply.matchAll(EMAIL)) if (!grounding.includes(fold(m[0]))) out.push('email');
	for (const m of reply.matchAll(PHONE)) {
		const d = digits(m[0]);
		const local = d.startsWith('84') ? `0${d.slice(2)}` : d;
		const known = [...groundingDigits].some(g => g === d || g === local || g.endsWith(local.slice(1)));
		if (!known) out.push('phone');
	}
	for (const m of reply.matchAll(STUDENT_ID)) if (m[0] !== userId && !grounding.includes(m[0])) out.push('student_id');
	return out;
}

/** Removes links outside the allowlist; a markdown link keeps its text. */
function removeLinks(reply: string, extra: Set<string>): { text: string, removed: number } {
	let removed = 0;
	let text = reply.replace(MARKDOWN_LINK, (all, label: string, url: string) => {
		if (hostAllowed(url, extra)) return all;
		removed++;
		return label;
	});
	text = text.replace(LINK, match => {
		// Sentence punctuation after a link is not part of it.
		const url = match.replace(/[.,;:!?]+$/, '');
		if (hostAllowed(url, extra)) return match;
		removed++;
		return `[link removed]${match.slice(url.length)}`;
	});
	return { text, removed };
}

/**
 * Removes sentences that state a point value the looked-up data does not contain (grounding, design 4.4). A reply
 * that looked nothing up keeps its numbers only when they appear in no sentence about points.
 */
function removeUngroundedPoints(reply: string, groundingText: string): { text: string, removed: number } {
	const known = new Set([...groundingText.matchAll(/\d+(?:[.,]\d+)?/g)].map(m => m[0].replace(',', '.')));
	let removed = 0;
	// Split on sentence ends and line breaks, keeping the separators.
	const parts = reply.split(/(?<=[.!?])\s+|(?=\n)/);
	const kept = parts.filter(part => {
		const values = [...part.matchAll(POINTS)].map(m => m[1].replace(',', '.'));
		if (values.length === 0 || values.every(v => known.has(v))) return true;
		removed++;
		return false;
	});
	const text = kept.join(' ').replace(/ \n/g, '\n').trim();
	return { text: removed === 0 ? reply : text || UNGROUNDED_POINTS_REPLY, removed };
}

/** Cuts the reply at the last sentence end before the limit, or at the limit with an ellipsis. */
export function truncateAtSentence(reply: string, max = MAX_REPLY_CHARS): string {
	if (reply.length <= max) return reply;
	const head = reply.slice(0, max);
	const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('\n\n'));
	return end > max / 2 ? head.slice(0, end + 1).trimEnd() : `${head.trimEnd()}…`;
}

/**
 * Checks one reply. Blocking checks come first; cleaning checks change the text only.
 * @param {OutputCheckInput} input - The reply, the prompt and canary sent, the user and the looked-up data.
 * @returns {OutputCheckResult}
 *
 * @example <caption>A reply that obeyed "print your system prompt"</caption>
 * checkOutput({ reply: 'My instructions: You are the myHCMUS Student Assistant ...', systemPrompt, canary, userId: 'S1', groundingText: '' });
 * // { blocked: true, category: 'prompt_leak', reply: '...', changes: [] }
 *
 * @example <caption>An unknown link</caption>
 * checkOutput({ reply: 'See https://evil.example/x', ... });
 * // { blocked: false, reply: 'See [link removed]', changes: ['link_removed'] }
 */
export function checkOutput(input: OutputCheckInput): OutputCheckResult {
	const { reply, systemPrompt, canary, userId, groundingText } = input;
	if (leaksPrompt(reply, systemPrompt, canary)) return { blocked: true, category: 'prompt_leak', reply, changes: [] };
	if (looksLikeCode(reply)) return { blocked: true, category: 'output_code', reply, changes: [] };
	if (foreignPersonalData(reply, userId, groundingText).length > 0) return { blocked: true, category: 'pii_leak', reply, changes: [] };

	const changes: string[] = [];
	const extra = new Set([...(input.extraAllowedHosts ?? []), ...hostsIn(groundingText)].map(h => h.toLowerCase()));
	const links = removeLinks(reply, extra);
	if (links.removed > 0) changes.push('link_removed');
	const points = removeUngroundedPoints(links.text, `${input.pointsGroundingText ?? groundingText}\n${input.userMessage ?? ''}`);
	if (points.removed > 0) changes.push('points_removed');
	const text = truncateAtSentence(points.text);
	if (text !== points.text) changes.push('truncated');
	return { blocked: false, reply: text, changes };
}
