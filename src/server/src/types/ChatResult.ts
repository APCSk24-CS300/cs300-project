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
 * Built from the rows of the activity tools (never from the model's text), so it always names a real, visible activity.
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
	recommendation?: CardRecommendation,  // recommend_activities: why it was ranked in, shown as a small line under the card
	/** The section the student asked about had no linked activity: this one is an alternative that does not count toward it. */
	not_counting_toward_section?: string
}

/** Why a student's open search ranked an activity in. `section` is the score category (1 to 6) for missing_points. */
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
	proposal?: RegistrationProposal,
	flagged?: boolean,           // true when the question was blocked and saved for review (FR-032)
	sources?: ChatSource[],      // on an answered 200, the passages the answer is based on (FR-034)
	refusal?: ChatRefusal        // on a 429, why the question was not answered
}

/**
 * A passage the answer is based on, from search_policy or search_handbook (FR-034). `label` is readable English,
 * e.g. "Training policy, section 4.1"; the client may show its own translation from the keys.
 */
export type ChatSource =
	| { kind: 'policy', policy_key: string, section_key: string, label: string }
	| { kind: 'handbook', ref: string, label: string };

/** Body data of a 429 that is not the per-minute rate limit. Times are ISO 8601 UTC. */
export type ChatRefusal =
	| { reason: 'paused', resumes_at: string | null }
	| { reason: 'quota', bar: '5h' | 'week', limit: number, used: number, resets_at: string | null };

/** Registrations the model proposed. Nothing is registered: the client asks the student to confirm. */
export interface RegistrationProposal {
	kind: 'registration',
	activities: ActivityCard[]
}
