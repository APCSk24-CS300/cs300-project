// In-memory report store with the same definitions as AdminReportRepository (separate counts, weekly Monday weeks in
// Vietnam time, five fixed bands, students without awards in the first band, zeros for no data), over a small dataset.
import type { ActivityReport, AdminReportStore, OverviewReport, RegistrationReport, ReportFilters, TrainingScoreReport } from '../../src/types/AdminReport.ts';
import { distributionOf, weekStartOf } from '../../src/helper/reportBands.ts';

export interface FakeActivity { id: string, status: 'draft' | 'published' | 'ongoing' | 'completed' | 'cancelled', categoryId: string, organizationId: string, semesterId: string, opensAt: Date }
export interface FakeRegistration { activityId: string, studentId: string, status: 'pending_approval' | 'confirmed' | 'waitlisted' | 'rejected' | 'cancelled', registeredAt: Date }
export interface FakeAward { studentId: string, points: number, semesterId: string, awardedAt: Date, activityId: string | null }

export class FakeAdminReportStore implements AdminReportStore {
	fail = false;
	users = { total: 5, students: 3, managers: 1 };
	studentIds = ['s1', 's2', 's3'];
	categories = new Map([['1', 'Volunteering'], ['2', 'Research']]);
	organizations = new Map([['1', 'Faculty of IT'], ['2', 'Chess club']]);
	semesterStarts: Record<string, string> = { '20261': '2026-09-01', '20262': '2027-02-01' };
	participations = new Set<string>(['a1|s1']);
	activityRows: FakeActivity[] = [
		{ id: 'a1', status: 'completed', categoryId: '1', organizationId: '1', semesterId: '20261', opensAt: new Date('2026-09-01T00:00:00+07:00') },
		{ id: 'a2', status: 'published', categoryId: '2', organizationId: '2', semesterId: '20261', opensAt: new Date('2026-10-01T00:00:00+07:00') },
		{ id: 'a3', status: 'cancelled', categoryId: '1', organizationId: '1', semesterId: '20262', opensAt: new Date('2027-02-01T00:00:00+07:00') }
	];
	registrationRows: FakeRegistration[] = [
		{ activityId: 'a1', studentId: 's1', status: 'confirmed', registeredAt: new Date('2026-09-07T10:00:00+07:00') },
		{ activityId: 'a1', studentId: 's2', status: 'waitlisted', registeredAt: new Date('2026-09-08T10:00:00+07:00') },
		{ activityId: 'a1', studentId: 's3', status: 'cancelled', registeredAt: new Date('2026-09-15T10:00:00+07:00') },
		{ activityId: 'a2', studentId: 's1', status: 'confirmed', registeredAt: new Date('2026-10-05T10:00:00+07:00') },
		{ activityId: 'a2', studentId: 's2', status: 'rejected', registeredAt: new Date('2026-10-05T11:00:00+07:00') }
	];
	awardRows: FakeAward[] = [
		{ studentId: 's1', points: 55, semesterId: '20261', awardedAt: new Date('2026-12-01T00:00:00+07:00'), activityId: 'a1' },
		{ studentId: 's1', points: 30, semesterId: '20261', awardedAt: new Date('2026-12-02T00:00:00+07:00'), activityId: 'a2' },
		{ studentId: 's2', points: 70, semesterId: '20261', awardedAt: new Date('2026-12-03T00:00:00+07:00'), activityId: null }
	];

