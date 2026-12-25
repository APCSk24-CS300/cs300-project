import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestNotFound, requestUnavailable, RequestError, requireAssignedReview, requireRequestActor, requireRequestOwner,
	requireScopedGrant, type RequestReviewScopeProvider } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { closeRequestAssignment, lockRequestWorkloads } from '../repositories/RequestAssignmentRepository.ts';
import { advanceRequest, currentRequestAssignment, insertManagedRequest, lockRequestReplay, outstandingRequestPrompt,
	publicRequestId, readManagedRequest, requestFingerprint, requestIsTerminal, saveRequestReplay, writeRequestNotice,
	type ManagedRequest, type RequestAssignment, type RequestSubject } from '../repositories/RequestWorkflowRepository.ts';
import { promoteRequestEvidence } from './RequestEvidenceService.ts';
import type { ActivityAppealApproval, ActivityAppealCommand } from './ActivityAppealApproval.ts';
import type { NonActivityAppealApproval, NonActivityAppealCommand } from './NonActivityAppealApproval.ts';
import type { RecognitionApproval, RecognitionCommand } from './RecognitionApproval.ts';
import { privateScoringScopeRequired, type bindRequestScoringScope } from '../repositories/PrivateScoringScope.ts';

export type RevisionInput = {
	description: string;
	proposedRule?: { policyKey: string; ruleKey: string } | null;
	handles: readonly string[];
	keep: readonly string[];
};
type ReplyRevisionInput = Omit<RevisionInput, 'description'> & { description?: string };
export type RequestFiling = Omit<RevisionInput, 'keep'> & {
	draftKey: string; contextToken: string; semesterId: number; subject: RequestSubject;
};
export type RequestAction = { kind: 'edit'; revision: RevisionInput; contextToken?: string } |
	{ kind: 'reply'; revision: ReplyRevisionInput; promptId: string; reply: string } |
	{ kind: 'withdraw' } | { kind: 'open' } | { kind: 'prompt'; note: string } |
	{ kind: 'reject'; reason: string; duplicate?: { verificationBasis: string; evidenceIds: string[]; relatedResultRef?: string } } |
	ActivityAppealCommand | NonActivityAppealCommand | RecognitionCommand | { kind: 'approve' | 'already_reflected' };
type Recorded = ReturnType<typeof receipt> & { assignmentId?: string; recordedAt?: string };
type Authority = {
	authorizeFiling(db: PoolClient, ownerId: string, input: RequestFiling): Promise<void | RequestSubject>;
	authorizeEdit(db: PoolClient, head: ManagedRequest, input: RevisionInput, contextToken?: string): Promise<void>;
	reviewScope: RequestReviewScopeProvider;
	prepareReview(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment): Promise<object>;
	authorizeDuplicate?(db: PoolClient, actor: string, head: ManagedRequest, reference: string): Promise<boolean>;
	activityAppealApproval?: ActivityAppealApproval;
	nonActivityAppealApproval?: NonActivityAppealApproval;
	recognitionApproval?: RecognitionApproval;
	bindScoringScope?: typeof bindRequestScoringScope;
	routeInitial(db: PoolClient, head: ManagedRequest): Promise<ManagedRequest>;
};

function receipt(head: ManagedRequest) {
	return { requestId: publicRequestId(head), status: head.status, version: head.version, revision: head.revision };
}

function invalidState(): never {
	throw new RequestError(409, 'INVALID_STATE', 'This action is not available for the current request state');
}

function required(value: string, field: string) {
	const result = value.trim();
	if (!result) throw new RequestError(422, 'VALIDATION_FAILED', `Provide ${field}`);
	return result;
}

function normalizeAction(action: RequestAction): RequestAction {
	if ('decisionToken' in action) return { ...action, evidenceIds:[...action.evidenceIds].sort() };
	if (action.kind === 'prompt') return { ...action, note: required(action.note, 'a note') };
	if (action.kind === 'reject') return { ...action, reason: required(action.reason, 'a reason') };
	if (action.kind === 'edit' || action.kind === 'reply') {
		const revision = { ...action.revision, handles: [...action.revision.handles].sort(), keep: [...action.revision.keep].sort() };
		if (action.kind === 'edit') return { ...action, revision: { ...revision, description: required(action.revision.description, 'a description') } };
		const description = revision.description === undefined ? undefined : required(revision.description, 'a description');
		return { ...action, revision: { ...revision, description }, reply: required(action.reply, 'a reply') };
	}
	return action;
}

