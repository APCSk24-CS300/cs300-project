import type { FieldError } from '../helper/adminResponses.ts';
import { localizedName } from '../helper/localizedName.ts';
import type { NameLocale } from '../helper/localizedName.ts';
import {
	calendarFor, calendarWarnings, isDay, nextCalendarCode, nextYearCode, nextYearDay, validateCalendarTerms, vnDay
} from './referenceCalendar.ts';
import type { CalendarTerm, YearRange } from './referenceCalendar.ts';
import { ORGANIZATION_TYPES } from '../types/ReferenceData.ts';
import type {
	ChangeActor, ListFilter, LookupCampus, LookupOrganization, LookupProgram, MyTerms, ProgramCalendarOverview, ReferenceDataStore,
	RemoveOutcome, ResolvedTerm, SimpleEntity, Values, WriteOutcome
} from '../types/ReferenceData.ts';

// ---------------------------------------------------------------------------------------------------------------
// Field rules. Create bodies need every required field; patch bodies take any subset (at least one field).
// ---------------------------------------------------------------------------------------------------------------
type Rule = (value: unknown) => string | null;
interface FieldSpec { rule: Rule, required?: boolean, nullable?: boolean }
type Spec = Record<string, FieldSpec>;

const text = (max: number): Rule => v => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? null : `Enter 1 to ${max} characters`);
const pattern = (re: RegExp, message: string): Rule => v => (typeof v === 'string' && re.test(v) ? null : message);
const oneOf = (values: readonly string[]): Rule => v => (typeof v === 'string' && values.includes(v) ? null : `Use one of ${values.join(', ')}`);
const bool: Rule = v => (typeof v === 'boolean' ? null : 'Use true or false');
const id: Rule = v => (typeof v === 'string' && /^[1-9][0-9]{0,8}$/.test(v) ? null : 'Choose an item from the list');
const day: Rule = v => (isDay(v) ? null : 'Use a date YYYY-MM-DD');
const intRange = (min: number, max: number): Rule => v => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? null : `Use a whole number from ${min} to ${max}`);
const numRange = (min: number, max: number): Rule => v => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? null : `Use a number from ${min} to ${max}`);
const list = (item: Rule, max: number): Rule => v => (Array.isArray(v) && v.length <= max && v.every(x => item(x) === null) ? null : `Use a list of at most ${max} valid values`);
// UI-019: the floor as the administrator writes it ("1", "Trệt", "B1"); trimmed, at most 20 characters.
const floorText: Rule = v => (typeof v === 'string' && v.trim() === v && v !== '' && v.length <= 20 ? null : 'Use 1 to 20 characters without leading or trailing spaces');
const https: Rule = v => (typeof v === 'string' && /^https:\/\/\S+$/.test(v) && v.length <= 2000 ? null : 'Use an https:// link');

