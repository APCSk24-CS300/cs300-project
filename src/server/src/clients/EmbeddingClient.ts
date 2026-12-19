import { ApiError, GoogleGenAI } from '@google/genai';
import { LLMError } from './LLMClient.ts';
import { ApiKeyPool, retryDelayOf } from './apiKeyPool.ts';

export { retryDelayOf };

export interface EmbeddingResult {
	vectors: number[][],   // same order as the input
	tokens: number         // estimated: the Gemini embedding API reports no usage
}

/**
 * Turns text into vectors for retrieval (specs/010 research R1). AI code only knows this interface, so tests use a fake.
 * Implementations throw LLMError (never a raw error); `quota` carries `retryAfterSeconds` when the provider gave one.
 */
export interface EmbeddingClient {
	readonly dimensions: number,
	embedQuery(text: string): Promise<EmbeddingResult>,
	embedDocuments(texts: string[]): Promise<EmbeddingResult>
}

/** The one SDK call this client uses, so tests can replace it without a network. */
export type EmbedFn = (key: string, request: {
	model: string,
	contents: string[],
	config: { taskType: string, outputDimensionality: number, abortSignal?: AbortSignal }
}) => Promise<{ embeddings?: { values?: number[] }[] }>;

export interface GeminiEmbeddingOptions {
	apiKey?: string,
	backupApiKeys?: string[],  // tried in order when the keys before them return 429, like GeminiClient
	backupApiKey?: string,     // older single backup key, tried after backupApiKeys
	model: string,
	dimensions?: number,       // must match AiKnowledgeChunk.embedding vector(768)
	timeoutMs?: number,
	embedFn?: EmbedFn
}

const MAX_BATCH = 100;              // Gemini batchEmbedContents limit per request
const MAX_TEXT_CHARS = 8_000;       // our section texts are far below the model's 2,048-token input limit

/** Rough token estimate (about 4 characters per token) for the usage log, since the API returns no counts. */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

// One SDK client per key, created on first use.
const clients = new Map<string, GoogleGenAI>();
const sdkEmbed: EmbedFn = (key, request) => {
	let ai = clients.get(key);
	if (!ai) {
		ai = new GoogleGenAI({ apiKey: key });
		clients.set(key, ai);
	}
	return ai.models.embedContent(request);
};

/**
 * Gemini embeddings through Google's official SDK (`@google/genai`). Several texts go in one call, which the SDK sends as one
 * `batchEmbedContents` request, so indexing the whole policy costs one request of the free tier (research R2). Errors become
 * LLMError with the status only, never the key or Google's text.
 */
export class GeminiEmbeddingClient implements EmbeddingClient {
	readonly dimensions: number;
	private readonly options: GeminiEmbeddingOptions;
	private readonly keys: ApiKeyPool;

	constructor(options: GeminiEmbeddingOptions) {
		this.options = options;
		this.keys = new ApiKeyPool([options.apiKey, ...(options.backupApiKeys ?? []), options.backupApiKey]);
		this.dimensions = options.dimensions ?? 768;
	}

	async embedQuery(text: string): Promise<EmbeddingResult> {
		const clipped = text.slice(0, MAX_TEXT_CHARS);
		const vectors = await this.call([clipped], 'RETRIEVAL_QUERY');
		return { vectors, tokens: estimateTokens(clipped) };
	}

	async embedDocuments(texts: string[]): Promise<EmbeddingResult> {
		const vectors: number[][] = [];
		let tokens = 0;
		for (let i = 0; i < texts.length; i += MAX_BATCH) {
			const batch = texts.slice(i, i + MAX_BATCH).map(t => t.slice(0, MAX_TEXT_CHARS));
			vectors.push(...await this.call(batch, 'RETRIEVAL_DOCUMENT'));
			tokens += batch.reduce((n, t) => n + estimateTokens(t), 0);
		}
		return { vectors, tokens };
	}

	private async call(contents: string[], taskType: string): Promise<number[][]> {
		const { apiKey, model } = this.options;
		if (!apiKey) throw new LLMError('not_configured', 'GEMINI_API_KEY is not set');
		const embed = this.options.embedFn ?? sdkEmbed;
		const timeoutMs = this.options.timeoutMs ?? 15_000;
		const keys = this.keys.order();
		for (const [i, key] of keys.entries()) {
			try {
				const res = await embed(key, {
					model, contents,
					config: { taskType, outputDimensionality: this.dimensions, abortSignal: AbortSignal.timeout(timeoutMs) }
				});
				const list = res?.embeddings;
				if (!Array.isArray(list) || list.length !== contents.length) {
					throw new LLMError('bad_response', 'Gemini returned the wrong number of embeddings');
				}
				const vectors = list.map(e => this.checked(e?.values));
				this.keys.markOk(key);
				return vectors;
			} catch (err) {
				const mapped = toLLMError(err, timeoutMs);
				if (mapped.kind === 'quota') {
					this.keys.markLimited(key, mapped.retryAfterSeconds);
					if (i < keys.length - 1) continue;   // try the next key
				}
				throw mapped;
			}
		}
		throw new LLMError('unavailable', 'No API key could be used');
	}

	private checked(values: unknown): number[] {
		if (!Array.isArray(values) || values.length !== this.dimensions || !values.every(v => typeof v === 'number' && Number.isFinite(v))) {
			throw new LLMError('bad_response', `Gemini returned an embedding that is not ${this.dimensions} numbers`);
		}
		return values as number[];
	}
}

function toLLMError(err: unknown, timeoutMs: number): LLMError {
	if (err instanceof LLMError) return err;
	if (err instanceof ApiError || (err instanceof Error && typeof (err as { status?: unknown }).status === 'number')) {
		const status = (err as Error & { status: number }).status;
		if (status === 429) return new LLMError('quota', 'Gemini embeddings returned HTTP 429 (free quota used up)', retryDelayOf(err.message));
		if (status >= 500) return new LLMError('unavailable', `Gemini embeddings returned HTTP ${status}`);
		return new LLMError('config', `Gemini embeddings returned HTTP ${status} (check key and model name)`);
	}
	const name = err instanceof Error ? err.name : 'UnknownError';
	if (name === 'AbortError' || name === 'TimeoutError') return new LLMError('timeout', `No embedding within ${timeoutMs} ms`);
	return new LLMError('unavailable', `Embedding call failed (${name})`);
}
