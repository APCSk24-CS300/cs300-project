// Times for the assistant: the model gets Vietnam local time, the client gets ISO 8601.

const PARTS = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
	hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function toDate(value: unknown): Date | null {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
	if (typeof value === 'string' && value.trim() !== '') {
		const d = new Date(value);
		return Number.isNaN(d.getTime()) ? null : d;
	}
	return null;
}

/** A timestamp (Date or text from PostgreSQL) as ISO 8601 UTC, or null. */
export function toIso(value: unknown): string | null {
	return toDate(value)?.toISOString() ?? null;
}

/** A timestamp as "2026-12-12 14:00 (Vietnam time)", so the model never repeats UTC times to students. */
export function toVietnamTime(value: unknown): string | null {
	const d = toDate(value);
	if (!d) return null;
	const p = Object.fromEntries(PARTS.formatToParts(d).map(x => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (Vietnam time)`;
}
