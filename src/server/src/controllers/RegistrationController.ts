import { localeOf } from '../helper/localizedName.ts';
import type { Request, Response } from 'express';
import type { RegistrationService, RegisterOutcome, ScheduleConflict } from '../services/RegistrationService.ts';
import type { ServiceResponse } from '../types/ServiceResponse.ts';
import type { SelectedSessionView } from '../types/Registration.ts';
import type { ActivityDiscoveryStore } from '../types/ActivityDiscovery.ts';
import type { ActivityPublicStore } from '../types/ManagerActivity.ts';
import { validateRegistrationRequest as validate } from '../helper/validateRegistrationRequest.ts';
import type { RegistrationFieldError } from '../helper/validateRegistrationRequest.ts';
import { generate200Response } from '../helper/generate200Response.ts';
import { generate201Response } from '../helper/generate201Response.ts';
import { generate204Response } from '../helper/generate204Response.ts';
import { generate400Response } from '../helper/generate400Response.ts';
import { generate403Response } from '../helper/generate403Response.ts';
import { generate404Response } from '../helper/generate404Response.ts';
import { generate409Response } from '../helper/generate409Response.ts';
import { generate503Response } from '../helper/generate503Response.ts';

const ACTIVITY_NOT_FOUND = 'This activity does not exist or is not available';
const REGISTRATION_NOT_FOUND = 'This registration does not exist';
const NOT_YOURS = 'You can only access your own registrations';
const NOT_ASSIGNED = 'You are not assigned to manage this activity';

function send(res: Response, response: ServiceResponse): void {
	const body = response.get();
	if (response.statusCode === 204) return void res.status(204).end();
	res.status(response.statusCode).json(body);
}

function userId(res: Response): string {
	return String((res.locals.user as { sub?: unknown } | undefined)?.sub);
}

/** 409 with one machine-readable detail (contracts/registration-api.md, error codes). */
function conflict(message: string, code: string, field = 'activity', more: RegistrationFieldError[] = []): ServiceResponse {
	return generate409Response(message, [{ field, code, message }, ...more]);
}

function when(iso: string): string {
	return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' });
}

function sessionLabel(s: SelectedSessionView): string {
	return `${when(s.startsAt)} at ${s.location}`;
}

function conflictDetail(c: ScheduleConflict): RegistrationFieldError {
	return { field: 'sessionIds', code: 'SCHEDULE_CONFLICT', message: `Overlaps with "${c.activityTitle}" (${when(c.startsAt)})` };
}

/** Runs a handler and turns a thrown store error (database down) into 503; nothing partial is stored (UC-10 A9). */
async function guarded(res: Response, kind: string, work: () => Promise<void>): Promise<void> {
	try {
		await work();
	} catch (err) {
		console.error(`[REGISTRATION] ${new Date().toISOString()} user=${userId(res)} kind=${kind}_failed`, err);
		send(res, generate503Response('Registrations are temporarily unavailable, please try again later'));
	}
}

/**
 * HTTP handling for Activity Registration (UC-10..UC-14). Validates input, calls `RegistrationService`, and maps
 * outcomes to `ServiceResponse` envelopes. Business conflicts are 409 with a code in `payload.data.details[].code`.
 *
 * Routes (see `routes/RegistrationRoute.ts`, src/specs/006-activity-registration/contracts/registration-api.md):
 * - `GET /api/v1/activities/open`, `GET /api/v1/activities/:activityId`, `POST /api/v1/activities/:activityId/registrations`
 * - `GET /api/v1/registrations/me`, `GET|DELETE /api/v1/registrations/:registrationId`, `POST /api/v1/registrations/:registrationId/cancel`
 * - `GET /api/v1/manager/registrations/activities`, `GET /api/v1/manager/activities/:activityId/registrations`,
 *   `POST /api/v1/manager/registrations/:registrationId/cancel`
 */
export class RegistrationController {
	private readonly service: RegistrationService;
    private readonly discovery?: ActivityDiscoveryStore;
	private readonly activityContent?: ActivityPublicStore;

	constructor(service: RegistrationService, discovery?: ActivityDiscoveryStore, activityContent?: ActivityPublicStore) {
		this.service = service;
        this.discovery = discovery;
		this.activityContent = activityContent;
	}

	/** Published activities whose registration has not closed (FR-001). */
	listOpen = async (_req: Request, res: Response): Promise<void> => guarded(res, 'list_open', async () => {
		send(res, generate200Response(await this.service.listOpenActivities(userId(res))));
	});

