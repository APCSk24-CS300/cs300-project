import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { readParticipationListVersion, type VersionParticipant } from '../repositories/ParticipationListVersionRepository.ts';
import { savedParticipationEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { bindActivityClosureScope, bindF7ScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { readDeclarativeWorkflowPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { attendanceAccess, Function7Error, missing } from './Function7Access.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { evaluateSavedParticipation } from './ParticipationProposal.ts';
import { readTrainingPolicyEntitlements } from './TrainingEvidenceOccurrence.ts';

type Subject = {
	studentId: string;
	deadline: string | null;
	requests: { ready: boolean }[];
	participant: string | null;
	base: { state: string; points: number | null } | null;
	claims: { state: string }[];
	evidence: { id: string; status: string | null; reviewed: boolean; lane: string | null; points: number | null }[];
	conflict: boolean;
};
type OpenInventory = {
	officialVersion: number; semesterId: number; officialAuditId: string;
	binding: { mode: string; policy_key: string; interpretation_revision: string };
	subjects: Subject[];
};
type Closed = { closedAt: string; officialVersion: number; semesterId: number };
type Review = OpenInventory | Closed;

function outcome(subject: Subject, mode: string, tick: number) {
	if (!subject.deadline || Date.parse(subject.deadline) > tick) return 'feedback_pending';
	if (subject.requests.some(request => !request.ready)) return 'request_pending';
	if (subject.conflict || subject.base?.state === 'held' ||
		subject.claims.some(claim => claim.state !== 'claimed') ||
		subject.evidence.some(item => !item.reviewed || !item.status || item.status === 'unknown') ||
		mode === 'required_numeric_base' && subject.participant && !subject.base && !subject.claims.length) return 'outcome_unavailable';
	return subject.base?.state === 'effective' || subject.claims.length || subject.evidence.some(isReviewedAward)
		? 'reviewed_award' : 'requires_no_award_confirmation';
}

function isReviewedAward(item: Subject['evidence'][number]) {
	return item.lane === 'reviewed_activity' && item.status === 'confirmed' && item.points !== null;
}

function present(review: OpenInventory, activityId: string, tick: number) {
	const subjects = review.subjects.map(subject => ({
		studentId:subject.studentId,
		status:outcome(subject,review.binding.mode,tick),
		feedbackUntil:subject.deadline,
	}));
	const status = !subjects.length ? 'not_required' : subjects.some(row =>
		row.status !== 'reviewed_award' && row.status !== 'requires_no_award_confirmation') ? 'held' : 'ready';
	return { status, officialVersion:review.officialVersion, semesterId:review.semesterId,
		reviewToken:fingerprint([activityId,review]), subjects } as const;
}

const stale = () => new Function7Error(412,'PRECONDITION_FAILED','Review the current official scoring outcomes');
const held = () => new Function7Error(409,'INVALID_STATE','Material outcomes, Requests, or feedback remain unresolved');

function participationKey(participant?: VersionParticipant) {
	return participant && [participant.student.registrationId,[...participant.attendedSessionIds].sort()];
}

async function verifyOfficialInventory(db: PoolClient, activity: string, review: OpenInventory) {
	const official = await readParticipationListVersion(db,activity,review.officialVersion);
	const current = await savedParticipationEvidence(db,activity);
	const eligibility = evaluateSavedParticipation(current);
	if (!official || official.auditId !== review.officialAuditId || !eligibility.hasProposal ||
		current.completion.length !== 1 || !current.completion[0].completedAt ||
		Date.parse(current.completion[0].completedAt) !== official.completedAt.getTime() ||
		current.activity.minimum !== official.minimumAttendedSessions) throw held();
	for (const subject of review.subjects) {
		const previous = official.snapshot.participants.find(row => row.student.studentNumber === subject.studentId);
		const next = eligibility.evaluated.find(row => row.student.studentNumber === subject.studentId && row.eligible);
		if (JSON.stringify(participationKey(previous)) !== JSON.stringify(participationKey(next))) throw stale();
	}
}

export class ActivityScoringClosure {
	constructor(private readonly pool: Pick<Pool,'connect'>) {}

	private async read(db: PoolClient, actor: string, activityId: string) {
		await db.query("SET LOCAL TIME ZONE 'UTC'");
		if (!await hasScoringRoutine(db,'public.p1_activity_review(text)') || !await bindActivityClosureScope(db,actor,activityId)) {
			throw new Function7Error(503,'SERVICE_UNAVAILABLE','Activity scoring closure is unavailable');
		}
		const { rows:[row] } = await db.query<{ review: Review | null; tick: Date }>(
			'SELECT public.p1_activity_review($1) AS review, statement_timestamp() AS tick',[activityId]);
		return row;
	}

	review(actor: string, activityId: string) {
		return withTransaction(this.pool,async db => {
			const head = await attendanceAccess(db,actor,activityId,false,'score.submit');
			if (head.officeOverride) return missing();
			const { review,tick } = await this.read(db,actor,activityId);
			if (!review) throw held();
			return 'closedAt' in review ? { status:'closed' as const,...review } : present(review,activityId,tick.getTime());
		});
	}

	confirm(actor: string, activityId: string, token: string, noAwardStudents: string[]) {
		return withTransaction(this.pool,async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
			await db.query("SET LOCAL lock_timeout='250ms'");
			await db.query("SET LOCAL statement_timeout='10s'");
			const head = await attendanceAccess(db,actor,activityId,true,'score.submit');
			if (head.officeOverride) return missing();
			const { rows:[lock] } = await db.query<{ held: boolean }>('SELECT pg_try_advisory_xact_lock(20261222,20) AS held');
			if (!lock.held) throw new Function7Error(409,'INVALID_STATE','Scoring changed concurrently. Reload and try again');
			const { review,tick } = await this.read(db,actor,activityId);
			if (!review) throw held();
			const sorted = [...noAwardStudents].sort((a,b) => Buffer.compare(Buffer.from(a),Buffer.from(b)));
			if (!('closedAt' in review)) {
				const current = present(review,activityId,tick.getTime());
				if (current.reviewToken !== token) throw stale();
				if (current.status !== 'ready') throw held();
				const required = current.subjects.filter(row => row.status === 'requires_no_award_confirmation').map(row => row.studentId)
					.sort((a,b) => Buffer.compare(Buffer.from(a),Buffer.from(b)));
				if (JSON.stringify(required) !== JSON.stringify(sorted)) throw held();
				const semester = String(review.semesterId);
				const binding = await readDeclarativeWorkflowPolicy(db,semester);
				if (binding?.kind !== 'resolved' || binding.binding.policyKey !== review.binding.policy_key ||
					binding.binding.interpretationRevision !== review.binding.interpretation_revision) throw held();
				const students = review.subjects.map(row => row.studentId);
				await bindF7ScoringSubjects(db,students,'staff_scoring',actor);
				await verifyOfficialInventory(db,activityId,review);
				for (const subject of review.subjects) {
					const result = await readTrainingPolicyEntitlements(db,binding,subject.studentId,{ kind:'read',semesterId:semester });
					if (result.kind !== 'resolved' || !('candidates' in result) || result.outcomes.some(row => row.state === 'held')) throw held();
					const verified = new Set(result.candidates.map(candidate => candidate.id));
					if (subject.evidence.some(item => isReviewedAward(item) && !verified.has(item.id))) throw held();
				}
			}
			if (!await bindActivityClosureScope(db,actor,activityId,token)) throw held();
			try {
				const { rows:[receipt] } = await db.query<{ closedAt: Date }>(
					'SELECT public.p1_close_activity($1,$2,$3,$4) AS "closedAt"',[activityId,token,review,sorted]);
				return { status:'closed' as const,closedAt:receipt.closedAt,officialVersion:review.officialVersion,semesterId:review.semesterId };
			} catch (error) {
				const constraint = (error as { constraint?: string }).constraint;
				if (constraint === 'p1_closure_stale') throw stale();
				if (constraint === 'p1_closure_pending' || constraint === 'p1_activity_closed') throw held();
				throw error;
			}
		});
	}
}
