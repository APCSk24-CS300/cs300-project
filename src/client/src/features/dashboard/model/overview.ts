import type { MyRegistration, ManagedActivity } from "@/features/registrations/types/registration";
import type { ActivityReport, RegistrationReport, TrainingScoreReport } from "@/features/admin-reports/types/admin-reports";
import type { OverviewPeriod } from "@/features/dashboard/types";

export type { OverviewPeriod } from "@/features/dashboard/types";
const inPeriod = (date: Date | null, period: OverviewPeriod) => period.kind === "all" || (date !== null && date.getFullYear() === period.year);
export function projectStudentOverview(rows: MyRegistration[], period: OverviewPeriod, now = new Date()) {
 const selected=rows.filter(r=>inPeriod(r.registeredAt,period));
 return {confirmed:selected.filter(r=>r.status==="confirmed").length, waitlisted:selected.filter(r=>r.status==="waitlisted").length, pending:selected.filter(r=>r.status==="pending_approval").length, cancelled:selected.filter(r=>r.status==="cancelled").length, rejected:selected.filter(r=>r.status==="rejected").length, upcoming:rows.filter(r=>r.status==="confirmed"&&r.activityStatus!=="cancelled"&&r.sessions.some(s=>s.startsAt>now&&inPeriod(s.startsAt,period))).length};
}
export function projectManagerOverview(rows: ManagedActivity[], period: OverviewPeriod, now = new Date()) { const selected=rows.filter(a=>inPeriod(a.startsAt,period)); return {activities:selected.length,confirmed:selected.reduce((n,a)=>n+a.confirmedCount,0),waitlisted:selected.reduce((n,a)=>n+a.waitlistedCount,0),cancelled:selected.reduce((n,a)=>n+a.cancelledCount,0),upcoming:selected.filter(a=>a.status!=="cancelled"&&a.startsAt!==null&&a.startsAt>now).length}; }
export function projectAdminActivities(report: ActivityReport) { return { activities: report.totals.activities, verified: report.totals.verifiedParticipations }; }
export function projectAdminRegistrations(report: RegistrationReport) { return { confirmed: report.totals.confirmed, waitlisted: report.totals.waitlisted, cancelled: report.totals.cancelled }; }
export function projectAdminTrainingScores(report: TrainingScoreReport) { return { averageScore: report.totalStudents > 0 ? report.averageScore : null, totalStudents: report.totalStudents }; }
export function projectAdminOverview(activities: ActivityReport, registrations: RegistrationReport, scores: TrainingScoreReport) { return { ...projectAdminActivities(activities), ...projectAdminRegistrations(registrations), ...projectAdminTrainingScores(scores) }; }
