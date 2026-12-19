import { createHash, randomUUID } from 'node:crypto';
import { LLMError } from '../../clients/LLMClient.ts';
import type { LLMClient } from '../../clients/LLMClient.ts';
import type { KnowledgeStore } from '../../repositories/AiKnowledgeRepository.ts';
import type { AIIdentity } from '../../types/AIIdentity.ts';
import { primaryRole } from '../../helper/primaryRole.ts';
import type { AISettings, AISettingsSnapshot } from '../settings/AISettings.ts';
import type { UsageEntry, UsageLogger } from '../logging/UsageLogger.ts';
import { MATCH_THRESHOLD, MAX_CHUNKS, type Retriever } from '../retrieval/Retriever.ts';
import { parseSectionSourceId, type PolicySectionRow } from '../knowledge/policyDocuments.ts';
import { SECTION_PROMPT_VERSION, SECTION_SYSTEM_PROMPT, sectionUserTurn } from '../prompt/sectionPrompt.ts';
import { plainReason } from '../prompt/escapeTags.ts';

export const MAX_SUGGESTIONS = 3;
export const HIGH_CONFIDENCE = 0.25;
const MAX_REASON = 300;
const QUOTA_RETRY_SECONDS = 30;
const CACHE_TTL_MS = 10 * 60_000;
const CATALOG_TTL_MS = 10 * 60_000;
export const SUGGESTION_NOTICE = 'Suggestions only. Check the section against the policy before you save; Student Affairs confirms it.';

export type Confidence = 'high' | 'medium' | 'low';

export interface SectionSuggestion {
	policyKey: string,
	sectionKey: string,
	category: number,
	title: string,
	reason: string,
	distance: number,
	confidence: Confidence
}

export interface SuggestInput {
	title?: string | null,
	description: string
}

export type SuggestOutcome =
	| { kind: 'ok', requestId: string, status: 'ok' | 'no_match' | 'index_not_ready', grounded: boolean, suggestions: SectionSuggestion[], notice: string }
	| { kind: 'unavailable', requestId: string, retryAfterSeconds?: number }
	| { kind: 'quota', requestId: string, retryAfterSeconds: number };

export interface SectionSuggesterDeps {
	llm: LLMClient,
	retriever: Retriever,
	store: KnowledgeStore,          // section titles and categories (ai_training_section_v)
	settings: AISettings,
	logger: UsageLogger,
	now?: () => number,
	newRequestId?: () => string
}

export function confidenceOf(distance: number): Confidence {
	return distance <= HIGH_CONFIDENCE ? 'high' : distance <= MATCH_THRESHOLD ? 'medium' : 'low';
}

/** Reads `{"suggestions":[{"section_key","reason"}]}`, tolerating a ```json fence. Anything else is an empty list. */
export function parseModelSuggestions(text: string): { sectionKey: string, reason: string }[] {
	const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
	try {
		const json = JSON.parse(body);
		const list = Array.isArray(json?.suggestions) ? json.suggestions : [];
		return list.filter((x: any) => x && typeof x.section_key === 'string')
			.map((x: any) => ({ sectionKey: x.section_key.trim(), reason: typeof x.reason === 'string' ? x.reason : '' }));
	} catch {
		return [];
	}
}

function fallbackReason(row: PolicySectionRow): string {
	const first = row.summary.split(/(?<=[.!?])\s/)[0] ?? row.summary;
	return plainReason(`Closest policy text: ${first}`, MAX_REASON);
}

/**
 * Suggests the training policy sections that fit an activity description (specs/010 FR-002 to FR-007): retrieval over the
 * policy index, then the model re-ranks only the retrieved candidates and explains them. The model is untrusted (design P1):
 * a key it invents is dropped, reasons are cut to plain text, and if the model fails the retrieval order is returned with
 * server-written reasons. Never throws; writes one AiRequestLog row per call, never the description.
 */
export class SectionSuggester {
	private readonly deps: Required<SectionSuggesterDeps>;
	private readonly cache = new Map<string, { at: number, value: Extract<SuggestOutcome, { kind: 'ok' }> }>();
	private catalog: { at: number, rows: Map<string, PolicySectionRow> } | null = null;