const NAMES: Spec = { nameVi: { rule: text(200), required: true }, nameEn: { rule: text(200), required: true } };
const SPECS: Record<SimpleEntity | 'term' | 'mapping', Spec> = {
	program: { code: { rule: pattern(/^[A-Z0-9_-]{1,20}$/, 'Use 1 to 20 capital letters, digits, _ or -'), required: true }, ...NAMES,
		programGroup: { rule: oneOf(['dai_tra', 'de_an', 'other']), required: true }, isActive: { rule: bool } },
	academicYear: { code: { rule: pattern(/^[0-9]{4}-[0-9]{4}$/, 'Use two consecutive years, e.g. 2026-2027'), required: true },
		startDate: { rule: day, required: true }, endDate: { rule: day, required: true } },
	calendar: { academicYearId: { rule: id, required: true }, code: { rule: pattern(/^[A-Z0-9_-]{1,40}$/, 'Use 1 to 40 capital letters, digits, _ or -'), required: true },
		...NAMES, sourceNote: { rule: text(2000), nullable: true }, isActive: { rule: bool } },
	term: { code: { rule: oneOf(['HK1', 'HK2', 'HK3', 'HE']), required: true }, order: { rule: intRange(1, 9), required: true },
		type: { rule: oneOf(['regular', 'summer']), required: true }, ...NAMES,
		aliases: { rule: list(pattern(/^\S.{0,19}$/, 'alias'), 10) }, startDate: { rule: day, required: true },
		endDate: { rule: day, nullable: true }, endDateConfirmed: { rule: bool }, conductEvaluated: { rule: bool } },
	mapping: { programId: { rule: id, required: true }, academicYearId: { rule: id, required: true },
		facultyId: { rule: pattern(/^[A-Za-z0-9_-]{1,80}$/, 'Choose a faculty from the list'), nullable: true }, calendarId: { rule: id, required: true } },
	campus: { code: { rule: pattern(/^[A-Z0-9_-]{1,20}$/, 'Use 1 to 20 capital letters, digits, _ or -'), required: true }, ...NAMES,
		address: { rule: text(500), nullable: true }, mapUrl: { rule: https, nullable: true },
		latitude: { rule: numRange(-90, 90), nullable: true }, longitude: { rule: numRange(-180, 180), nullable: true },
		aliases: { rule: list(text(100), 50) }, isActive: { rule: bool } },
	building: { campusId: { rule: id, required: true }, code: { rule: pattern(/^[A-Za-z0-9_-]{1,20}$/, 'Use 1 to 20 letters, digits, _ or -'), required: true },
		...NAMES, isActive: { rule: bool } },
	room: { buildingId: { rule: id, required: true }, code: { rule: pattern(/^[A-Za-z0-9._-]{1,20}$/, 'Use 1 to 20 letters, digits, ., _ or -'), required: true },
		...NAMES, floor: { rule: floorText, nullable: true }, type: { rule: oneOf(['hall', 'classroom', 'lab', 'office', 'outdoor', 'other']), required: true },
		capacity: { rule: intRange(1, 100000), nullable: true }, accessible: { rule: bool }, isActive: { rule: bool } },
	organization: { code: { rule: pattern(/^[A-Z0-9_-]{1,30}$/, 'Use 1 to 30 capital letters, digits, _ or -'), required: true },
		nameVi: { rule: text(200), required: true }, nameEn: { rule: text(200), nullable: true },
		type: { rule: oneOf(ORGANIZATION_TYPES), required: true }, parentOrganizationId: { rule: id, nullable: true },
		facultyId: { rule: pattern(/^[A-Za-z0-9_-]{1,80}$/, 'Choose a faculty from the list'), nullable: true }, isActive: { rule: bool } }
};

/** Checks a body against a spec. Unknown fields are refused; `partial` is the patch mode. */
export function readBody(spec: Spec, body: unknown, partial: boolean, prefix = ''): { values: Values, errors: FieldError[] } {
	const errors: FieldError[] = [];
	const values: Values = {};
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return { values, errors: [{ field: prefix || 'body', code: 'INVALID_VALUE', message: 'Send a JSON object' }] };
	const raw = body as Record<string, unknown>;
	for (const key of Object.keys(raw)) if (!spec[key]) errors.push({ field: prefix + key, code: 'INVALID_VALUE', message: `${key} cannot be set` });
	for (const [key, field] of Object.entries(spec)) {
		const value = raw[key];
		if (value === undefined) {
			if (field.required && !partial) errors.push({ field: prefix + key, code: 'REQUIRED', message: 'Required' });
			continue;
		}
		if (value === null) {
			if (field.nullable) values[key] = null;
			else errors.push({ field: prefix + key, code: field.required ? 'REQUIRED' : 'INVALID_VALUE', message: 'Required' });
			continue;
		}
		const problem = field.rule(value);
		if (problem) errors.push({ field: prefix + key, code: 'INVALID_VALUE', message: problem });
		else values[key] = typeof value === 'string' && key !== 'sourceNote' ? value.trim() : value;
	}
	if (partial && Object.keys(values).length === 0 && errors.length === 0) errors.push({ field: prefix || 'body', code: 'REQUIRED', message: 'Send at least one field' });
	return { values, errors };
}