	/** One visible activity for the registration screen. 404 when unknown, hidden or malformed. */
	getActivity = async (req: Request, res: Response): Promise<void> => guarded(res, 'get_activity', async () => {
		const id = validate.activityId(req.params.activityId);
		const activity = id ? await this.service.getActivity(id, userId(res)) : null;
		if (!activity) return send(res, generate404Response(ACTIVITY_NOT_FOUND));
		const actorId = (res.locals.user as { sub?: unknown } | undefined)?.sub;
		const content = this.activityContent && actorId ? await this.activityContent.visible(id!, String(actorId)) : null;
		const metadata = this.discovery ? await this.discovery.get(userId(res), id!, localeOf(req)) : null;
		const data = metadata ? {
			...activity,
			...(content ? { descriptionDoc: content.descriptionDoc, files: content.files } : {}),
			activityStatus: metadata.activityStatus,
			eligible: metadata.eligible,
			semester: metadata.semester,
			semesters: metadata.semesters,
			scoringSemester: metadata.scoringSemester,
			scoringTerm: metadata.scoringTerm ?? null,
			scoringTermReason: metadata.scoringTermReason ?? null,
			eligiblePrograms: metadata.eligiblePrograms ?? [],
			topic: metadata.topic,
			eligibleEnrollmentYears: metadata.eligibleEnrollmentYears,
			minAttendedSessions: metadata.minAttendedSessions,
			score: metadata.score,
			announcements: metadata.announcements,
			isFollowed: metadata.isFollowed,
			sessions: activity.sessions.map((session) => {
				const details = metadata.sessions.find((item) => item.id === session.id);
				return { ...session, location: details?.location ?? null, accessMode: details?.accessMode ?? 'offline', accessLink: details?.accessLink ?? null, roomId: details?.roomId ?? null, room: details?.room ?? null };
			})
		} : { ...activity, ...(content ? { descriptionDoc: content.descriptionDoc, files: content.files } : {}) };
		send(res, generate200Response(data));
	});

	/**
	 * Registers the caller (UC-10) or puts them on the waiting list (UC-13).
	 *
	 * @example <caption>Request</caption>
	 * curl -X POST -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' \
	 *   -d '{"sessionIds":["12"]}' http://localhost:8080/api/v1/activities/ACT001/registrations
	 *
	 * @response
	 * - `201 CREATED` - `{ registration, warnings }`
	 * - `400 BAD_REQUEST` - `INVALID_TYPE`, `SESSION_REQUIRED`, `INVALID_SESSION`
	 * - `404 NOT_FOUND` - unknown or hidden activity
	 * - `409 CONFLICT` - `REGISTRATION_CLOSED`, `NOT_ELIGIBLE`, `ALREADY_REGISTERED`, `WAITLIST_AVAILABLE`,
	 *   `ACTIVITY_FULL`, `SESSION_FULL`, `SCHEDULE_CONFLICT`
	 */
	register = async (req: Request, res: Response): Promise<void> => guarded(res, 'register', async () => {
		const id = validate.activityId(req.params.activityId);
		if (!id) return send(res, generate404Response(ACTIVITY_NOT_FOUND));
		const parsed = validate.register(req.body);
		if (!parsed.ok) return send(res, generate400Response('Invalid registration', parsed.errors));
		const outcome = await this.service.register(userId(res), id, parsed.value);
		if (outcome.kind === 'ok') {
			res.set('Location', `/api/v1/registrations/${outcome.result.registration.id}`);
			return send(res, generate201Response(outcome.result));
		}
		send(res, this.registerFailure(outcome));
	});

	private registerFailure(outcome: Exclude<RegisterOutcome, { kind: 'ok' }>): ServiceResponse {
		switch (outcome.kind) {
			case 'not_found':
				return generate404Response(ACTIVITY_NOT_FOUND);
			case 'closed':
				return conflict('Registration for this activity is closed', 'REGISTRATION_CLOSED');
			case 'not_eligible':
				return conflict('You do not meet the participation requirements of this activity', 'NOT_ELIGIBLE');
			case 'term_not_offered':
				return conflict(`Your program has no ${outcome.termCode} (semester 3), so you cannot join an activity held in that semester`, 'NOT_ELIGIBLE');
			case 'already_registered':
				return conflict(outcome.registration.status === 'waitlisted'
					? 'You are already on the waiting list of this activity'
					: 'You are already registered for this activity', 'ALREADY_REGISTERED');
			case 'session_required':
				return generate400Response('Choose at least one session', [
					{ field: 'sessionIds', code: 'SESSION_REQUIRED', message: 'Choose at least one session' }
				]);
			case 'invalid_session':
				return generate400Response('A selected session is not available', [
					{ field: 'sessionIds', code: 'INVALID_SESSION',
						message: `Choose from: ${outcome.sessions.map(sessionLabel).join('; ') || 'no sessions available'}` }
				]);
			case 'waitlist_available':
				return conflict('This activity is full. You can join its waiting list', 'WAITLIST_AVAILABLE');
			case 'full':
				return conflict('This activity is full', 'ACTIVITY_FULL');
			case 'session_full':
				return generate409Response('A selected session is full', outcome.fullSessions.map((s) => (
					{ field: 'sessionIds', code: 'SESSION_FULL', message: `The session on ${sessionLabel(s)} is full` })));
			case 'schedule_conflict':
				return generate409Response('This activity overlaps with your other registrations', outcome.conflicts.map(conflictDetail));
		}
	}

