import type { Request, Response } from 'express';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import { localeOf } from '../helper/localizedName.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';
import type { Outcome, ReferenceDataService } from '../services/ReferenceDataService.ts';
import type { ChangeActor, ListFilter, RemoveOutcome, SimpleEntity, Values } from '../types/ReferenceData.ts';

const actorOf = (res: Response): ChangeActor => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });
const param = (req: Request, name: string): string => String(req.params[name] ?? '');
const queryId = (v: unknown): string | undefined | null => (v === undefined || v === '' ? undefined : typeof v === 'string' && /^[1-9][0-9]{0,8}$/.test(v) ? v : null);

/** Reads the list filters (ids, includeInactive, search); sends 400 and returns null when one is malformed. */
function filters(req: Request, res: Response): ListFilter | null {
	const f: ListFilter = {};
	const errors: { field: string, code: string, message: string }[] = [];
	for (const key of ['academicYearId', 'campusId', 'buildingId'] as const) {
		const v = queryId(req.query[key]);
		if (v === null) errors.push({ field: key, code: 'INVALID_VALUE', message: 'Use an identifier from the list' });
		else if (v) f[key] = v;
	}
	const inactive = req.query.includeInactive;
	if (inactive !== undefined && inactive !== 'true' && inactive !== 'false') errors.push({ field: 'includeInactive', code: 'INVALID_TYPE', message: 'Use true or false' });
	else f.includeInactive = inactive === 'true';
	const search = req.query.search;
	if (search !== undefined && search !== '') {
		if (typeof search !== 'string' || search.length > 100) errors.push({ field: 'search', code: 'TOO_LONG', message: 'Use at most 100 characters' });
		else f.search = search.trim();
	}
	if (errors.length > 0) { fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', errors); return null; }
	return f;
}

/** Sends a write outcome with the contract status, code and ETag. */
function sendOutcome(res: Response, out: Outcome<Values>, status = 200): void {
	switch (out.kind) {
		case 'ok':
			if (typeof out.value.version === 'number') withEtag(res, out.value.version);
			return ok(res, out.value, status);
		case 'invalid': {
			const duplicate = out.errors.find(e => e.code === 'DUPLICATE_MAPPING');
			if (duplicate) return fail(res, 409, 'DUPLICATE_MAPPING', 'This program, year and faculty already have a calendar', out.errors);
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
		}
		case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This item does not exist');
		case 'duplicate': return fail(res, 409, 'DUPLICATE_VALUE', 'This code is already used', [{ field: out.field, code: 'DUPLICATE_VALUE', message: 'Already used' }]);
		case 'precondition_failed': {
			const current = out.current as { version?: number };
			if (typeof current.version === 'number') withEtag(res, current.version);
			res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The item was changed by someone else, review the latest values', current });
			return;
		}
	}
}

function sendRemoval(res: Response, out: RemoveOutcome): void {
	switch (out.kind) {
		case 'ok': return ok(res, out.removal);
		case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This item does not exist');
		case 'in_use': return fail(res, 409, 'IN_USE', `Still used by ${out.references} record(s), so it cannot be removed`);
		case 'precondition_failed': {
			const current = out.current as { version?: number };
			if (typeof current.version === 'number') withEtag(res, current.version);
			res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The item was changed by someone else, review the latest values', current });
		}
	}
}

/**
 * HTTP handling for the admin reference data (specs/011, contract 1.14.0): <code>/api/v1/admin/{programs, academic-years,
 * term-calendars, terms, program-calendars, campuses, buildings, rooms}</code>, the organization writes and the
 * <code>/api/v1/lookups/*</code> reads. Writes honour <code>If-Match</code>; single items carry <code>ETag</code>.
 */
export class ReferenceDataController {
	private readonly service: ReferenceDataService;

	constructor(service: ReferenceDataService) {
		this.service = service;
	}

	list = (entity: SimpleEntity) => (req: Request, res: Response): Promise<void> => guarded(res, `reference_${entity}_list`, async () => {
		const f = filters(req, res);
		if (!f) return;
		ok(res, entity === 'calendar' ? await this.service.listCalendars(f, localeOf(req)) : await this.service.list(entity, f, localeOf(req)));
	});

	create = (entity: SimpleEntity) => (req: Request, res: Response): Promise<void> => guarded(res, `reference_${entity}_create`, async () => {
		sendOutcome(res, entity === 'calendar'
			? await this.service.createCalendar(req.body, actorOf(res), localeOf(req))
			: await this.service.create(entity, req.body, actorOf(res), localeOf(req)), 201);
	});

	update = (entity: SimpleEntity, idParam: string) => (req: Request, res: Response): Promise<void> => guarded(res, `reference_${entity}_update`, async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendOutcome(res, await this.service.update(entity, param(req, idParam), req.body, version, actorOf(res), localeOf(req)));
	});

	remove = (entity: SimpleEntity, idParam: string) => (req: Request, res: Response): Promise<void> => guarded(res, `reference_${entity}_remove`, async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendRemoval(res, await this.service.remove(entity, param(req, idParam), version, actorOf(res)));
	});

	getCalendar = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_calendar_get', async () => {
		const calendar = await this.service.getCalendar(param(req, 'calendarId'), localeOf(req));
		if (!calendar) return fail(res, 404, 'NOT_FOUND', 'This calendar does not exist');
		withEtag(res, Number(calendar.version));
		ok(res, calendar);
	});

	nextYearDraft = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_calendar_draft', async () => {
		const draft = await this.service.nextYearDraft(param(req, 'calendarId'));
		if (draft === null) return fail(res, 404, 'NOT_FOUND', 'This calendar does not exist');
		if (draft === 'no_next_year') return fail(res, 404, 'NEXT_YEAR_MISSING', 'Create the next academic year first');
		ok(res, draft);
	});

	createTerm = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_term_create', async () => {
		sendOutcome(res, await this.service.createTerm(req.body, actorOf(res), localeOf(req)), 201);
	});

	updateTerm = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_term_update', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendOutcome(res, await this.service.updateTerm(param(req, 'termId'), req.body, version, actorOf(res), localeOf(req)));
	});

	deleteTerm = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_term_delete', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendOutcome(res, await this.service.deleteTerm(param(req, 'termId'), version, actorOf(res), localeOf(req)));
	});

	listMappings = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_mapping_list', async () => {
		const year = queryId(req.query.academicYearId);
		if (!year) return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'academicYearId', code: 'REQUIRED', message: 'Choose an academic year' }]);
		const overview = await this.service.mappings(year, localeOf(req));
		if (!overview) return fail(res, 404, 'NOT_FOUND', 'This academic year does not exist');
		ok(res, overview);
	});

	createMapping = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_mapping_create', async () => {
		sendOutcome(res, await this.service.createMapping(req.body, actorOf(res)), 201);
	});

	updateMapping = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_mapping_update', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendOutcome(res, await this.service.updateMapping(param(req, 'programCalendarId'), req.body, version, actorOf(res)));
	});

	deleteMapping = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_mapping_delete', async () => {
		const version = readIfMatch(req, res);
		if (version === undefined) return;
		sendRemoval(res, await this.service.deleteMapping(param(req, 'programCalendarId'), version, actorOf(res)));
	});

	lookupPrograms = (req: Request, res: Response): Promise<void> => guarded(res, 'lookup_programs', async () => {
		ok(res, await this.service.lookupPrograms(localeOf(req)));
	});

	lookupLocations = (req: Request, res: Response): Promise<void> => guarded(res, 'lookup_locations', async () => {
		const campus = queryId(req.query.campusId);
		if (campus === null) return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'campusId', code: 'INVALID_VALUE', message: 'Use an identifier from the list' }]);
		ok(res, await this.service.lookupLocations(localeOf(req), campus));
	});

	lookupOrganizations = (req: Request, res: Response): Promise<void> => guarded(res, 'lookup_organizations', async () => {
		ok(res, await this.service.lookupOrganizations(localeOf(req)));
	});

	lookupMyTerms = (req: Request, res: Response): Promise<void> => guarded(res, 'lookup_my_terms', async () => {
		const year = req.query.academicYear;
		if (year !== undefined && (typeof year !== 'string' || !/^\d{4}-\d{4}$/.test(year))) {
			return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'academicYear', code: 'INVALID_VALUE', message: 'Use e.g. 2026-2027' }]);
		}
		const terms = await this.service.myTerms(actorOf(res).actorUserId, localeOf(req), year as string | undefined);
		if (!terms) return fail(res, 403, 'FORBIDDEN', 'Only student accounts have a term calendar');
		ok(res, terms);
	});
}