const named = (row: Values, locale: NameLocale): Values => ({
	...row, name: localizedName({ vi: row.nameVi as string, en: row.nameEn as string }, locale, row.code as string, row.name as string)
});
const toTerm = (row: Values): CalendarTerm => ({
	code: row.code as CalendarTerm['code'], order: Number(row.order), type: row.type as CalendarTerm['type'], startDate: String(row.startDate),
	endDate: (row.endDate as string | null) ?? null, endDateConfirmed: row.endDateConfirmed !== false,
	conductEvaluated: row.conductEvaluated === undefined ? row.type === 'regular' : Boolean(row.conductEvaluated)
});
/** Field errors of a single-term change: "terms[i].x" becomes "x". */
const flatten = (errors: FieldError[]): FieldError[] => errors.map(e => ({ ...e, field: e.field.replace(/^terms\[\d+\]\./, '') }));

export type Outcome<T> = { kind: 'ok', value: T } | Exclude<WriteOutcome<unknown>, { kind: 'ok' }>;
export type Removed = RemoveOutcome;

/**
 * Admin reference data (specs/011): validates bodies and the calendar rules, writes through the store, and resolves
 * the localized `name` of every item for the request locale. Warnings never block a save.
 */
export class ReferenceDataService {
	private readonly store: ReferenceDataStore;
	private readonly today: () => string;

	constructor(store: ReferenceDataStore, now: () => Date = () => new Date()) {
		this.store = store;
		this.today = () => vnDay(now());
	}

	// ----- simple entities -----
	async list(entity: SimpleEntity, filter: ListFilter, locale: NameLocale): Promise<Values[]> {
		return (await this.store.list(entity, filter)).map(r => this.present(entity, r, locale));
	}

	private present(entity: SimpleEntity, row: Values, locale: NameLocale): Values {
		if (entity === 'academicYear') return row;
		return named(row, locale);
	}

	private async withCalendar(row: Values, locale: NameLocale): Promise<Values> {
		const terms = (await this.store.termsOf(String(row.calendarId))).map(t => named(t, locale));
		return { ...named(row, locale), terms, warnings: calendarWarnings(terms.map(toTerm)) };
	}

	async listCalendars(filter: ListFilter, locale: NameLocale): Promise<Values[]> {
		const rows = await this.store.list('calendar', filter);
		return Promise.all(rows.map(r => this.withCalendar(r, locale)));
	}

	async getCalendar(calendarId: string, locale: NameLocale): Promise<Values | null> {
		const row = await this.store.get('calendar', calendarId);
		return row ? this.withCalendar(row, locale) : null;
	}

	async create(entity: SimpleEntity, body: unknown, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const { values, errors } = readBody(SPECS[entity], body, false);
		errors.push(...await this.crossChecks(entity, values, null));
		if (errors.length > 0) return { kind: 'invalid', errors };
		if (entity === 'organization') values.name = values.nameVi;
		const out = await this.store.create(entity, values, actor);
		return out.kind === 'ok' ? { kind: 'ok', value: entity === 'calendar' ? await this.withCalendar(out.row, locale) : this.present(entity, out.row, locale) } : out;
	}