	/** The caller's registrations, newest first (UC-12). */
	listMine = async (_req: Request, res: Response): Promise<void> => guarded(res, 'list_mine', async () => {
		send(res, generate200Response(await this.service.listMine(userId(res))));
	});

	/** One registration of the caller; 403 for another student's (UC-12 A5). */
	getMine = async (req: Request, res: Response): Promise<void> => guarded(res, 'get_mine', async () => {
		const id = validate.registrationId(req.params.registrationId);
		const outcome = id ? await this.service.getMine(userId(res), id) : { kind: 'not_found' as const };
		if (outcome.kind === 'not_found') return send(res, generate404Response(REGISTRATION_NOT_FOUND));
		if (outcome.kind === 'forbidden') return send(res, generate403Response(NOT_YOURS));
		send(res, generate200Response(outcome.value));
	});

	/** Cancels the caller's Confirmed registration (UC-11). */
	cancelMine = async (req: Request, res: Response): Promise<void> => guarded(res, 'cancel_mine', async () => {
		const id = validate.registrationId(req.params.registrationId);
		if (!id) return send(res, generate404Response(REGISTRATION_NOT_FOUND));
		const outcome = await this.service.cancelMine(userId(res), id);
		switch (outcome.kind) {
			case 'ok': return send(res, generate200Response(outcome.value));
			case 'not_found': return send(res, generate404Response(REGISTRATION_NOT_FOUND));
			case 'forbidden': return send(res, generate403Response(NOT_YOURS));
			case 'cancellation_closed':
				return send(res, conflict(`The cancellation period ended${outcome.deadline ? ` on ${when(outcome.deadline)}` : ''}`,
					'CANCELLATION_CLOSED', 'registration'));
			case 'invalid_state':
				return send(res, conflict(`This registration is ${outcome.registration.status.replace('_', ' ')} and cannot be cancelled`,
					'INVALID_STATE', 'registration'));
		}
	});

	/** Leaves the waiting list (UC-13 A7): 204, no Cancelled status. */
	leaveWaitlist = async (req: Request, res: Response): Promise<void> => guarded(res, 'leave_waitlist', async () => {
		const id = validate.registrationId(req.params.registrationId);
		if (!id) return send(res, generate404Response(REGISTRATION_NOT_FOUND));
		const outcome = await this.service.leaveWaitlist(userId(res), id);
		switch (outcome.kind) {
			case 'ok': return send(res, generate204Response());
			case 'not_found': return send(res, generate404Response(REGISTRATION_NOT_FOUND));
			case 'forbidden': return send(res, generate403Response(NOT_YOURS));
			case 'invalid_state':
				return send(res, conflict('Only a waiting-list entry can be removed this way', 'INVALID_STATE', 'registration'));
		}
	});

	/** Activities assigned to the calling manager (UC-14 step 1). */
	listManaged = async (_req: Request, res: Response): Promise<void> => guarded(res, 'list_managed', async () => {
		send(res, generate200Response(await this.service.listManaged(userId(res))));
	});

	/** Registrations of one assigned activity, filtered (UC-14 steps 2-4). */
	listForManager = async (req: Request, res: Response): Promise<void> => guarded(res, 'list_for_manager', async () => {
		const id = validate.activityId(req.params.activityId);
		if (!id) return send(res, generate404Response(ACTIVITY_NOT_FOUND));
		const filters = validate.managerFilters(req.query as Record<string, unknown>);
		if (!filters.ok) return send(res, generate400Response('Invalid filters', filters.errors));
		const outcome = await this.service.listForManager(userId(res), id, filters.value);
		if (outcome.kind === 'not_found') return send(res, generate404Response(ACTIVITY_NOT_FOUND));
		if (outcome.kind === 'forbidden') return send(res, generate403Response(NOT_ASSIGNED));
		send(res, generate200Response(outcome.value));
	});

	/** Manager cancellation with a reason, audited (UC-14 A10). */
	cancelByManager = async (req: Request, res: Response): Promise<void> => guarded(res, 'manager_cancel', async () => {
		const id = validate.registrationId(req.params.registrationId);
		if (!id) return send(res, generate404Response(REGISTRATION_NOT_FOUND));
		const parsed = validate.managerCancel(req.body);
		if (!parsed.ok) return send(res, generate400Response('Invalid cancellation', parsed.errors));
		const outcome = await this.service.cancelByManager(userId(res), id, parsed.value.reason);
		switch (outcome.kind) {
			case 'ok': return send(res, generate200Response(outcome.value));
			case 'not_found': return send(res, generate404Response(REGISTRATION_NOT_FOUND));
			case 'forbidden': return send(res, generate403Response(NOT_ASSIGNED));
			case 'cancellation_closed':
				return send(res, conflict('This activity has ended; its registrations can no longer be cancelled', 'CANCELLATION_CLOSED', 'registration'));
			case 'invalid_state':
				return send(res, conflict('Only confirmed or waiting registrations can be cancelled', 'INVALID_STATE', 'registration'));
		}
	});
}
