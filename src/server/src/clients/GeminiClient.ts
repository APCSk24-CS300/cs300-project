import { LLMError } from './LLMClient.ts';
import { providerErrorCodes } from './providerError.ts';
import { ApiKeyPool, retryDelayOf } from './apiKeyPool.ts';
import type { GenerateOptions, LLMClient, LLMResult, LLMUsage, ToolCall, ToolContext } from './LLMClient.ts';
import type { ConversationTurn } from '../types/PromptRequest.ts';

export interface GeminiOptions {
	apiKey?: string,
	backupApiKeys?: string[],   // tried in order when the keys before them return HTTP 429 (rate limit or quota)
	backupApiKey?: string,      // older single backup key, tried after backupApiKeys
	model: string,
	timeoutMs: number,
	fetchFn?: typeof fetch      // replaced by a stub in tests
}

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_OUTPUT_TOKENS = 1024;
const RETRY_BODY_TIMEOUT_MS = 2_000;   // longest wait for a 429 body, so a stalled body cannot hold up the next key

/**
 * The retryDelay from a 429 body, read within `ms`. send()'s timer stops once the headers arrive, so this read
 * gets its own limit. A body that is too slow or fails to read just means no retryDelay; a stalled one is cancelled.
 * The body is read directly (nothing else reads a 429 body), so the reader we hold is the one we cancel.
 */
async function retryDelayWithin(res: Response, ms: number): Promise<number | undefined> {
	const reader = res.body?.getReader();
	if (!reader) return undefined;
	const decoder = new TextDecoder();
	let text = '';
	const readAll = (async () => {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			text += decoder.decode(value, { stream: true });
		}
	})().catch(() => '');
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tooSlow = new Promise<undefined>(resolve => {
		timer = setTimeout(() => resolve(undefined), ms);
	});
	try {
		const read = await Promise.race([readAll, tooSlow]);
		if (read === undefined) {
			void reader.cancel().catch(() => {});   // ends the pending read, so readAll settles too; not awaited so it cannot hang
			return undefined;
		}
		return retryDelayOf(read);
	} finally {
		clearTimeout(timer);
	}
}

// One generateContent request with a timeout. Network errors become LLMError; HTTP errors are left to the caller.
async function send(doFetch: typeof fetch, url: string, body: unknown, key: string, timeoutMs: number): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await doFetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
			body: JSON.stringify(body),
			signal: controller.signal
		});
	} catch (err) {
		const name = err instanceof Error ? err.name : 'UnknownError';
		if (name === 'AbortError' || name === 'TimeoutError') {
			throw new LLMError('timeout', `No answer within ${timeoutMs} ms`);
		}
		throw new LLMError('unavailable', `Network error (${name})`);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Calls Google's Gemini REST API (generateContent). The only class that knows Gemini's
 * URL, JSON shapes and HTTP codes. Error messages contain only status codes and error
 * names, never the API key or Google's error text.
 */
export class GeminiClient implements LLMClient {
	private readonly options: GeminiOptions;
	private readonly keys: ApiKeyPool;   // after a 429, a key waits and the next one is tried first

	constructor(options: GeminiOptions) {
		this.options = options;
		this.keys = new ApiKeyPool([options.apiKey, ...(options.backupApiKeys ?? []), options.backupApiKey]);
	}

	async generate(turns: ConversationTurn[], systemInstruction: string, tools?: ToolContext, options?: GenerateOptions): Promise<LLMResult> {
		const { apiKey, model, timeoutMs } = this.options;
		if (!apiKey) {
			throw new LLMError('not_configured', 'GEMINI_API_KEY is not set');
		}
		const doFetch = this.options.fetchFn ?? fetch;

		const contents: unknown[] = turns.map(t => ({
			role: t.role === 'assistant' ? 'model' : 'user',
			parts: [{ text: t.text }]
		}));
		// Earlier tool rounds: the model's request (replayed as received, so 2.5 thought signatures
		// survive), then our results as functionResponse parts.
		for (const ex of tools?.exchanges ?? []) {
			contents.push(ex.modelTurn ?? { role: 'model', parts: ex.calls.map(c => ({ functionCall: { name: c.name, args: c.args } })) });
			contents.push({
				role: 'user',
				parts: ex.calls.map((c, i) => ({ functionResponse: { name: c.name, response: ex.results[i] ?? {} } }))
			});
		}
		const body: Record<string, unknown> = {
			systemInstruction: { parts: [{ text: systemInstruction }] },
			contents,
			generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, ...(options?.json ? { responseMimeType: 'application/json' } : {}) }
		};
		if (tools && tools.declarations.length > 0) {
			body.tools = [{ functionDeclarations: tools.declarations }];
		}

		const keys = this.keys.order();
		const url = `${BASE_URL}/${encodeURIComponent(model)}:generateContent`;
		let res!: Response;
		let retryAfter: number | undefined;
		for (const [i, key] of keys.entries()) {
			res = await send(doFetch, url, body, key, timeoutMs);
			if (res.status !== 429) {
				this.keys.markOk(key);
				break;
			}
			retryAfter = await retryDelayWithin(res, Math.min(RETRY_BODY_TIMEOUT_MS, timeoutMs));
			this.keys.markLimited(key, retryAfter);
			if (i < keys.length - 1) console.error(`[AI] ${new Date().toISOString()} kind=quota detail=HTTP 429 on ${this.keys.label(key)}, trying the next API key`);
		}

		if (res.status === 429) {
			throw new LLMError('quota', `Gemini returned HTTP 429 on all ${keys.length} API key(s) (free quota used up)`, retryAfter);
		}
		if (res.status >= 500) {
			throw new LLMError('unavailable', `Gemini returned HTTP ${res.status}`);
		}
		if (!res.ok) {
			// 400/401/403/404: bad key or model name. Our configuration problem, not the student's.
			throw new LLMError('config', `Gemini returned HTTP ${res.status}${await providerErrorCodes(res)} (check key and model name)`);
		}

		let json: any;
		try {
			json = await res.json();
		} catch {
			throw new LLMError('bad_response', 'Gemini returned a body that is not JSON');
		}

		const usage = readUsage(json?.usageMetadata);
		if (json?.promptFeedback?.blockReason) {
			return { text: '', blocked: true, usage, model };
		}
		const candidate = json?.candidates?.[0];
		const parts: unknown = candidate?.content?.parts;
		const toolCalls: ToolCall[] = Array.isArray(parts)
			? parts.filter((p: any) => p?.functionCall && typeof p.functionCall.name === 'string')
				.map((p: any) => ({
					name: p.functionCall.name,
					args: p.functionCall.args && typeof p.functionCall.args === 'object' ? p.functionCall.args : {}
				}))
			: [];
		if (toolCalls.length > 0) {
			return { text: '', blocked: false, usage, model, toolCalls, modelTurn: candidate.content };
		}
		const text = Array.isArray(parts)
			? parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('').trim()
			: '';
		if (text.length === 0) {
			if (candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT') {
				return { text: '', blocked: true, usage, model };
			}
			throw new LLMError('bad_response', 'Gemini returned no text');
		}
		return { text, blocked: false, usage, model };
	}
}

// Gemini's usageMetadata. 2.5 models report thinking separately (thoughtsTokenCount);
// it is billed as output, so it counts as output here.
function readUsage(meta: any): LLMUsage | undefined {
	if (!meta || typeof meta !== 'object') return undefined;
	const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
	return {
		inputTokens: n(meta.promptTokenCount),
		outputTokens: n(meta.candidatesTokenCount) + n(meta.thoughtsTokenCount)
	};
}
