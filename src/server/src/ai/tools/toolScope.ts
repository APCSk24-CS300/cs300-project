import type { Classification } from '../guards/TopicClassifier.ts';

/**
 * Which tools to offer the model for one question, from the classifier's topic (token trim, specs/003 design 6.2).
 * Every model call resends the system prompt and every tool declaration, so offering 17 tools for "hello" or for a
 * handbook question costs about 2,000 tokens per call for nothing. This only narrows what the model is offered: the
 * registry still checks the role and the arguments of any call, whatever was offered.
 *
 * Safe fallback: the full set (null) when there is no classification, the winning topic is not clear enough, or the
 * topic is not in the map. A follow-up about activities shown earlier always gets the activity tools.
 */

const ACTIVITY = ['search_activities', 'recommend_activities', 'find_activities_by_section', 'get_activity', 'check_registration',
	'list_activity_categories', 'propose_registrations'];
const REGISTRATIONS = ['get_my_registrations', 'get_my_schedule'];
const SCORE = ['get_my_training_score', 'get_my_score_by_section'];
const POLICY = ['search_policy', 'get_policy_section'];
const HANDBOOK = ['search_handbook', 'find_university_service'];
const MANAGER = ['get_my_managed_activities', 'suggest_score_criterion', 'get_hosting_rules', 'get_allowed_venues', 'search_policy',
	'search_activities', 'get_activity', 'list_activity_categories'];

const BY_TOPIC: Record<string, readonly string[]> = {
	activities: [...ACTIVITY, ...REGISTRATIONS, 'get_policy_section'],
	registration: [...ACTIVITY, ...REGISTRATIONS],
	attendance: ['get_my_participation_history', ...REGISTRATIONS, ...HANDBOOK],
	training_points: [...SCORE, ...POLICY, 'find_activities_by_section', 'recommend_activities', 'get_activity', 'propose_registrations',
		'get_my_participation_history'],
	appeals: ['get_my_requests', ...SCORE, ...POLICY, ...HANDBOOK, 'get_my_participation_history'],
	procedures: [...HANDBOOK, ...POLICY, 'get_my_requests'],
	account_help: [...HANDBOOK],
	greeting: [],
	event_planning: MANAGER,
	hosting_rules: MANAGER,
	venues: MANAGER,
	score_mapping: MANAGER
};

/** The winning topic must be at least this likely before the offer is narrowed. */
export const TOPIC_CONFIDENCE = 0.6;
/** A runner-up topic this likely adds its tools too (a question can be about points and activities at once). */
export const SECOND_TOPIC = 0.2;

/**
 * The names of the tools to offer, or null for every tool the role may use.
 * @param c - The classification, or undefined when the classifier is off or failed.
 * @param previousActivities - True when the question carries the activities shown under the previous reply.
 */
export function toolsForTopic(c: Classification | undefined, previousActivities: boolean): Set<string> | null {
	if (!c || !c.probabilities) return null;
	const ranked = Object.entries(c.probabilities).filter(([, p]) => typeof p === 'number').sort((a, b) => b[1] - a[1]);
	const [top, second] = ranked;
	if (!top || top[0] !== c.topic || top[1] < TOPIC_CONFIDENCE || !(top[0] in BY_TOPIC)) return null;
	const names = new Set(BY_TOPIC[top[0]]);
	if (second && second[1] >= SECOND_TOPIC) {
		if (!(second[0] in BY_TOPIC)) return null;
		for (const n of BY_TOPIC[second[0]]!) names.add(n);
	}
	if (previousActivities) for (const n of ACTIVITY) names.add(n);
	return names;
}
