import type { ConversationTurn } from '../types/PromptRequest.ts';

// Why a call to the AI service failed. Every kind becomes a 503 for the client;
// the kind only decides what is logged and whether Retry-After is sent.
export type LLMErrorKind = 'not_configured' | 'unavailable' | 'timeout' | 'quota' | 'config' | 'bad_response';

export class LLMError extends Error {
	kind: LLMErrorKind;
	retryAfterSeconds?: number;   // for 'quota': how long the provider asked us to wait, when it said so

	constructor(kind: LLMErrorKind, message: string, retryAfterSeconds?: number) {
		super(message);
		this.name = 'LLMError';
		this.kind = kind;
		if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
	}
}

/** Optional output settings for one call. `json`: ask the provider for a JSON body (structured answers such as section suggestions). */
export interface GenerateOptions {
	json?: boolean
}

/** Tokens a call used, as reported by the provider. Output includes any "thinking" tokens. */
export interface LLMUsage {
	inputTokens: number,
	outputTokens: number
}

export interface LLMResult {
	text: string,       // the answer ('' when blocked or when the model asks for tools)
	blocked: boolean,   // the AI service refused for safety reasons
	usage?: LLMUsage,   // missing when the provider did not report it
	model?: string,     // the model that answered
	toolCalls?: ToolCall[],  // set when the model asks the server to run lookups instead of answering
	modelTurn?: unknown      // the provider's raw reply turn, replayed with the tool results (opaque)
}

/** A read-only lookup the model may ask for. `parameters` is a JSON schema (provider subset). */
export interface ToolDeclaration {
	name: string,
	description: string,
	parameters: Record<string, unknown>
}

/** One lookup the model asked for. The arguments are untrusted and must be validated. */
export interface ToolCall {
	name: string,
	args: Record<string, unknown>
}

/** One finished tool round: what the model asked for and what the server returned. */
export interface ToolExchange {
	modelTurn?: unknown,
	calls: ToolCall[],
	results: Record<string, unknown>[]   // same order as calls
}

/** Tools offered for this call, and the rounds already done. Without it the model can only answer in text. */
export interface ToolContext {
	declarations: ToolDeclaration[],
	exchanges: ToolExchange[]
}

/**
 * A text-generation service. AIService only knows this interface, so the provider
 * (Gemini today) can be swapped, and tests can use a fake.
 *
 * `turns` is the whole conversation, oldest first, ending with the newest student message.
 * Implementations must throw an LLMError (never a raw error) when the call fails, must give
 * up after a timeout, and must never put the API key or provider error text in the error message.
 *
 * With `tools`, the model may answer with `toolCalls` instead of text. The caller runs them and calls
 * `generate` again with one more exchange. The model never runs anything itself.
 */
export interface LLMClient {
	generate(turns: ConversationTurn[], systemInstruction: string, tools?: ToolContext, options?: GenerateOptions): Promise<LLMResult>;
}
