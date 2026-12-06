import type { Pool, PoolClient } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import {
	attendanceListHistory, attendancePreviouslyVerified, attendanceSessionCards, attendanceSessionRoster,
	completedActivitySummary, completedAttendanceQueue, replayAttendanceDelete, toAttendanceSummary, writeAttendanceList,
	type AttendanceListOperation, type AttendanceListReceipt, type AttendanceQueueFilter, type SessionCard,
	type AttendanceStudent,
} from '../repositories/AttendanceListRepository.ts';
import { Function7PreviewRepository, type PreviewRecord } from '../repositories/Function7PreviewRepository.ts';
import { ManagerActivityRepository } from '../repositories/ManagerActivityRepository.ts';
import { attendanceAccess, Function7Error, missing, requireActor } from './Function7Access.ts';
import { checkPreview, fingerprint, previewEtag } from './Function7PreviewService.ts';

type Source = 'manual' | 'csv' | 'xlsx';
export type PreviewView = 'input' | 'added' | 'removed' | 'final';
type PreviewPage = PageParams & { view: PreviewView };
export type AttendanceListInput = { rowId: string; rowNumber: number; registrationId?: string; studentNumber?: string; excluded?: boolean };
export interface AttendanceListAmendment {
	operation?: AttendanceListOperation;
	repairs: Map<string, string>;
	excluded: Set<string>;
}
interface ConfirmDraft {
	acknowledgeDestructive: boolean;
	reason?: string;
}
type Roster = Awaited<ReturnType<typeof attendanceSessionRoster>>;
type Disposition = 'accepted' | 'duplicate' | 'invalid' | 'already_present' | 'no_match' | 'excluded';
interface InputReview {
	kind: 'input';
	rowId: string;
	rowNumber: number;
	studentNumber: string | null;
	disposition: Disposition;
	reasonCode: string | null;
	student?: AttendanceStudent;
}
type ChangedRow = { kind: 'added' | 'removed' | 'final'; student: AttendanceStudent };
type Review = ReturnType<typeof reviewAttendanceList>;
interface DraftContext {
	activityId: string;
	sessionId: string;
	baseRevision: string;
	source: Source;
	operation: AttendanceListOperation | null;
	review: Review;
}
type Draft = PreviewRecord<AttendanceListInput, DraftContext, AttendanceListReceipt>;

const stale = () => new Function7Error(409, 'STALE_PREVIEW', 'Refresh the attendance list and review the changes again');
const missingEvidence = () => new Function7Error(409, 'ATTENDANCE_EVIDENCE_UNAVAILABLE', 'Required registered session evidence is unavailable');

function requireCompleted(status: string) {
	if (status !== 'completed') throw new Function7Error(409, 'INVALID_STATE', 'The activity must be completed');
}
const listEtag = (activityId: string, session: SessionCard) => `"attendance-list:${activityId}:${session.sessionId}:${session.revision}"`;

function studentOf(row: Roster[number]): AttendanceStudent {
	return { registrationId: row.registrationId, studentNumber: row.studentNumber, studentName: row.studentName };
}

