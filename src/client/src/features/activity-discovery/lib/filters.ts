import type { DiscoveryFilters, DiscoverySummary } from '../types';
import { isThisWeek, toActivityCardModel } from './card-model';

/** Which list the student is looking at. Exactly one is always active; '' is "All activities". */
export type Scope = '' | 'open' | 'week' | 'following' | 'registered';
export const SCOPES: readonly Scope[] = ['', 'open', 'week', 'following', 'registered'];
/** Following and Registered are about the student's own activities. */
export const scopesFor = (isStudent: boolean): Scope[] => SCOPES.filter((scope) => isStudent || (scope !== 'following' && scope !== 'registered'));

/** What the page narrows on the client, on top of the server filters. */
export interface ViewFilters {
	scope: Scope;
	/** '' = every category. */
	category: string;
	hideClosed: boolean;
}

export const DEFAULT_VIEW: ViewFilters = { scope: '', category: '', hideClosed: false };

/** Scope AND category AND "hide closed". "Open now" is also a server filter; checking it here as well changes nothing. */
export function matchesView(item: DiscoverySummary, view: ViewFilters, now: Date): boolean {
	if (view.hideClosed && item.registrationState === 'closed') return false;
	if (view.category && item.category !== view.category) return false;
	const model = toActivityCardModel(item);
	switch (view.scope) {
		case 'open':
			return item.registrationState === 'open';
		case 'week':
			return isThisWeek(model, now);
		case 'following':
			return model.isFollowing;
		case 'registered':
			return model.isRegistered;
		default:
			return true;
	}
}

/**
 * How many activities each scope would show with the current category and "hide closed", or null when that would be wrong: more pages
 * exist, or "Open now" is the active server filter (then only open rows are loaded). No request is ever made for counts.
 */
export function scopeCounts(items: DiscoverySummary[], view: ViewFilters, now: Date, complete: boolean): Record<Scope, number> | null {
	if (!complete || view.scope === 'open') return null;
	return Object.fromEntries(SCOPES.map((scope) => [scope, items.filter((item) => matchesView(item, { ...view, scope }, now)).length])) as Record<Scope, number>;
}

/** The selected category chip, tapped again, clears the category. */
export const toggleCategory = (current: string, chosen: string): string => (current === chosen ? '' : chosen);

/** Anything other than the defaults shows "Clear filters". */
/** A server filter counts as set when it is a non-empty string or a non-empty list. */
export const hasValue = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : Boolean(value));

export function hasActiveFilters(view: ViewFilters, server: DiscoveryFilters): boolean {
	return view.scope !== DEFAULT_VIEW.scope || view.category !== DEFAULT_VIEW.category || view.hideClosed !== DEFAULT_VIEW.hideClosed || Object.values(server).some(hasValue);
}

/** Categories in the order first seen in the data, without blanks or repeats. */
export const categoriesOf = (known: string[], rows: DiscoverySummary[]): string[] => Array.from(new Set([...known, ...rows.map((row) => row.category).filter(Boolean)]));