	constructor(deps: SectionSuggesterDeps) {
		this.deps = { now: Date.now, newRequestId: randomUUID, ...deps };
	}

	async suggest(identity: AIIdentity, input: SuggestInput): Promise<SuggestOutcome> {
		const { llm, retriever, settings, logger, now, newRequestId } = this.deps;
		const startedAt = now();
		const requestId = newRequestId();
		const base: Omit<UsageEntry, 'outcome' | 'latencyMs'> = {
			requestId, userId: identity.userId, role: primaryRole(identity), facultyId: identity.facultyId, topic: 'score_mapping',
			promptVersion: SECTION_PROMPT_VERSION, inputTokens: 0, outputTokens: 0, classifierTokens: 0, embeddingTokens: 0, units: 0,
			toolRounds: 0, sourceCount: 0
		};
		const log = (outcome: UsageEntry['outcome'], extra: Partial<UsageEntry>, snap?: AISettingsSnapshot) =>
			logger.log({ ...base, ...extra, outcome, latencyMs: Math.max(0, now() - startedAt) }, snap);

		let snap: AISettingsSnapshot;
		try {
			snap = await settings.snapshot();
		} catch {
			this.fail(identity.userId, 'settings_unavailable');
			await log('error', { blockReason: 'settings_unavailable' });
			return { kind: 'unavailable', requestId };
		}
		if (!snap.enabled) {
			await log('disabled', { blockReason: 'ai_disabled' }, snap);
			return { kind: 'unavailable', requestId };
		}

		const title = input.title?.trim() || null;
		const description = input.description.trim();
		const cacheKey = createHash('sha256').update(`${title ?? ''}\n${description}`).digest('hex');
		const hit = this.cache.get(cacheKey);
		if (hit && now() - hit.at < CACHE_TTL_MS) {
			await log('answered', { blockReason: 'cache_hit', sourceCount: hit.value.suggestions.length }, snap);
			return { ...hit.value, requestId };
		}

		// 1. Retrieval. Quota on the embedding call is the only 429 the manager sees; it has nothing to fall back on.
		const retrievalStartedAt = now();
		let hits;
		let embeddingTokens = 0;
		try {
			const out = await retriever.search({ text: title ? `${title}\n${description}` : description, sourceTypes: ['scoring_policy'],
				audiences: ['public', 'manager'], limit: MAX_CHUNKS });
			hits = out.hits;
			embeddingTokens = out.embeddingTokens;
		} catch (err) {
			const kind = err instanceof LLMError ? err.kind : 'unavailable';
			this.fail(identity.userId, `retrieval_${kind}`);
			if (kind === 'quota') {
				const retry = (err as LLMError).retryAfterSeconds ?? QUOTA_RETRY_SECONDS;
				await log('busy', { blockReason: 'embedding_quota', units: snap.minUnits }, snap);
				return { kind: 'quota', requestId, retryAfterSeconds: retry };
			}
			await log('error', { blockReason: `retrieval_${kind}` }, snap);
			return { kind: 'unavailable', requestId, retryAfterSeconds: kind === 'timeout' || kind === 'unavailable' ? QUOTA_RETRY_SECONDS : undefined };
		}
		const retrievalMs = Math.max(0, now() - retrievalStartedAt);
		base.embeddingTokens = embeddingTokens;

		// 2. Candidates: one per section (closest chunk), known to the policy view.
		let sections: Map<string, PolicySectionRow>;
		try {
			sections = await this.sections();
		} catch {
			this.fail(identity.userId, 'catalog_unavailable');
			await log('error', { blockReason: 'catalog_unavailable', retrievalMs, units: embeddingTokens }, snap);
			return { kind: 'unavailable', requestId };
		}
		const best = new Map<string, { row: PolicySectionRow, distance: number, content: string }>();
		for (const h of hits) {
			const row = sections.get(h.sourceId);
			if (!row || !parseSectionSourceId(h.sourceId)) continue;
			const seen = best.get(h.sourceId);
			if (!seen || h.distance < seen.distance) best.set(h.sourceId, { row, distance: h.distance, content: h.content });
		}
		const candidates = [...best.values()].sort((a, b) => a.distance - b.distance);
		if (candidates.length === 0) {
			const indexed = hits.length > 0 || (await retriever.indexedCount('scoring_policy').catch(() => 0)) > 0;
			const value = { kind: 'ok' as const, requestId, status: indexed ? 'no_match' as const : 'index_not_ready' as const, grounded: false,
				suggestions: [], notice: SUGGESTION_NOTICE };
			await log('answered', { blockReason: indexed ? 'no_candidates' : 'index_empty', retrievalMs, units: embeddingTokens }, snap);
			return value;
		}

		// 3. The model re-ranks and explains, choosing only among candidates. Any failure keeps the retrieval order.
		const llmStartedAt = now();
		let picks: { sectionKey: string, reason: string }[] = [];
		let inputTokens = 0, outputTokens = 0, model: string | null = null, llmFailure: string | null = null;
		try {
			const result = await llm.generate(
				[{ role: 'user', text: sectionUserTurn(title, description, candidates.map(c => ({ sectionKey: c.row.section_key, title: c.row.title, content: c.content }))) }],
				SECTION_SYSTEM_PROMPT, undefined, { json: true });
			inputTokens = result.usage?.inputTokens ?? 0;
			outputTokens = result.usage?.outputTokens ?? 0;
			model = result.model ?? null;
			if (result.blocked) llmFailure = 'provider_safety';
			else picks = parseModelSuggestions(result.text);
			if (!llmFailure && picks.length === 0 && result.text.trim() !== '' && !/"suggestions"\s*:\s*\[\s*\]/.test(result.text)) llmFailure = 'unreadable';
		} catch (err) {
			llmFailure = err instanceof LLMError ? err.kind : 'unavailable';
			this.fail(identity.userId, `rerank_${llmFailure}`);
		}
		const llmLatencyMs = Math.max(0, now() - llmStartedAt);

		const byKey = new Map(candidates.map(c => [c.row.section_key, c]));
		const chosen: SectionSuggestion[] = [];
		const add = (c: { row: PolicySectionRow, distance: number }, reason: string) => {
			if (chosen.some(s => s.sectionKey === c.row.section_key) || chosen.length >= MAX_SUGGESTIONS) return;
			chosen.push({ policyKey: c.row.policy_key, sectionKey: c.row.section_key, category: c.row.category, title: c.row.title,
				reason: reason || fallbackReason(c.row), distance: Math.round(c.distance * 1000) / 1000, confidence: confidenceOf(c.distance) });
		};
		for (const p of picks) {
			const c = byKey.get(p.sectionKey);       // a key the model was not shown is dropped here
			if (c) add(c, plainReason(p.reason, MAX_REASON));
		}
		const grounded = !llmFailure && chosen.length > 0;
		for (const c of candidates) add(c, fallbackReason(c.row));   // fill to 3 from the retrieval order

		const status = chosen.some(s => s.distance <= MATCH_THRESHOLD) ? 'ok' as const : 'no_match' as const;
		const value = { kind: 'ok' as const, requestId, status, grounded, suggestions: chosen, notice: SUGGESTION_NOTICE };
		if (grounded) this.remember(cacheKey, value);
		await log('answered', {
			model, inputTokens, outputTokens, retrievalMs, llmLatencyMs, sourceCount: candidates.length,
			units: inputTokens + outputTokens + embeddingTokens, blockReason: llmFailure ? `rerank_${llmFailure}` : null
		}, snap);
		return value;
	}

	private async sections(): Promise<Map<string, PolicySectionRow>> {
		const t = this.deps.now();
		if (!this.catalog || t - this.catalog.at > CATALOG_TTL_MS) {
			const rows = await this.deps.store.policySections();
			this.catalog = { at: t, rows: new Map(rows.map(r => [`${r.policy_key}:${r.section_key}`, r])) };
		}
		return this.catalog.rows;
	}

	private remember(key: string, value: Extract<SuggestOutcome, { kind: 'ok' }>) {
		this.cache.set(key, { at: this.deps.now(), value });
		while (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!);
	}

	// Never logs the description (002 FR-014).
	private fail(userId: string, kind: string) {
		console.error(`[AI] ${new Date(this.deps.now()).toISOString()} user=${userId} kind=${kind} feature=section_suggestions`);
	}
}
