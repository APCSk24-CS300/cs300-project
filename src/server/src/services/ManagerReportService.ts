import type { FieldError, ManagerActivityStore } from '../types/ManagerActivity.ts';
import type { AnyReport, ManagerReportStore, ReportArea, ReportHeader, ReportQuery } from '../types/ManagerReport.ts';
import type { ActorContext } from './ManagerActivityService.ts';

export type ReportResult =
	| { kind: 'ok', report: AnyReport, query: ReportQuery }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' }
	| { kind: 'forbidden' };

const DAY = 24 * 3_600_000;
export const MAX_PERIOD_DAYS = 366;

function isDate(value: unknown): value is string {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const t = Date.parse(`${value}T00:00:00Z`);
	return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/**
 * Manager reports (UC-20). Order after the middleware chain (method, token, account, `activity.reports.view`): the scope request itself,
 * the scope check (404 for an activity of another organization, 403 for a department the manager does not belong to; both audited), then the
 * period. The figures come from one place, so the screen and the exports can never disagree. A failed query is thrown and becomes an error,
 * never zeros or old values (UC-20 A5).
 */
export class ManagerReportService {
	private readonly reports: ManagerReportStore;
	private readonly activities: ManagerActivityStore;

	constructor(reports: ManagerReportStore, activities: ManagerActivityStore) {
		this.reports = reports;
		this.activities = activities;
	}

	/** Checks the request and the manager's right to it; returns the validated query. */
	async resolve(raw: Record<string, unknown>, actor: ActorContext): Promise<{ kind: 'ok', query: ReportQuery } | Exclude<ReportResult, { kind: 'ok' }>> {
		const errors: FieldError[] = [];
		const scope = raw.scope;
		if (scope !== 'activity' && scope !== 'department') errors.push({ field: 'scope', code: 'INVALID_VALUE', message: 'Use activity or department' });
		const activityId = typeof raw.activityId === 'string' && raw.activityId.trim() !== '' ? raw.activityId.trim() : undefined;
		const organizationId = typeof raw.organizationId === 'string' && raw.organizationId.trim() !== '' ? raw.organizationId.trim() : undefined;
		if (scope === 'activity' && !activityId) errors.push({ field: 'activityId', code: 'REQUIRED', message: 'Choose the activity' });
		if (scope === 'department' && !organizationId) errors.push({ field: 'organizationId', code: 'REQUIRED', message: 'Choose the department' });
		if (errors.length > 0) return { kind: 'invalid', errors };

		const orgs = await this.activities.memberOrganizationIds(actor.actorUserId);
		let organizationIds: string[] | undefined;
		if (scope === 'department') {
			if (!orgs.includes(organizationId!)) {
				await this.activities.recordDenied(actor.actorUserId, 'Organization', organizationId!, 'report.read');
				return { kind: 'forbidden' };
			}
			// The report covers the organization and every organization below it that the manager's scope contains (D-055).
			organizationIds = await this.activities.descendantsIn(organizationId!, orgs);
		} else {
			const activity = await this.activities.find(activityId!, actor.actorUserId);
			if (!activity || !orgs.includes(activity.organizationId)) {
				if (activity) await this.activities.recordDenied(actor.actorUserId, 'Activity', activityId!, 'report.read');
				return { kind: 'not_found' };
			}
		}

		const { from, to } = raw;
		if (!isDate(from)) errors.push({ field: 'from', code: from === undefined || from === '' ? 'REQUIRED' : 'INVALID_VALUE', message: 'Enter the first day as YYYY-MM-DD' });
		if (!isDate(to)) errors.push({ field: 'to', code: to === undefined || to === '' ? 'REQUIRED' : 'INVALID_VALUE', message: 'Enter the last day as YYYY-MM-DD' });
		if (isDate(from) && isDate(to)) {
			const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY;
			if (days < 0) errors.push({ field: 'to', code: 'INVALID_RANGE', message: 'The last day must not be before the first day' });
			else if (days > MAX_PERIOD_DAYS) errors.push({ field: 'to', code: 'INVALID_RANGE', message: `Choose a period of at most ${MAX_PERIOD_DAYS} days` });
		}
		if (errors.length > 0) return { kind: 'invalid', errors };
		return { kind: 'ok', query: { scope: scope as ReportQuery['scope'], activityId, organizationId, organizationIds, from: from as string, to: to as string } };
	}

	async report(area: ReportArea, raw: Record<string, unknown>, actor: ActorContext): Promise<ReportResult> {
		const resolved = await this.resolve(raw, actor);
		if (resolved.kind !== 'ok') return resolved;
		const q = resolved.query;
		const header: ReportHeader = { scope: q.scope, activityId: q.activityId ?? null, organizationId: q.organizationId ?? null, period: { from: q.from, to: q.to } };
		const body = area === 'activities' ? await this.reports.activities(q) : area === 'registrations' ? await this.reports.registrations(q) : await this.reports.trainingScores(q);
		return { kind: 'ok', query: q, report: { ...header, ...body } as AnyReport };
	}
}