export function reviewAttendanceList(session: SessionCard, roster: Roster, inputs: AttendanceListInput[],
	operation: AttendanceListOperation | null, previouslyVerified: boolean, source: Source) {
	const applicableOperations: AttendanceListOperation[] = session.listState === 'missing' ? ['create'] : ['add', 'remove', 'replace'];
	const current = new Map(roster.filter(row => row.inList).map(row => [row.registrationId, studentOf(row)]));
	const eligible = roster.filter(row => row.registrationEligible);
	const byId = new Map(eligible.map(row => [row.registrationId, row]));
	const byNumber = new Map<string, Roster[number] | null>();
	for (const row of eligible) byNumber.set(row.studentNumber, byNumber.has(row.studentNumber) ? null : row);

	const next = operation === 'create' || operation === 'replace' ? new Map<string, AttendanceStudent>() : new Map(current);
	const counts = { submitted: inputs.length, duplicatesSkipped: 0, invalid: 0, alreadyPresent: 0,
		nonmatching: 0, excluded: 0, added: 0, removed: 0, finalCount: current.size };
	const seen = new Set<string>();
	let usableRows = 0;
	const inputRows: InputReview[] = inputs.map(input => {
		const matched = input.registrationId ? byId.get(input.registrationId) : byNumber.get(input.studentNumber ?? '');
		const student = matched && studentOf(matched);
		const row: InputReview = { kind: 'input', rowId: input.rowId, rowNumber: input.rowNumber,
			studentNumber: student?.studentNumber ?? input.studentNumber ?? null, disposition: 'accepted', reasonCode: null };
		if (input.excluded) {
			counts.excluded++;
			return { ...row, disposition: 'excluded', reasonCode: 'EXCLUDED' };
		}
		if (!student) {
			counts.invalid++;
			return { ...row, disposition: 'invalid', reasonCode: !(input.registrationId || input.studentNumber)
				? 'INVALID_IDENTIFIER' : 'STUDENT_NOT_REGISTERED_FOR_SESSION' };
		}
		if (seen.has(student.studentNumber)) {
			counts.duplicatesSkipped++;
			return { ...row, student, disposition: 'duplicate', reasonCode: 'DUPLICATE_ROW' };
		}
		seen.add(student.studentNumber);
		usableRows++;
		if (operation === 'add' && current.has(student.registrationId)) {
			counts.alreadyPresent++;
			return { ...row, student, disposition: 'already_present', reasonCode: 'ALREADY_PRESENT' };
		}
		if (operation === 'remove') {
			if (!next.delete(student.registrationId)) {
				counts.nonmatching++;
				return { ...row, student, disposition: 'no_match', reasonCode: 'NOT_IN_LIST' };
			}
		} else if (operation) next.set(student.registrationId, student);
		return { ...row, student };
	});

	const added = [...next.values()].filter(student => !current.has(student.registrationId));
	const removed = [...current.values()].filter(student => !next.has(student.registrationId));
	const final = [...next.values()].sort((a, b) => a.studentNumber.localeCompare(b.studentNumber));
	Object.assign(counts, { added: added.length, removed: removed.length, finalCount: next.size });
	const keepsInvalidRegistration = final.some(student => !byId.has(student.registrationId));
	return {
		inputRows, added, removed, final, counts, applicableOperations,
		canSave: operation !== null && applicableOperations.includes(operation) && session.registrationEvidenceAvailable
			&& counts.invalid === 0 && !keepsInvalidRegistration && (source === 'manual' || usableRows > 0),
		requiresDestructiveAcknowledgement: operation === 'replace' || removed.length > 0,
		requiresReason: previouslyVerified && removed.length > 0,
	};
}

export class AttendanceListService {
	private readonly previews = new Function7PreviewRepository<AttendanceListInput, DraftContext, AttendanceListReceipt>('attendance-list');

	private readonly pool: Pool;
	private readonly ttlMinutes: number;
	private readonly now: () => Date;

	constructor(pool: Pool, ttlMinutes: number, now = () => new Date()) {
		this.pool = pool;
		this.ttlMinutes = ttlMinutes;
		this.now = now;
	}

