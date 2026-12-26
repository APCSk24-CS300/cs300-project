import type { Request } from 'express';
import type { Pool } from 'pg';
import { ok } from '../helper/adminResponses.ts';
import { activityParam, function7Handler, pagination } from './ManagerAttendanceController.ts';
import { validNumericId } from '../services/AttendanceService.ts';
import { Function7Error, function7StudentIdentity } from '../services/Function7Access.ts';
import { ParticipationHistoryService } from '../services/ParticipationHistoryService.ts';
import { ownSemesterReferences } from '../services/StudentScoreSemesterService.ts';

export const historyPermission = 'participation.read_own';
export const semesterPermissions = [historyPermission, 'score.read_own'] as const;

function invalid(): never {
	throw new Function7Error(400, 'VALIDATION_FAILED', 'Check the query parameters or record identifier');
}

function onlyQuery(req: Request, allowed: readonly string[]) {
	if (Object.keys(req.query).some(key => !allowed.includes(key))) invalid();
}

export class StudentParticipationController {
	private readonly pool: Pool;
	private readonly history: ParticipationHistoryService;

	constructor(pool: Pool, clock?: () => Date) {
		this.pool = pool;
		this.history = new ParticipationHistoryService(pool, clock);
	}

	list = function7Handler(async (req, res, actor) => {
		const subject = await function7StudentIdentity(this.pool, actor, [historyPermission]);
		onlyQuery(req, ['activityId', 'semesterId', 'semesterIds', 'q', 'page', 'limit']);
		const { activityId, semesterId, semesterIds, q } = req.query;
		if (q !== undefined && (typeof q !== 'string' || !q.trim() || q.length > 120 || /[\u0000-\u001f\u007f]/.test(q))) return invalid();
		if (semesterIds !== undefined && (semesterId !== undefined || typeof semesterIds !== 'string' || semesterIds.length > 1099 ||
			!semesterIds.split(',').every(id => validNumericId(id) && Number(id) <= 2147483647))) return invalid();
		if (semesterId !== undefined && (!validNumericId(semesterId) || Number(semesterId) > 2147483647)) return invalid();
		ok(res, await this.history.list(subject, {
			semesterId, activityId: activityId === undefined ? undefined : activityParam(activityId),
			semesterIds: typeof semesterIds === "string" ? [...new Set(semesterIds.split(","))] : undefined, q: typeof q === "string" ? q.trim().normalize("NFC") : undefined,
		}, pagination(req)));
	});

	detail = function7Handler(async (req, res, actor) => {
		const subject = await function7StudentIdentity(this.pool, actor, [historyPermission]);
		onlyQuery(req, []);
		const { registrationId } = req.params;
		if (!validNumericId(registrationId)) return invalid();
		ok(res, await this.history.detail(subject, registrationId));
	});

	semesters = function7Handler(async (req, res, actor) => {
		const subject = await function7StudentIdentity(this.pool, actor, semesterPermissions);
		onlyQuery(req, ['academicYear']);
		const year = req.query.academicYear;
		if (year !== undefined && (typeof year !== 'string' || !/^\d{4}-\d{4}$/.test(year) ||
			Number(year.slice(0, 4)) + 1 !== Number(year.slice(5)))) return invalid();
		ok(res, await ownSemesterReferences(this.pool, subject, year));
	});
}
