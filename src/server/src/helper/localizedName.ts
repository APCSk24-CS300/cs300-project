import type { Request } from 'express';

/** Locales that reference data has names for. Adding one means adding a column and an entry here, nothing else. */
export const NAME_LOCALES = ['vi', 'en'] as const;
export type NameLocale = (typeof NAME_LOCALES)[number];

/** The fallback order after the preferred locale (specs/011: vi → en → code). */
const FALLBACK: readonly NameLocale[] = ['vi', 'en'];

/**
 * The name to show for a bilingual item: the preferred locale, then vi, then en, then the code, then a legacy name.
 * @example <caption>Usage</caption>
 * localizedName({ vi: 'Cơ sở Linh Trung', en: 'Linh Trung Campus' }, 'en', 'LT'); // 'Linh Trung Campus'
 */
export function localizedName(names: Partial<Record<NameLocale, string | null | undefined>>, locale: NameLocale, code?: string | null, legacy?: string | null): string {
	for (const candidate of [locale, ...FALLBACK]) {
		const value = names[candidate];
		if (typeof value === 'string' && value.trim()) return value;
	}
	return (code && code.trim()) || legacy || '';
}

/**
 * The locale of a request from <code>Accept-Language</code> (first supported tag wins); vi when none is supported.
 * @example <caption>Usage</caption>
 * localeOf({ headers: { 'accept-language': 'en-US,en;q=0.9' } } as Request); // 'en'
 */
export function localeOf(req: Pick<Request, 'headers'>): NameLocale {
	const header = req.headers['accept-language'];
	const raw = Array.isArray(header) ? header.join(',') : header ?? '';
	for (const part of raw.split(',')) {
		const tag = part.split(';')[0].trim().toLowerCase().split('-')[0];
		if ((NAME_LOCALES as readonly string[]).includes(tag)) return tag as NameLocale;
	}
	return 'vi';
}