async function insertRevision(db: PoolClient, head: ManagedRequest, revision: number, kind: 'submit' | 'edit' | 'reply',
	input: Omit<RevisionInput, 'keep'>) {
	if (input.proposedRule && (head.kind !== 'external_recognition' ||
		!input.proposedRule.policyKey.trim() || !input.proposedRule.ruleKey.trim())) {
		throw new RequestError(422, 'VALIDATION_FAILED', 'Provide a valid external recognition rule suggestion');
	}
	await db.query(`INSERT INTO "ManagedRequestRevision"(request_id,revision,author_id,edit_kind,description,proposed_rule)
		VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
	[head.id, revision, head.ownerId, kind, input.description, input.proposedRule ? JSON.stringify(input.proposedRule) : null]);
}

async function auditRequest(db: PoolClient, actor: string, action: string, after: ManagedRequest, before?: ManagedRequest) {
	await writeAudit(db, { actorUserId: actor, entityType: 'ManagedRequest', entityId: after.id,
		action: `request.${action}`, before: before ? receipt(before) : undefined, after: receipt(after) });
}

export class RequestWorkflowService {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly authority: Authority;

	constructor(pool: Pick<Pool, 'connect'>, authority: Authority) {
		this.pool = pool;
		this.authority = authority;
	}

	async file(actorId: string, key: string, filing: RequestFiling) {
		const input = { ...filing, description: required(filing.description, 'a description'), handles: [...filing.handles].sort() };
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, actorId), 'student', 'appeal.submit');
			const replay = { actorId, operation: 'file', target: `draft:${input.draftKey}`, key, fingerprint: requestFingerprint(input) };
			const recorded = await lockRequestReplay<Recorded & { recordedAt?: string }>(db, replay);
			if (recorded) {
				const head = await readManagedRequest(db, recorded.requestId) ?? requestNotFound();
				if (head.ownerId !== actorId) return requestNotFound();
				const recordedAt = recorded.recordedAt ?? head.submittedAt.toISOString();
				return { replayed: true, original: { ...recorded, recordedAt }, current: { ...receipt(head), recordedAt } };
			}
			const subject = await this.authority.authorizeFiling(db, actorId, input);
			const head = await insertManagedRequest(db, actorId, input.semesterId, subject ?? input.subject);
			await insertRevision(db, head, 1, 'submit', input);
			await promoteRequestEvidence(db, head, 1, { operation: 'create', draftKey: input.draftKey }, input.handles, []);
			const filed = await this.authority.routeInitial(db, head);
			await auditRequest(db, actorId, 'file', filed);
			await writeRequestNotice(db, filed, `${head.id}:${filed.version}`, 'filed', actorId);
			const original = { ...receipt(filed), recordedAt: filed.submittedAt.toISOString() };
			await saveRequestReplay(db, replay, original, filed);
			return { replayed: false, original, current: original };
		});
	}

	async act(actorId: string, requestId: string, key: string, expectedVersion: number, command: RequestAction) {
		const action = normalizeAction(command);
		return withTransaction(this.pool, async db => {
			const activityScoring = 'decisionToken' in action && !('recordChange' in action) && !('recognition' in action)
				? this.authority.activityAppealApproval : undefined;
			const nonActivityScoring = 'recordChange' in action ? this.authority.nonActivityAppealApproval : undefined;
			const recognition = 'recognition' in action ? this.authority.recognitionApproval : undefined;
			let scoringLocked = false;
			let evidenceLock: string | undefined;
			if (activityScoring || nonActivityScoring || recognition) {
				await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
				const subject = await readManagedRequest(db,requestId);
				if (subject && !requestIsTerminal(subject.status)) {
					const current = await currentRequestAssignment(db,subject.id);
					if (current?.managerId === actorId && (!this.authority.bindScoringScope || !await privateScoringScopeRequired(db) ||
						await this.authority.reviewScope(db,actorId,current.scope,subject) === 'allowed' &&
						await this.authority.bindScoringScope(db,subject,current))) {
						if (activityScoring && subject.kind === 'activity_score_appeal') scoringLocked = await activityScoring.lock(db,subject);
						if (nonActivityScoring && subject.kind === 'non_activity_score_appeal') {
							evidenceLock = await nonActivityScoring.lock(db,subject,current,'recordChange' in action ? action : undefined);
						}
						if (recognition && subject.kind === 'external_recognition' && 'recognition' in action) evidenceLock = await recognition.lock(db,subject,current,action);
					}
				}
			}
			const actor = await readRequestActor(db, actorId);
			const isManager = action.kind === 'open' || action.kind === 'prompt' || action.kind === 'reject' ||
				action.kind === 'approve' || action.kind === 'already_reflected';
			requireRequestActor(actor, isManager ? 'manager' : 'student', isManager ? 'appeal.review' : 'appeal.submit');
			const head = await readManagedRequest(db, requestId, true) ?? requestNotFound();
			const assignment = await currentRequestAssignment(db, head.id);
			const reviewAssignment = isManager ? assignment ?? await this.closingAssignment(db, head, actorId) : null;
			if (isManager) {
				if (!reviewAssignment || reviewAssignment.managerId !== actorId) return requestNotFound();
				requireAssignedReview(actor, actorId, reviewAssignment.managerId,
					await this.authority.reviewScope(db, actorId, reviewAssignment.scope, head));
			} else requireRequestOwner(actor, actorId, head.ownerId);

			const replay = { actorId, operation: action.kind, target: `request:${head.id}`, key,
				fingerprint: requestFingerprint({ action, expectedVersion }) };
			const recorded = await lockRequestReplay<Recorded>(db, replay);
			if (recorded) {
				const { assignmentId, ...saved } = recorded;
				const recordedAt = saved.recordedAt ?? head.submittedAt.toISOString();
				const original = { ...saved, recordedAt };
				if (assignmentId && isManager && reviewAssignment?.id !== assignmentId) return requestNotFound();
				const envelope = { replayed: true, original, current: { ...receipt(head), recordedAt } };
				if (action.kind !== 'open') return envelope;
				if (!assignment) return { ...envelope, kind: 'closed' as const };
				if (head.status === 'pending_review' || head.revision !== recorded.revision) {
					return { ...envelope, kind: 'refresh_required' as const };
				}
				return { ...envelope, kind: 'detail' as const, detail: await this.authority.prepareReview(db, head, assignment) };
			}
			if (requestIsTerminal(head.status) || head.appealId !== null) return invalidState();
			if (expectedVersion !== head.version) throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the current request');
			if (action.kind === 'approve' || action.kind === 'already_reflected') {
				const blocked = () => new RequestError(409, 'SCORING_CONFIGURATION_REQUIRED', 'The scoring effect cannot be verified');
				if (!('decisionToken' in action)) throw blocked();
				if (!assignment || (head.status !== 'under_review' && head.status !== 'additional_information_required')) return invalidState();
				const structuredEvidence = 'recordChange' in action && !!action.recordChange.policyProof;
				if (this.authority.bindScoringScope &&
					!await this.authority.bindScoringScope(db,head,assignment,action.kind === 'approve' || structuredEvidence)) throw blocked();
				let decision;
				if ('recognition' in action && recognition && evidenceLock !== undefined) {
					decision = await recognition.decide(db,head,assignment,action,evidenceLock);
				} else if ('recordChange' in action && nonActivityScoring && evidenceLock !== undefined) {
					decision = await nonActivityScoring.decide(db,head,assignment,action,evidenceLock);
				} else if (!('recognition' in action) && !('recordChange' in action) && activityScoring && scoringLocked) {
					decision = await activityScoring.decide(db,head,assignment,action);
				} else throw blocked();
				await lockRequestWorkloads(db,[assignment.managerId]);
				requireScopedGrant(await this.authority.reviewScope(db, actorId, assignment.scope, head));
				await closeRequestAssignment(db,assignment.id,'decision');
				await db.query(`UPDATE "RequestInformationPrompt" SET closure='decision',closed_at=clock_timestamp()
					WHERE request_id=$1 AND closed_at IS NULL`,[head.id]);
				const { rows:[stored] } = await db.query<{ decidedAt:Date }>(`INSERT INTO "ManagedRequestDecision"
					(request_id,revision,assignment_id,reviewer_id,outcome,disposition,reason,note,basis,effect_ref)
					VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) RETURNING decided_at AS "decidedAt"`,
				[head.id,head.revision,assignment.id,actorId,decision.outcome,decision.disposition,decision.reason,
					decision.note,JSON.stringify(decision.basis),decision.effectRef]);
				const changed = await advanceRequest(db,head,decision.outcome);
				await writeAudit(db,{ actorUserId:actorId,entityType:'ManagedRequest',entityId:head.id,action:`request.${action.kind}`,
					reason:decision.reason ?? undefined,before:receipt(head),after:{ ...receipt(changed),
						disposition:decision.disposition,effectRef:decision.effectRef } });
				await writeRequestNotice(db,changed,`${head.id}:${changed.version}`,action.kind,head.ownerId);
				const original = { ...receipt(changed),recordedAt:stored.decidedAt.toISOString() };
				await saveRequestReplay(db,replay,{ ...original,assignmentId:assignment.id },changed);
				return { replayed:false,original,current:original };
			}
			if (action.kind === 'open' && assignment) {
				const opened = head.status === 'pending_review' ? await advanceRequest(db, head, 'under_review') : head;
				const detail = await this.authority.prepareReview(db, opened, assignment);
				if (opened !== head) await auditRequest(db, actorId, 'open', opened, head);
				const original = { ...receipt(opened), recordedAt: new Date().toISOString() };
				await saveRequestReplay(db, replay, { ...original, assignmentId: assignment.id }, opened);
				return { replayed: false, original, current: original, kind: 'detail' as const, detail };
			}

			const existing = isManager ? assignment : await this.recheckOwnerAssignment(db, head, assignment);
			const changed = await this.changeRequest(db, actorId, head, existing, action);
			await auditRequest(db, actorId, action.kind, changed, head);
			const noticeTo = isManager ? head.ownerId : existing?.managerId;
			if (noticeTo) await writeRequestNotice(db, changed, `${head.id}:${changed.version}`, action.kind, noticeTo);
			const original = { ...receipt(changed), recordedAt: new Date().toISOString() };
			await saveRequestReplay(db, replay, { ...original, assignmentId: isManager ? existing?.id : undefined }, changed);
			return { replayed: false, original, current: original };
		});
	}

	private async closingAssignment(db: PoolClient, head: ManagedRequest, actorId: string): Promise<RequestAssignment | null> {
		if (!requestIsTerminal(head.status)) return null;
		const { rows: [row] } = await db.query<{
			id: string; activityId: string | null; facultyId: string; managerId: string; endReason: string;
		}>(
			`SELECT assignment_id::text AS id, activity_id AS "activityId", faculty_id AS "facultyId",
				 manager_id AS "managerId", end_reason AS "endReason"
			 FROM "ManagedRequestAssignment" WHERE request_id=$1
			 ORDER BY ended_at DESC NULLS LAST, assignment_id DESC LIMIT 1`, [head.id]
		);
		if (!row || row.managerId !== actorId || !['decision', 'withdrawal'].includes(row.endReason)) return null;
		return { id: row.id, managerId: actorId, scope: row.activityId === null
			? { kind: 'faculty', id: row.facultyId } : { kind: 'activity', id: row.activityId } };
	}

	private async recheckOwnerAssignment(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment | null) {
		if (!assignment) return null;
		const actor = await readRequestActor(db, assignment.managerId);
		let eligible = false;
		if (actor?.active && !actor.mustChangePassword && actor.roles.length === 1 && actor.roles[0] === 'manager' &&
			actor.permissions.includes('appeal.review')) {
			const grant = await this.authority.reviewScope(db, assignment.managerId, assignment.scope, head);
			eligible = grant === 'allowed';
		}
		if (eligible) return assignment;
		await lockRequestWorkloads(db, [assignment.managerId]);
		await closeRequestAssignment(db, assignment.id, 'scope_lost');
		return null;
	}

	private async changeRequest(db: PoolClient, actorId: string, head: ManagedRequest, assignment: RequestAssignment | null, action: RequestAction) {
		switch (action.kind) {
			case 'edit':
			case 'reply': {
				const prompt = await outstandingRequestPrompt(db, head.id);
				if (action.kind === 'edit') await this.authority.authorizeEdit(db, head, action.revision, action.contextToken);
				else if (!prompt || prompt.id !== action.promptId) return invalidState();
				const revision = head.revision + 1;
				const { rows: [previous] } = await db.query<Pick<RevisionInput, 'description' | 'proposedRule'>>(
					`SELECT description, proposed_rule AS "proposedRule" FROM "ManagedRequestRevision"
					 WHERE request_id=$1 AND revision=$2`, [head.id, head.revision]
				);
				await insertRevision(db, head, revision, action.kind, {
					...action.revision,
					description: action.revision.description ?? previous.description,
					proposedRule: action.revision.proposedRule === undefined ? previous.proposedRule : action.revision.proposedRule,
				});
				const requestId = publicRequestId(head);
				await promoteRequestEvidence(db, head, revision, action.kind === 'edit' ? { operation: 'edit', requestId }
					: { operation: 'reply', requestId, promptId: action.promptId }, action.revision.handles, action.revision.keep);
				if (action.kind === 'reply') {
					await db.query(`UPDATE "RequestInformationPrompt" SET closure='reply', closed_at=clock_timestamp(),
						reply_revision=$3, reply=$4 WHERE request_id=$1 AND prompt_id=$2`,
					[head.id, action.promptId, revision, action.reply]);
				}
				return advanceRequest(db, head, !assignment ? 'pending_assignment'
					: prompt && action.kind === 'edit' ? 'additional_information_required' : 'pending_review', revision);
			}
			case 'prompt':
				if (head.status !== 'under_review' || !assignment) return invalidState();
				await db.query(`INSERT INTO "RequestInformationPrompt"(request_id,asked_revision,assignment_id,manager_id,note)
					VALUES($1,$2,$3,$4,$5)`, [head.id, head.revision, assignment.id, assignment.managerId, action.note]);
				return advanceRequest(db, head, 'additional_information_required');
			case 'reject':
			case 'withdraw': {
				const isReject = action.kind === 'reject';
				if (isReject && (!assignment || (head.status !== 'under_review' && head.status !== 'additional_information_required'))) {
					return invalidState();
				}
				if (assignment) {
					await lockRequestWorkloads(db, [assignment.managerId]);
					await closeRequestAssignment(db, assignment.id, isReject ? 'decision' : 'withdrawal');
					if (isReject) {
						const duplicate = action.duplicate;
						if (duplicate) {
							const evidence = await db.query(`SELECT 1 FROM "ManagedRequestRevisionEvidence" e
								JOIN "ManagedRequestEvidencePayload" p USING(evidence_id)
								WHERE e.request_id=$1 AND e.revision=$2 AND e.evidence_id=ANY($3::bigint[])`,
							[head.id,head.revision,duplicate.evidenceIds]);
							if (!duplicate.evidenceIds.length || evidence.rowCount !== duplicate.evidenceIds.length) requestNotFound();
							if (duplicate.relatedResultRef &&
								!await this.authority.authorizeDuplicate?.(db, actorId, head, duplicate.relatedResultRef)) requestUnavailable();
						}
						await db.query(`INSERT INTO "ManagedRequestDecision"
							(request_id,revision,assignment_id,reviewer_id,outcome,disposition,reason,basis)
							VALUES($1,$2,$3,$4,'rejected',$5,$6,$7::jsonb)`,
						[head.id, head.revision, assignment.id, assignment.managerId, duplicate ? 'duplicate' : 'ordinary_rejection',
							action.reason, duplicate ? JSON.stringify(duplicate) : null]);
					}
				}
				await db.query(`UPDATE "RequestInformationPrompt" SET closure=$2,closed_at=clock_timestamp()
					WHERE request_id=$1 AND closed_at IS NULL`, [head.id, isReject ? 'decision' : 'withdrawal']);
				return advanceRequest(db, head, isReject ? 'rejected' : 'withdrawn');
			}
			default: return invalidState();
		}
	}
}