	private check() { if (this.fail) throw new Error('db down'); }
	private day(d: Date): string { return new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10); }
	private inDates(d: Date, f: ReportFilters): boolean { return (!f.from || this.day(d) >= f.from) && (!f.to || this.day(d) <= f.to); }
	/** An academic year Y-(Y+1) holds the semesters that start from 1 August of Y up to 31 July of Y+1. */
	private inYear(semesterId: string, f: ReportFilters): boolean {
		if (!f.academicYear) return true;
		const start = this.semesterStarts[semesterId];
		return start !== undefined && start >= `${f.academicYear.from}-08-01` && start < `${f.academicYear.to}-08-01`;
	}
	private activityOk(a: FakeActivity, f: ReportFilters): boolean {
		return (!f.semesterId || a.semesterId === f.semesterId) && this.inYear(a.semesterId, f) && (!f.organizationId || a.organizationId === f.organizationId);
	}
	private activityById(id: string): FakeActivity { return this.activityRows.find(a => a.id === id)!; }

	async overview(f: ReportFilters): Promise<OverviewReport> {
		this.check();
		const acts = this.activityRows.filter(a => this.activityOk(a, f) && this.inDates(a.opensAt, f));
		const regs = this.registrationRows.filter(r => r.status === 'confirmed' && this.inDates(r.registeredAt, f) && this.activityOk(this.activityById(r.activityId), f));
		return { totalUsers: this.users.total, totalStudents: this.users.students, totalManagers: this.users.managers, totalActivities: acts.length, totalRegistrations: regs.length };
	}

	async activities(f: ReportFilters): Promise<ActivityReport> {
		this.check();
		const acts = this.activityRows.filter(a => this.activityOk(a, f) && this.inDates(a.opensAt, f));
		const ids = new Set(acts.map(a => a.id));
		const group = (key: (a: FakeActivity) => string) => [...acts.reduce((m, a) => m.set(key(a), (m.get(key(a)) ?? 0) + 1), new Map<string, number>())];
		const count = (s: string) => acts.filter(a => a.status === s).length;
		return {
			totals: {
				activities: acts.length, published: count('published'), completed: count('completed'), cancelled: count('cancelled'),
				registrationsConfirmed: this.registrationRows.filter(r => r.status === 'confirmed' && ids.has(r.activityId)).length,
				verifiedParticipations: this.registrationRows.filter(r => ids.has(r.activityId) && this.participations.has(`${r.activityId}|${r.studentId}`)).length
			},
			byStatus: group(a => a.status).sort((a, b) => a[0].localeCompare(b[0])).map(([status, c]) => ({ status, count: c })),
			byCategory: group(a => a.categoryId).map(([id, c]) => ({ categoryId: id, name: this.categories.get(id)!, count: c })).sort((a, b) => a.name.localeCompare(b.name)),
			byOrganization: group(a => a.organizationId).map(([id, c]) => ({ organizationId: id, name: this.organizations.get(id)!, count: c })).sort((a, b) => a.name.localeCompare(b.name))
		};
	}

	async registrations(f: ReportFilters): Promise<RegistrationReport> {
		this.check();
		const totals = { confirmed: 0, waitlisted: 0, cancelled: 0 };
		const weeks = new Map<string, { weekStart: string, confirmed: number, waitlisted: number, cancelled: number }>();
		for (const r of this.registrationRows) {
			if (!(r.status === 'confirmed' || r.status === 'waitlisted' || r.status === 'cancelled')) continue;
			if (!this.inDates(r.registeredAt, f) || !this.activityOk(this.activityById(r.activityId), f)) continue;
			const week = weekStartOf(r.registeredAt);
			const row = weeks.get(week) ?? { weekStart: week, confirmed: 0, waitlisted: 0, cancelled: 0 };
			row[r.status] += 1;
			totals[r.status] += 1;
			weeks.set(week, row);
		}
		return { totals, weekly: [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)) };
	}

	async trainingScores(f: ReportFilters): Promise<TrainingScoreReport> {
		this.check();
		const scoped = this.awardRows.filter(a => (!f.semesterId || a.semesterId === f.semesterId) && this.inYear(a.semesterId, f) && this.inDates(a.awardedAt, f)
			&& (!f.organizationId || (a.activityId !== null && this.activityById(a.activityId).organizationId === f.organizationId)));
		const totals = this.studentIds.flatMap(id => {
			const awards = scoped.filter(a => a.studentId === id);
			return awards.length ? [awards.reduce((sum,award) => sum+award.points,0)] : [];
		});
		return {
			semesterId: f.semesterId,
			totalStudents: this.studentIds.length,
			averageScore: totals.length > 0 ? Math.round((totals.reduce((s, t) => s + t, 0) / totals.length) * 100) / 100 : null,
			coverage:{ scored:totals.length,confirmedZero:totals.filter(total => total === 0).length,incomplete:0,unavailable:0,noRecords:this.studentIds.length-totals.length,notAssessed:0 },
			distribution: distributionOf(totals)
		};
	}
}
