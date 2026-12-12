import type { FieldError } from '../types/ManagerActivity.ts';
import type { ActivitiesReport, AnyReport, ExportFormat, RegistrationsReport, ReportArea, TrainingScoresReport } from '../types/ManagerReport.ts';
import type { ActorContext } from './ManagerActivityService.ts';
import type { ManagerReportService } from './ManagerReportService.ts';
import { toCsv } from './export/csvWriter.ts';
import { renderPdf, vietnamTime, type PdfColumn } from './export/pdfReport.ts';

export type ExportResult =
	| { kind: 'ok', buffer: Buffer, contentType: string, fileName: string }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' }
	| { kind: 'forbidden' }
	| { kind: 'failed' };

interface Table {
	title: string,
	headers: string[],
	/** Relative column widths for the PDF and whether a column holds numbers. */
	columns: PdfColumn[],
	rows: (string | number)[][],
	total?: (string | number)[]
}

const AREA_TITLE: Record<ReportArea, string> = {
	activities: 'Activities report',
	registrations: 'Registrations, attendance and participation report',
	'training-scores': 'Training-score distribution report'
};

const sum = (rows: (string | number)[][], column: number) => rows.reduce((t, r) => t + Number(r[column] ?? 0), 0);

/** The figures of a report as a table, in the same order and with the same numbers as the screen. Totals add one column at a time, never one status to another. */
function tableOf(area: ReportArea, report: AnyReport): Table {
	if (area === 'activities') {
		const r = report as ActivitiesReport;
		const rows = r.breakdown.map(b => [b.activityId, b.title, b.status]);
		return {
			title: AREA_TITLE[area], headers: ['activity_id', 'title', 'status'], columns: [{ header: 'Activity id', weight: 2 }, { header: 'Title', weight: 5 }, { header: 'Status', weight: 2 }],
			rows, total: ['TOTAL', `${r.totals.activities} activities, ${r.totals.sessions} sessions`, '']
		};
	}
	if (area === 'registrations') {
		const r = report as RegistrationsReport;
		const rows = r.breakdown.map(b => [b.activityId, b.title, b.confirmed, b.waitlisted, b.cancelled, b.attended, b.absent, b.verified]);
		const right = (header: string): PdfColumn => ({ header, weight: 1.2, align: 'right' });
		return {
			title: AREA_TITLE[area],
			headers: ['activity_id', 'title', 'confirmed', 'waitlisted', 'cancelled', 'attended', 'absent', 'verified_participation'],
			columns: [{ header: 'Activity id', weight: 2 }, { header: 'Title', weight: 4 }, right('Confirmed'), right('Waitlisted'), right('Cancelled'), right('Attended'), right('Absent'), right('Verified')],
			rows, total: ['TOTAL', '', sum(rows, 2), sum(rows, 3), sum(rows, 4), sum(rows, 5), sum(rows, 6), sum(rows, 7)]
		};
	}
	const r = report as TrainingScoresReport;
	const rows = r.distribution.map(d => [d.band, d.students]);
	rows.push(['Incomplete evidence',r.coverage.incomplete],['Unavailable',r.coverage.unavailable],
		['No records',r.coverage.noRecords],['Not assessed',r.coverage.notAssessed]);
	const total = ['TOTAL',sum(rows,1)];
	rows.push(['Confirmed zero (within scored)',r.coverage.confirmedZero]);
	return { title: AREA_TITLE[area], headers: ['band', 'students'], columns: [{ header: 'Score band', weight: 3 }, { header: 'Students', weight: 2, align: 'right' }], rows, total };
}

/**
 * Report export as CSV or PDF (UC-20 A6/A7, D-012, D-014). The figures come from the same `ManagerReportService` call as the screen, with the
 * same scope and permission checks, and the whole file is built before anything is sent: a failed query or render is `failed` (an error
 * with no file), never a stale or partial download. Read only.
 */
export class ManagerExportService {
	private readonly reports: ManagerReportService;
	private readonly now: () => Date;

	constructor(reports: ManagerReportService, now: () => Date = () => new Date()) {
		this.reports = reports;
		this.now = now;
	}

	async build(area: ReportArea, format: ExportFormat, raw: Record<string, unknown>, actor: ActorContext): Promise<ExportResult> {
		try {
			const out = await this.reports.report(area, raw, actor);
			if (out.kind !== 'ok') return out;
			const table = tableOf(area, out.report);
			const q = out.query;
			const scopeKey = q.scope === 'activity' ? q.activityId : q.organizationId;
			const name = `activity-report-${area}-${q.scope}-${q.from}_${q.to}`.replace(/[^A-Za-z0-9._-]/g, '_');
			if (format === 'csv') return { kind: 'ok', buffer: toCsv(table.headers, table.rows, table.total), contentType: 'text/csv; charset=utf-8', fileName: `${name}.csv` };
			const buffer = await renderPdf({
				title: table.title,
				filters: [`Scope: ${q.scope === 'activity' ? 'one activity' : 'department'} (${scopeKey})`, `Period: ${q.from} to ${q.to}`],
				columns: table.columns, rows: table.rows.map(r => r.map(String)), total: table.total?.map(String), generatedAt: this.now()
			});
			return { kind: 'ok', buffer, contentType: 'application/pdf', fileName: `${name}.pdf` };
		} catch (err) {
			console.error(`[MANAGER] ${vietnamTime(this.now())} kind=export_failed area=${area} format=${format}`, err);
			return { kind: 'failed' };
		}
	}
}
