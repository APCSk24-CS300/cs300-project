import { dayKeyOf, daysBetween, startOfWeek } from '@/features/calendar/lib/dates';
import type { DiscoverySummary } from '../types';

export type MyRegistration = 'confirmed' | 'waitlisted' | 'pending_approval';

/** What the card components see. Only the mapper reads the API fields. */
export interface ActivityCardModel {
	id: string;
	title: string;
	organizer: string;
	term: string;
	category: string;
	/** Published Base projection, not earned points. Null/absent does not establish no-Base. */
	publishedScore?: DiscoverySummary['score'];
	start: Date | null;
	end: Date | null;
	location: string | null;
	sessionCount: number;
	hasMandatorySessions: boolean;
	/** null = no seat limit */
	capacity: number | null;
	registeredCount: number;
	registrationOpen: boolean;
	/** The activity is full and takes a waiting list. */
	waitlistOpen: boolean;
	/** Following can no longer be started (registration has closed). */
	followLocked: boolean;
	myRegistration: MyRegistration | null;
	isRegistered: boolean;
	isFollowing: boolean;
	/** False for viewers who are not students. */
	canFollow: boolean;
}

const date = (value: string | null) => (value ? new Date(value) : null);
const isMine = (status: string | undefined): status is MyRegistration => status === 'confirmed' || status === 'waitlisted' || status === 'pending_approval';

export function toActivityCardModel(summary: DiscoverySummary): ActivityCardModel {
	const status = summary.myRegistration?.status;
	const myRegistration = isMine(status) ? status : null;
	return {
		id: summary.id,
		title: summary.title,
		organizer: summary.organization,
		term: summary.semester?.name ?? '',
		category: summary.category ?? '',
		publishedScore: summary.score ?? null,
		start: date(summary.startsAt),
		end: date(summary.endsAt),
		location: summary.location,
		sessionCount: summary.sessionCount,
		hasMandatorySessions: summary.hasMandatorySessions === true,
		// Typed as a number in the contract, but the server sends null for "no limit".
		capacity: summary.capacity ?? null,
		registeredCount: summary.confirmedCount,
		registrationOpen: summary.registrationState === 'open',
		waitlistOpen: summary.registrationState === 'full' && summary.waitlistEnabled,
		followLocked: summary.registrationState === 'closed' && summary.isFollowed !== true,
		myRegistration,
		isRegistered: myRegistration !== null,
		isFollowing: summary.isFollowed === true,
		canFollow: summary.isFollowed !== null && summary.isFollowed !== undefined,
	};
}

export type ActivityStatusKey = 'past' | 'registered' | 'waitlisted' | 'pending_approval' | 'full' | 'few' | 'open' | 'closed';

/** "Few places" is at most this many places, or this share of the capacity, whichever is larger. */
export const FEW_PLACES_MIN = 3;
export const FEW_PLACES_SHARE = 0.1;

export const placesLeft = (model: Pick<ActivityCardModel, 'capacity' | 'registeredCount'>) =>
	model.capacity === null ? null : Math.max(0, model.capacity - model.registeredCount);

export function isPast(model: Pick<ActivityCardModel, 'start' | 'end'>, now: Date): boolean {
	const last = model.end ?? model.start;
	return last !== null && last.getTime() < now.getTime();
}

/** The first match wins. Following is not a status. */
export function deriveActivityStatus(model: ActivityCardModel, now: Date): ActivityStatusKey {
	if (isPast(model, now)) return 'past';
	if (model.myRegistration === 'confirmed') return 'registered';
	if (model.myRegistration) return model.myRegistration;
	const left = placesLeft(model);
	if (left !== null && left <= 0) return 'full';
	if (model.registrationOpen && left !== null && left <= Math.max(FEW_PLACES_MIN, model.capacity! * FEW_PLACES_SHARE)) return 'few';
	return model.registrationOpen ? 'open' : 'closed';
}

export type RelativeTime =
	| { key: 'today' | 'tomorrow' | 'ongoing' | 'ended'; tone: 'soon' | 'normal' | 'past'; days: 0 }
	| { key: 'inDays'; tone: 'soon' | 'normal'; days: number };

