/** A span of time, such as one session of an activity. */
export interface TimeSpan {
	startsAt: Date,
	endsAt: Date
}

/**
 * True when two sessions overlap (BR-REG-14). Touching ends do not count: 09:00-10:00 and 10:00-11:00 are fine.
 * The one rule for schedule clashes, used by registration and by the assistant's activity search.
 */
export function overlaps(a: TimeSpan, b: TimeSpan): boolean {
	return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}
