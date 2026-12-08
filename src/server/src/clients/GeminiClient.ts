import { LLMError } from './LLMClient.ts';
import { providerErrorCodes } from './providerError.ts';
import type { LLMClient, LLMResult, LLMUsage, ToolCall, ToolContext } from './LLMClient.ts';
import type { ConversationTurn } from '../types/PromptRequest.ts';

export interface GeminiOptions {
	apiKey?: string,
	backupApiKey?: string,      // used when the main key returns HTTP 429 (rate limit or quota)
	model: string,
	timeoutMs: number,
	baseUrl?: string,           // Gemini REST base (default Google's v1beta); a relay when the host's region is refused (#151)
	relaySecret?: string,       // sent as x-relay-secret, so only this backend can use the relay
	fetchFn?: typeof fetch      // replaced by a stub in tests
}

export const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_OUTPUT_TOKENS = 1024;
const MAIN_KEY_COOLDOWN_MS = 60_000;

/** Request headers for a Gemini call: the key, and the relay secret when calls go through a relay. */
export function geminiHeaders(key: string, relaySecret?: string): Record<string, string> {
	return { 'Content-Type': 'application/json', 'x-goog-api-key': key, ...(relaySecret ? { 'x-relay-secret': relaySecret } : {}) };
}

/** The Gemini REST base without a trailing slash. */
export function geminiBaseUrl(baseUrl?: string): string {
	return (baseUrl?.trim() || GEMINI_DEFAULT_BASE_URL).replace(/\/+$/, '');
}

// One generateContent request with a timeout. Network errors become LLMError; HTTP errors are left to the caller.
async function send(doFetch: typeof fetch, url: string, body: unknown, key: string, timeoutMs: number, relaySecret?: string): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await doFetch(url, {
			method: 'POST',
			headers: geminiHeaders(key, relaySecret),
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
	private mainLimitedUntil = 0;   // after a 429 on the main key, try the backup key first for a while

	constructor(options: GeminiOptions) {
		this.options = options;
	}

	async generate(turns: ConversationTurn[], systemInstruction: string, tools?: ToolContext): Promise<LLMResult> {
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
			generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS }
		};
		if (tools && tools.declarations.length > 0) {
			body.tools = [{ functionDeclarations: tools.declarations }];
		}

		const backup = this.options.backupApiKey;
		const keys = !backup ? [apiKey]
			: Date.now() < this.mainLimitedUntil ? [backup, apiKey] : [apiKey, backup];
		const url = `${geminiBaseUrl(this.options.baseUrl)}/models/${encodeURIComponent(model)}:generateContent`;
		let res!: Response;
		for (const [i, key] of keys.entries()) {
			res = await send(doFetch, url, body, key, timeoutMs, this.options.relaySecret);
			if (res.status !== 429) break;
			if (key === apiKey) this.mainLimitedUntil = Date.now() + MAIN_KEY_COOLDOWN_MS;
			if (i < keys.length - 1) console.error(`[AI] ${new Date().toISOString()} kind=quota detail=HTTP 429, trying the other API key`);
		}

		if (res.status === 429) {
			throw new LLMError('quota', 'Gemini returned HTTP 429 (free quota used up)');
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
