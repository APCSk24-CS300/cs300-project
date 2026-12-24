// Shapes used by the AI prompt endpoint. See specs/002-ai-prompt-endpoint/data-model.md

export type ConversationRole = 'user' | 'assistant';

export interface ConversationTurn {
	role: ConversationRole,
	text: string,
	/** Assistant turns only: the activities shown under that reply, in order, covered by its signature. */
	activityIds?: string[]
}

/** How one confirmed registration went, as the client's registration call reported it. */
export interface RegistrationActionResult {
	activity_id: string,
	title: string,
	outcome: 'confirmed' | 'pending_approval' | 'waitlisted' | 'failed',
	reason?: string               // the registration API's message when outcome is "failed"
}

/** Sent with the next question after the student confirms a proposal, so the model can follow up. */
export interface ActionResult {
	kind: 'registration',
	results: RegistrationActionResult[]
}

export interface PromptRequest {
	message: string,
	history: ConversationTurn[],  // oldest first; empty means a new conversation
	actionResult?: ActionResult
}

export interface PromptResult {
	reply: string,
	blocked: boolean              // true when the fixed safety refusal was returned
}

export const PROMPT_LIMITS = {
	maxMessageLength: 2000,
	maxHistoryTurns: 20,
	maxActionResults: 5,
	maxActionText: 200
} as const;
