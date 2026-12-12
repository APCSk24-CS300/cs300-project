// Input and output of the AI module's AIGateway.chat (specs/003-ai-assistant-safety).
import type { PromptRequest } from './PromptRequest.ts';

/** Every way a question can end. Stored in AiRequestLog.outcome. */
export type AIOutcome =
	| 'answered' | 'refused_off_topic' | 'blocked_input' | 'blocked_output'
	| 'quota_exceeded' | 'budget_exceeded' | 'disabled' | 'busy'
	| 'cooldown' | 'notice_required' | 'error';

export type ChatRequest = PromptRequest;

/**
 * An activity the reply talks about, shown as a card with View and Register under the answer.
 * Built from search_activities or recommend_activities rows (never from the model's text), so it always names a real, visible activity.
 * Times are ISO 8601 (UTC); the client shows them in Vietnam time.
 */
export interface ActivityCard {
	activity_id: string,
	title: string,
	category: string,
	organization: string,
	seats_left: number | null,
	registration_closes_at: string | null,
	starts_at: string | null,
	location: string | null,
	sessions: { starts_at: string, ends_at: string }[],  // ISO; the client uses them to stop ticking two that overlap
	recommendation?: CardRecommendation   // recommend_activities only: why it was picked, shown as a small line under the card
}

/** Why recommend_activities picked an activity. `section` is the score category (1 to 6) for missing_points. */
export type RecommendationReason =
	| { kind: 'missing_points', section: number }
	| { kind: 'preference' }
	| { kind: 'suggestion' };

/** The reason plus its English line, e.g. "Based on your missing points in Section 2"; the client shows its own translation. */
export type CardRecommendation = RecommendationReason & { text: string };

/** What AIGateway.chat returns. The controller turns it into a ServiceResponse. */
export interface ChatResult {
	statusCode: number,
	requestId: string,
	outcome: AIOutcome,
	reply?: string,              // present on 200
	blocked: boolean,            // true when reply is one of the fixed refusal or unavailable texts
	message?: string,            // error message for non-200 results
	retryAfterSeconds?: number,
	activities?: ActivityCard[], // on an answered 200, the activities to show as cards
	proposal?: RegistrationProposal
}

/** Registrations the model proposed. Nothing is registered: the client asks the student to confirm. */
export interface RegistrationProposal {
	kind: 'registration',
	activities: ActivityCard[]
}
