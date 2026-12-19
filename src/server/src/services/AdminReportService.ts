import type { FieldError } from '../helper/adminResponses.ts';
import type { ActivityReport, AdminReportStore, OverviewReport, RegistrationReport, ReportFilters, TrainingScoreReport } from '../types/AdminReport.ts';

export type FiltersOutcome = { kind: 'ok', filters: ReportFilters } | { kind: 'invalid', errors: FieldError[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR = /^(\d{4})-(\d{4})$/;

/** A real calendar date (rejects 2026-02-31), not only the right shape. */
function isRealDate(text: string): boolean {
	if (!DATE.test(text)) return false;
	const d = new Date(`${text}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/**
 * UC-31 reports: validates the filters (semester, academic year, date range, organization) and returns read-only figures.
 * An invalid range is refused before anything is read (A2). No matching records give zeros, not an error (A3). A store
 * failure is not caught here, so it is never shown as a stale or partial figure (A5).
 */
export class AdminReportService {
	private readonly store: AdminReportStore;

	constructor(store: AdminReportStore) {
		this.store = store;
	}

	/**
	 * Reads the contract filters from the query string.
	 * @example <caption>Usage</caption>
	 * service.parseFilters({ semesterId: '20261', from: '2026-09-01', to: '2026-12-31' });
	 */
	parseFilters(query: Record<string, unknown>): FiltersOutcome {
		const errors: FieldError[] = [];
		const str = (name: string): string | undefined => {
			const v = query[name];
			if (v === undefined || v === '') return undefined;
			if (typeof v !== 'string') { errors.push({ field: name, code: 'INVALID_TYPE', message: 'Use a single value' }); return undefined; }
			return v.trim() || undefined;
		};
		const filters: ReportFilters = {};
		const semesterId = str('semesterId');
		if (semesterId !== undefined) {
			if (!/^[0-9]{1,9}$/.test(semesterId)) errors.push({ field: 'semesterId', code: 'INVALID_FORMAT', message: 'Use the semester id from the semester list' });
			else filters.semesterId = semesterId;
		}
		const year = str('academicYear');
		if (year !== undefined) {
			const m = YEAR.exec(year);
			if (!m || Number(m[2]) !== Number(m[1]) + 1) errors.push({ field: 'academicYear', code: 'INVALID_FORMAT', message: 'Use an academic year such as 2026-2027' });
			else filters.academicYear = { from: Number(m[1]), to: Number(m[2]) };
		}
		const from = str('from');
		const to = str('to');
		if (from !== undefined && !isRealDate(from)) errors.push({ field: 'from', code: 'INVALID_FORMAT', message: 'Use YYYY-MM-DD' });
		if (to !== undefined && !isRealDate(to)) errors.push({ field: 'to', code: 'INVALID_FORMAT', message: 'Use YYYY-MM-DD' });
		if (from && to && isRealDate(from) && isRealDate(to) && to < from) errors.push({ field: 'to', code: 'INVALID_RANGE', message: 'The end date must not be before the start date' });
		if (from !== undefined && isRealDate(from)) filters.from = from;
		if (to !== undefined && isRealDate(to)) filters.to = to;
		const organizationId = str('organizationId');
		if (organizationId !== undefined) {
			if (!/^[0-9]{1,18}$/.test(organizationId)) errors.push({ field: 'organizationId', code: 'INVALID_FORMAT', message: 'Use the organization id' });
			else filters.organizationId = organizationId;
		}
		return errors.length > 0 ? { kind: 'invalid', errors } : { kind: 'ok', filters };
	}

	overview(filters: ReportFilters): Promise<OverviewReport> { return this.store.overview(filters); }
	activities(filters: ReportFilters): Promise<ActivityReport> { return this.store.activities(filters); }
	registrations(filters: ReportFilters): Promise<RegistrationReport> { return this.store.registrations(filters); }
	trainingScores(filters: ReportFilters): Promise<TrainingScoreReport> { return this.store.trainingScores(filters); }
}