	async update(entity: SimpleEntity, idValue: string, body: unknown, version: number | null, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const spec = { ...SPECS[entity] };
		// The academic year of a calendar and the parent of a building or room are fixed once created.
		for (const fixed of ['academicYearId', 'campusId', 'buildingId']) delete spec[fixed];
		const { values, errors } = readBody(spec, body, true);
		const current = await this.store.get(entity, idValue);
		if (!current) return { kind: 'not_found' };
		errors.push(...await this.crossChecks(entity, values, current));
		if (errors.length > 0) return { kind: 'invalid', errors };
		const out = await this.store.update(entity, idValue, values, version, actor);
		if (out.kind === 'precondition_failed') return { kind: 'precondition_failed', current: this.present(entity, out.current, locale) };
		return out.kind === 'ok' ? { kind: 'ok', value: entity === 'calendar' ? await this.withCalendar(out.row, locale) : this.present(entity, out.row, locale) } : out;
	}

	remove(entity: SimpleEntity, idValue: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome> {
		return this.store.remove(entity, idValue, version, actor);
	}

	/** Rules that need more than one field or the stored row. */
	private async crossChecks(entity: SimpleEntity, values: Values, current: Values | null): Promise<FieldError[]> {
		const errors: FieldError[] = [];
		const merged = { ...(current ?? {}), ...values };
		if (entity === 'academicYear') {
			const code = String(merged.code ?? '');
			if (/^\d{4}-\d{4}$/.test(code) && Number(code.slice(5)) !== Number(code.slice(0, 4)) + 1) errors.push({ field: 'code', code: 'INVALID_VALUE', message: 'Use two consecutive years, e.g. 2026-2027' });
			if (isDay(merged.startDate) && isDay(merged.endDate) && merged.startDate >= merged.endDate) errors.push({ field: 'endDate', code: 'INVALID_RANGE', message: 'The end date must be after the start date' });
			if (current && (values.startDate !== undefined || values.endDate !== undefined)) {
				const year: YearRange = { code, startDate: String(merged.startDate), endDate: String(merged.endDate) };
				for (const cal of await this.store.list('calendar', { academicYearId: String(current.academicYearId), includeInactive: true })) {
					const problems = validateCalendarTerms((await this.store.termsOf(String(cal.calendarId))).map(toTerm), year).filter(e => e.code === 'TERM_OUTSIDE_YEAR');
					if (problems.length > 0) { errors.push({ field: 'startDate', code: 'TERM_OUTSIDE_YEAR', message: `Calendar ${String(cal.code)} has terms outside these dates` }); break; }
				}
			}
		}
		if (entity === 'campus' && (merged.latitude === null) !== (merged.longitude === null) && (merged.latitude !== undefined || merged.longitude !== undefined)) {
			errors.push({ field: 'longitude', code: 'INVALID_VALUE', message: 'Give both coordinates or neither' });
		}
		if (entity === 'organization') {
			if (merged.facultyId && merged.type !== 'faculty') errors.push({ field: 'facultyId', code: 'FACULTY_LINK_TYPE', message: 'Only a faculty organization links to a faculty' });
			if (values.facultyId && !(await this.store.facultyExists(String(values.facultyId)))) errors.push({ field: 'facultyId', code: 'UNKNOWN_FACULTY', message: 'Choose a faculty from the list' });
			if (current && values.parentOrganizationId && values.parentOrganizationId === current.id) errors.push({ field: 'parentOrganizationId', code: 'ORGANIZATION_CYCLE', message: 'An organization cannot be its own parent' });
		}
		return errors;
	}

	// ----- calendars with terms -----
	async createCalendar(body: unknown, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const raw = (typeof body === 'object' && body !== null && !Array.isArray(body) ? { ...body } : {}) as Record<string, unknown>;
		const termsRaw = raw.terms;
		delete raw.terms;
		const { values, errors } = readBody(SPECS.calendar, raw, false);
		const terms: Values[] = [];
		if (termsRaw !== undefined) {
			if (!Array.isArray(termsRaw) || termsRaw.length > 4) errors.push({ field: 'terms', code: 'INVALID_VALUE', message: 'Send at most 4 terms' });
			else termsRaw.forEach((t, i) => { const r = readBody(SPECS.term, t, false, `terms[${i}].`); errors.push(...r.errors); terms.push(r.values); });
		}
		const year = values.academicYearId ? await this.store.get('academicYear', String(values.academicYearId)) : null;
		if (values.academicYearId && !year) errors.push({ field: 'academicYearId', code: 'UNKNOWN_REFERENCE', message: 'Choose an academic year from the list' });
		if (errors.length === 0) errors.push(...validateCalendarTerms(terms.map(toTerm), year as unknown as YearRange));
		if (errors.length > 0) return { kind: 'invalid', errors };
		for (const t of terms) if (t.conductEvaluated === undefined) t.conductEvaluated = t.type === 'regular';
		const out = await this.store.createCalendarWithTerms(values, terms, actor);
		return out.kind === 'ok' ? { kind: 'ok', value: await this.withCalendar(out.row, locale) } : out;
	}

	/** "Copy from previous year": the calendar shifted by one year, all end dates unconfirmed. Nothing is saved. */
	async nextYearDraft(calendarId: string): Promise<Values | null | 'no_next_year'> {
		const calendar = await this.store.get('calendar', calendarId);
		if (!calendar) return null;
		const years = await this.store.list('academicYear', {});
		const next = years.find(y => y.code === nextYearCode(String(calendar.academicYearCode)));
		if (!next) return 'no_next_year';
		const terms = await this.store.termsOf(calendarId);
		return {
			academicYearId: next.academicYearId, code: nextCalendarCode(String(calendar.code)),
			nameVi: String(calendar.nameVi).replace(String(calendar.academicYearCode), String(next.code)),
			nameEn: String(calendar.nameEn).replace(String(calendar.academicYearCode), String(next.code)),
			sourceNote: `Copied from ${String(calendar.code)}; review every date.`, isActive: false,
			terms: terms.map(t => ({
				code: t.code, order: t.order, type: t.type, nameVi: t.nameVi, nameEn: t.nameEn, aliases: t.aliases,
				startDate: nextYearDay(String(t.startDate)), endDate: t.endDate === null ? null : nextYearDay(String(t.endDate)),
				endDateConfirmed: false, conductEvaluated: t.conductEvaluated
			}))
		};
	}

	private async checkTerms(calendarId: string, change: (terms: Values[]) => Values[]): Promise<FieldError[]> {
		const calendar = await this.store.get('calendar', calendarId);
		if (!calendar) return [{ field: 'calendarId', code: 'UNKNOWN_REFERENCE', message: 'Choose a calendar from the list' }];
		const year = await this.store.get('academicYear', String(calendar.academicYearId));
		const terms = change(await this.store.termsOf(calendarId));
		return flatten(validateCalendarTerms(terms.map(toTerm), year as unknown as YearRange));
	}

	async createTerm(body: unknown, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const raw = (typeof body === 'object' && body !== null && !Array.isArray(body) ? { ...body } : {}) as Record<string, unknown>;
		const calendarId = raw.calendarId;
		delete raw.calendarId;
		const { values, errors } = readBody(SPECS.term, raw, false);
		if (id(calendarId) !== null) errors.push({ field: 'calendarId', code: 'REQUIRED', message: 'Choose a calendar' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		if (values.conductEvaluated === undefined) values.conductEvaluated = values.type === 'regular';
		const problems = await this.checkTerms(String(calendarId), terms => [...terms, values]);
		const own = problems.filter(e => !/^terms/.test(e.field));
		if (problems.length > 0) return { kind: 'invalid', errors: own.length > 0 ? own : problems };
		const out = await this.store.createTerm({ ...values, calendarId }, actor);
		if (out.kind !== 'ok') return out;
		return { kind: 'ok', value: (await this.getCalendar(String(calendarId), locale))! };
	}

	async updateTerm(termId: string, body: unknown, version: number | null, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const current = await this.store.getTerm(termId);
		if (!current) return { kind: 'not_found' };
		const { values, errors } = readBody(SPECS.term, body, true);
		if (errors.length > 0) return { kind: 'invalid', errors };
		if (values.type === 'summer') values.conductEvaluated = false;
		const problems = await this.checkTerms(String(current.calendarId), terms => terms.map(t => (t.termId === termId ? { ...t, ...values } : t)));
		if (problems.length > 0) return { kind: 'invalid', errors: problems };
		const out = await this.store.updateTerm(termId, values, version, actor);
		if (out.kind !== 'ok') return out;
		return { kind: 'ok', value: (await this.getCalendar(String(current.calendarId), locale))! };
	}

	async deleteTerm(termId: string, version: number | null, actor: ChangeActor, locale: NameLocale): Promise<Outcome<Values>> {
		const out = await this.store.deleteTerm(termId, version, actor);
		if (out.kind !== 'ok') return out;
		return { kind: 'ok', value: (await this.getCalendar(String(out.row.calendarId), locale))! };
	}

	// ----- program ↔ calendar mappings -----
	async mappings(academicYearId: string, locale: NameLocale): Promise<ProgramCalendarOverview | null> {
		if (!(await this.store.get('academicYear', academicYearId))) return null;
		const items = await this.store.mappings(academicYearId);
		const programs = await this.store.list('program', {});
		const mapped = new Set(items.filter(m => m.facultyId === null).map(m => m.programId));
		return {
			items: items as never,
			unmappedPrograms: programs.filter(p => !mapped.has(p.programId)).map(p => named(p, locale)) as unknown as LookupProgram[]
		};
	}

	async createMapping(body: unknown, actor: ChangeActor): Promise<Outcome<Values>> {
		const { values, errors } = readBody(SPECS.mapping, body, false);
		if (errors.length === 0) errors.push(...await this.mappingChecks(values));
		if (errors.length > 0) return { kind: 'invalid', errors };
		const out = await this.store.createMapping(values, actor);
		return out.kind === 'ok' ? { kind: 'ok', value: out.row } : out;
	}

	async updateMapping(mappingId: string, body: unknown, version: number | null, actor: ChangeActor): Promise<Outcome<Values>> {
		const current = await this.store.getMapping(mappingId);
		if (!current) return { kind: 'not_found' };
		const { values, errors } = readBody({ calendarId: SPECS.mapping.calendarId }, body, false);
		if (errors.length === 0) errors.push(...await this.mappingChecks({ ...current, ...values }, true));
		if (errors.length > 0) return { kind: 'invalid', errors };
		const out = await this.store.updateMapping(mappingId, String(values.calendarId), version, actor);
		return out.kind === 'ok' ? { kind: 'ok', value: out.row } : out;
	}

	deleteMapping(mappingId: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome> {
		return this.store.deleteMapping(mappingId, version, actor);
	}

	private async mappingChecks(values: Values, calendarOnly = false): Promise<FieldError[]> {
		const errors: FieldError[] = [];
		const calendar = await this.store.get('calendar', String(values.calendarId));
		if (!calendar) errors.push({ field: 'calendarId', code: 'UNKNOWN_REFERENCE', message: 'Choose a calendar from the list' });
		else if (String(calendar.academicYearId) !== String(values.academicYearId)) errors.push({ field: 'calendarId', code: 'CALENDAR_YEAR_MISMATCH', message: 'The calendar belongs to another academic year' });
		if (calendarOnly) return errors;
		if (!(await this.store.get('program', String(values.programId)))) errors.push({ field: 'programId', code: 'UNKNOWN_REFERENCE', message: 'Choose a program from the list' });
		if (!(await this.store.get('academicYear', String(values.academicYearId)))) errors.push({ field: 'academicYearId', code: 'UNKNOWN_REFERENCE', message: 'Choose an academic year from the list' });
		if (values.facultyId && !(await this.store.facultyExists(String(values.facultyId)))) errors.push({ field: 'facultyId', code: 'UNKNOWN_FACULTY', message: 'Choose a faculty from the list' });
		return errors;
	}

	// ----- lookups -----
	async lookupPrograms(locale: NameLocale): Promise<LookupProgram[]> {
		return (await this.store.list('program', {})).map(p => {
			const n = named(p, locale);
			return { programId: String(n.programId), code: String(n.code), nameVi: String(n.nameVi), nameEn: String(n.nameEn), name: String(n.name), programGroup: n.programGroup as LookupProgram['programGroup'] };
		});
	}

	async lookupLocations(locale: NameLocale, campusId?: string): Promise<LookupCampus[]> {
		const { campuses, buildings, rooms } = await this.store.locations(campusId);
		const pick = (r: Values) => ({ nameVi: String(r.nameVi), nameEn: String(r.nameEn), name: String(named(r, locale).name) });
		return campuses.map(c => ({
			campusId: String(c.campusId), code: String(c.code), ...pick(c), address: (c.address as string | null) ?? null, mapUrl: (c.mapUrl as string | null) ?? null,
			latitude: (c.latitude as number | null) ?? null, longitude: (c.longitude as number | null) ?? null,
			buildings: buildings.filter(b => b.campusId === c.campusId).map(b => ({
				buildingId: String(b.buildingId), code: String(b.code), ...pick(b),
				rooms: rooms.filter(r => r.buildingId === b.buildingId).map(r => ({
					roomId: String(r.roomId), code: String(r.code), ...pick(r), floor: (r.floor as string | null) ?? null, type: r.type as never, capacity: (r.capacity as number | null) ?? null, accessible: Boolean(r.accessible)
				}))
			}))
		}));
	}

	async lookupOrganizations(locale: NameLocale): Promise<LookupOrganization[]> {
		return (await this.store.list('organization', {})).map(o => ({
			organizationId: String(o.id), code: (o.code as string | null) ?? null, nameVi: String(o.nameVi ?? o.name), nameEn: String(o.nameEn ?? o.name),
			name: localizedName({ vi: o.nameVi as string, en: o.nameEn as string }, locale, null, o.name as string),
			type: o.type as LookupOrganization['type'], parentOrganizationId: (o.parentOrganizationId as string | null) ?? null
		}));
	}

	/** The terms of the student's own calendars for an academic year (default: the years containing today). */
	async myTerms(userId: string, locale: NameLocale, academicYear?: string): Promise<MyTerms | null> {
		const student = await this.store.studentContext(userId);
		if (!student) return null;
		if (student.programId === null) return { calendarCode: null, terms: [], reason: 'NO_PROGRAM' };
		const data = await this.store.resolutionData();
		const today = this.today();
		const years = data.years.filter(y => (academicYear ? y.code === academicYear : y.startDate <= today && today <= y.endDate));
		const calendars = years.map(y => calendarFor(data, student.programId!, student.facultyId, y.code)).filter((c): c is NonNullable<typeof c> => c !== null);
		if (calendars.length === 0) return { calendarCode: null, terms: [], reason: 'NO_CALENDAR' };
		const terms: ResolvedTerm[] = calendars.flatMap(c => c.terms.map(t => {
			const names = data.termNames[`${c.calendarId}/${t.code}`];
			return {
				termId: names?.termId ?? String(t.termId), code: t.code, type: t.type, nameVi: names?.nameVi ?? t.code, nameEn: names?.nameEn ?? t.code,
				name: localizedName({ vi: names?.nameVi, en: names?.nameEn }, locale, t.code), calendarCode: c.code, academicYearCode: c.academicYearCode,
				startDate: t.startDate, endDate: t.endDate, endDateConfirmed: t.endDateConfirmed
			};
		})).sort((a, b) => a.startDate.localeCompare(b.startDate));
		return { calendarCode: calendars[0].code, terms, reason: null };
	}
}