export const SOON_DAYS = 3;

export function getRelativeTime(model: Pick<ActivityCardModel, 'start' | 'end'>, now: Date): RelativeTime | null {
	if (!model.start) return null;
	if (isPast(model, now)) return { key: 'ended', tone: 'past', days: 0 };
	const days = daysBetween(dayKeyOf(now), dayKeyOf(model.start));
	if (days < 0) return { key: 'ongoing', tone: 'soon', days: 0 };
	if (days === 0) return { key: 'today', tone: 'soon', days: 0 };
	if (days === 1) return { key: 'tomorrow', tone: 'soon', days: 0 };
	return { key: 'inDays', tone: days <= SOON_DAYS ? 'soon' : 'normal', days };
}

export const FEATURED_WINDOW_DAYS = 7;

/**
 * Among activities the student can still register for: within the next 7 days the one with the
 * fewest places left (no limit counts as the most; ties: soonest), otherwise the soonest one.
 */
export function selectFeaturedActivity(models: ActivityCardModel[], now: Date): ActivityCardModel | null {
	const open = models.filter(model => model.registrationOpen && !model.isRegistered && model.start !== null && model.start.getTime() >= now.getTime() && placesLeft(model) !== 0);
	const soonest = (a: ActivityCardModel, b: ActivityCardModel) => a.start!.getTime() - b.start!.getTime();
	const limit = now.getTime() + FEATURED_WINDOW_DAYS * 86_400_000;
	const thisWeek = open.filter(model => model.start!.getTime() <= limit);
	const left = (model: ActivityCardModel) => placesLeft(model) ?? Number.MAX_SAFE_INTEGER;
	if (thisWeek.length > 0) return [...thisWeek].sort((a, b) => left(a) - left(b) || soonest(a, b))[0]!;
	return [...open].sort(soonest)[0] ?? null;
}

export type CapacityText = 'completed' | 'completedNoLimit' | 'confirmed' | 'waitlisted' | 'pending' | 'noLimit' | 'full' | 'few' | 'available';
export type CapacityTone = 'primary' | 'warning' | 'neutral' | 'success';

export interface CapacityInfo {
	text: CapacityText;
	tone: CapacityTone;
	left: number | null;
	capacity: number | null;
	registered: number;
	/** 0-100, or null when there is no limit (no bar). */
	percent: number | null;
}

export function capacityInfo(model: ActivityCardModel, now: Date): CapacityInfo {
	const status = deriveActivityStatus(model, now);
	const base = {
		left: placesLeft(model),
		capacity: model.capacity,
		registered: model.registeredCount,
		percent: model.capacity === null ? null : model.capacity <= 0 ? 100 : Math.min(100, Math.round((model.registeredCount / model.capacity) * 100)),
	};
	switch (status) {
		case 'past': return { ...base, text: model.capacity === null ? 'completedNoLimit' : 'completed', tone: 'neutral' };
		case 'registered': return { ...base, text: 'confirmed', tone: 'success' };
		case 'waitlisted': return { ...base, text: 'waitlisted', tone: 'warning' };
		case 'pending_approval': return { ...base, text: 'pending', tone: 'warning' };
		case 'full': return { ...base, text: 'full', tone: 'neutral' };
		case 'few': return { ...base, text: 'few', tone: 'warning' };
		default: return { ...base, text: model.capacity === null ? 'noLimit' : 'available', tone: status === 'closed' ? 'neutral' : 'primary' };
	}
}

/** Required non-past first; then soonest; undated after dated ones; past last, the most recent first. */
export function compareActivities(now: Date) {
	const rank = (model: ActivityCardModel) => (isPast(model, now) ? 3 : model.hasMandatorySessions ? 0 : model.start === null ? 2 : 1);
	return (a: ActivityCardModel, b: ActivityCardModel) => {
		const order = (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0);
		return rank(a) - rank(b) || (isPast(a, now) ? -order : order);
	};
}

export function isThisWeek(model: Pick<ActivityCardModel, 'start'>, now: Date): boolean {
	return model.start !== null && startOfWeek(dayKeyOf(model.start)) === startOfWeek(dayKeyOf(now));
}