	list(actor: string, filter: AttendanceQueueFilter) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
			await requireActor(db, actor, 'manager', ['attendance.record'], false);
			const scope = await ManagerActivityRepository.readScope(db, actor);
			return completedAttendanceQueue(db, actor, scope.organizationIds, scope.office, filter, this.now());
		});
	}

	detail(actor: string, activityId: string) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
			requireCompleted((await attendanceAccess(db, actor, activityId, false)).status);
			const summary = await completedActivitySummary(db, activityId, this.now());
			const cards = await attendanceSessionCards(db, activityId);
			const blockers = [
				...(!summary.completedAt ? ['COMPLETION_UNAVAILABLE'] : []),
				...(!cards.length ? ['NO_CONFIGURED_SESSIONS'] : []),
				...(cards.some(card => !card.registrationEvidenceAvailable) ? ['REGISTRATION_EVIDENCE_UNAVAILABLE'] : []),
				...(cards.some(card => card.listState === 'missing') ? ['INCOMPLETE_ATTENDANCE'] : []),
				...(summary.legacyVerification ? ['DATA_INTEGRITY_VIOLATION'] : []),
			];
			return { activity: toAttendanceSummary(summary), sessions: cards.map(({ revision: _revision, ...card }) => card), blockers };
		});
	}

	private async session(db: PoolClient, actor: string, activityId: string, sessionId: string, lock: boolean) {
		const activity = await attendanceAccess(db, actor, activityId, lock);
		requireCompleted(activity.status);
		const [session] = await attendanceSessionCards(db, activityId, sessionId);
		if (!session) return missing();
		return { activity, session };
	}

	checkSession(actor: string, activityId: string, sessionId: string) {
		return withTransaction(this.pool, async db => {
			if (!(await this.session(db, actor, activityId, sessionId, false)).session.registrationEvidenceAvailable) {
				throw missingEvidence();
			}
		});
	}

	readSession(actor: string, activityId: string, sessionId: string, page: PageParams,
		view: 'registered' | 'attendees', q?: string) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
			const { session } = await this.session(db, actor, activityId, sessionId, false);
			const roster = view === 'registered' && !session.registrationEvidenceAvailable
				? [] : await attendanceSessionRoster(db, activityId, sessionId);
			const search = q?.toLowerCase();
			const rows = roster.filter(row => (view === 'registered' ? row.registrationEligible : row.inList)
				&& (!search || `${row.studentNumber} ${row.studentName}`.toLowerCase().includes(search)))
				.map(row => ({ student: studentOf(row), inList: row.inList, registrationEligible: row.registrationEligible }));
			const { revision: _revision, ...card } = session;
			return { etag: listEtag(activityId, session), data: { activityId, session: card, ...pageItems(rows, page) } };
		});
	}

	history(actor: string, activityId: string, page: PageParams) {
		return withTransaction(this.pool, async db => {
			requireCompleted((await attendanceAccess(db, actor, activityId, false)).status);
			return attendanceListHistory(db, activityId, page);
		});
	}

	private async evidence(db: PoolClient, actor: string, activityId: string, sessionId: string) {
		const { activity, session } = await this.session(db, actor, activityId, sessionId, true);
		const roster = await attendanceSessionRoster(db, activityId, sessionId);
		const previouslyVerified = await attendancePreviouslyVerified(db, activityId);
		const baseRevision = fingerprint([activity.version, session.revision, session.registrationEvidenceAvailable,
			previouslyVerified, roster.map(row => [row.registrationId, row.studentNumber, row.inList, row.registrationEligible])]);
		return { session, roster, previouslyVerified, baseRevision };
	}

	private render(draft: Draft, filter: PreviewPage) {
		const { activityId, sessionId, source, operation, review } = draft.impact;
		const state = draft.status === 'confirmed' ? 'applied' : draft.status === 'cancelled' ? 'cancelled'
			: draft.expires_at <= this.now() ? 'expired' : operation ? 'review' : 'parsed';
		const view = filter.view;
		const rows: (InputReview | ChangedRow)[] = view === 'input' ? review.inputRows
			: review[view].map(student => ({ kind: view, student }));
		return { etag: previewEtag(draft), data: { previewId: draft.import_id, activityId, sessionId, source, operation, state,
			applicableOperations: review.applicableOperations, expiresAt: draft.expires_at.toISOString(), summary: review.counts,
			canSave: state === 'review' && review.canSave, requiresDestructiveAcknowledgement: review.requiresDestructiveAcknowledgement,
			requiresReason: review.requiresReason, view, ...pageItems(rows, filter) } };
	}

	create(actor: string, activityId: string, sessionId: string, source: Source, fileName: string,
		operation: AttendanceListOperation | null, inputs: AttendanceListInput[], page: PreviewPage) {
		return withTransaction(this.pool, async db => {
			const evidence = await this.evidence(db, actor, activityId, sessionId);
			if (!evidence.session.registrationEvidenceAvailable) throw missingEvidence();
			const review = reviewAttendanceList(evidence.session, evidence.roster, inputs, operation, evidence.previouslyVerified, source);
			if (operation && !review.applicableOperations.includes(operation)) {
				throw new Function7Error(409, 'INVALID_STATE', 'Choose an operation for the current list state');
			}
			const draft = await this.previews.create(db, actor, fileName, new Date(this.now().getTime() + this.ttlMinutes * 60_000),
				inputs, { activityId, sessionId, source, operation, baseRevision: evidence.baseRevision, review },
				inputs.length - review.counts.invalid);
			return this.render(draft, page);
		});
	}

	private async ownedDraft(db: PoolClient, actor: string, id: string, lock: boolean) {
		return await this.previews.find(db, id, actor, lock) ?? missing();
	}

	get(actor: string, id: string, page: PreviewPage) {
		return withTransaction(this.pool, async db => {
			const draft = await this.ownedDraft(db, actor, id, false);
			await this.session(db, actor, draft.impact.activityId, draft.impact.sessionId, false);
			return this.render(draft, page);
		});
	}

	amend(actor: string, id: string, etag: string | undefined, change: AttendanceListAmendment, page: PreviewPage) {
		return withTransaction(this.pool, async db => {
			const { impact } = await this.ownedDraft(db, actor, id, false);
			const current = await this.evidence(db, actor, impact.activityId, impact.sessionId);
			const draft = await this.ownedDraft(db, actor, id, true);
			checkPreview(draft, etag, this.now());
			if (current.baseRevision !== draft.impact.baseRevision) throw stale();
			const inputIds = new Set(draft.rows.map(row => row.rowId));
			if ([...change.repairs.keys(), ...change.excluded].some(key => !inputIds.has(key))) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Choose rows from the current preview');
			}
			const inputs = draft.rows.map(row => {
				const studentNumber = change.repairs.get(row.rowId);
				if (studentNumber !== undefined) return { rowId: row.rowId, rowNumber: row.rowNumber, studentNumber };
				return change.excluded.has(row.rowId) ? { ...row, excluded: true } : row;
			});
			const operation = change.operation ?? draft.impact.operation;
			const review = reviewAttendanceList(current.session, current.roster, inputs, operation, current.previouslyVerified, draft.impact.source);
			if (operation && !review.applicableOperations.includes(operation)) {
				throw new Function7Error(409, 'INVALID_STATE', 'Choose an operation for the current list state');
			}
			return this.render(await this.previews.repair(db, id, inputs, inputs.length - review.counts.invalid,
				{ ...draft.impact, operation, review }), page);
		});
	}

	cancel(actor: string, id: string, etag: string | undefined) {
		return withTransaction(this.pool, async db => {
			const { impact } = await this.ownedDraft(db, actor, id, false);
			await this.session(db, actor, impact.activityId, impact.sessionId, true);
			const draft = await this.ownedDraft(db, actor, id, true);
			checkPreview(draft, etag, this.now());
			await this.previews.finish(db, id, 'cancelled');
			return { status: 'cancelled' };
		});
	}

	confirm(actor: string, id: string, etag: string | undefined, confirmation: ConfirmDraft) {
		return withTransaction(this.pool, async db => {
			const { impact } = await this.ownedDraft(db, actor, id, false);
			const current = await this.evidence(db, actor, impact.activityId, impact.sessionId);
			const draft = await this.ownedDraft(db, actor, id, true);
			const requestFingerprint = fingerprint([confirmation.acknowledgeDestructive, confirmation.reason ?? null]);
			const replay = checkPreview(draft, etag, this.now(), requestFingerprint);
			if (replay) return replay;
			if (current.baseRevision !== draft.impact.baseRevision) throw stale();
			if (!current.session.registrationEvidenceAvailable) throw missingEvidence();
			const { operation, source, activityId } = draft.impact;
			const review = reviewAttendanceList(current.session, current.roster, draft.rows, operation, current.previouslyVerified, source);
			if (!operation || !review.canSave) throw new Function7Error(422, 'VALIDATION_FAILED', 'Review the operation and fix or exclude invalid rows');
			if ((review.requiresDestructiveAcknowledgement && !confirmation.acknowledgeDestructive) ||
				(review.requiresReason && !confirmation.reason)) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Confirm the destructive change and provide a reason when required');
			}
			const receipt = await writeAttendanceList(db, actor, activityId, current.session, operation,
				{ added: review.added, removed: review.removed, finalCount: review.final.length }, confirmation.reason);
			await this.previews.finish(db, id, 'confirmed', { fingerprint: requestFingerprint, receipt });
			return receipt;
		});
	}

	delete(actor: string, activityId: string, sessionId: string, etag: string | undefined, reason?: string) {
		return withTransaction(this.pool, async db => {
			const { session } = await this.session(db, actor, activityId, sessionId, true);
			if (!etag) throw new Function7Error(428, 'PRECONDITION_REQUIRED', 'If-Match is required');
			const requestFingerprint = fingerprint([etag, reason ?? null]);
			if (etag !== listEtag(activityId, session)) {
				const replay = await replayAttendanceDelete(db, activityId, sessionId, actor, requestFingerprint);
				if (replay) return replay;
				throw new Function7Error(412, 'PRECONDITION_FAILED', 'Reload the current attendance list');
			}
			if (session.listState === 'missing') throw new Function7Error(409, 'INVALID_STATE', 'There is no saved list to delete');
			if (!reason && await attendancePreviouslyVerified(db, activityId)) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Provide a reason for deleting an attendance list after verification');
			}
			const roster = await attendanceSessionRoster(db, activityId, sessionId);
			return writeAttendanceList(db, actor, activityId, session, 'delete',
				{ added: [], removed: roster.filter(row => row.inList).map(studentOf), finalCount: null }, reason, requestFingerprint);
		});
	}
}

function pageItems<T>(rows: T[], { page, limit }: PageParams) {
	return paged(rows.slice((page - 1) * limit, page * limit), page, limit, rows.length);
}
