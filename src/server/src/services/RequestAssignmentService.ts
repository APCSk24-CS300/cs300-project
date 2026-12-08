import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestNotFound, RequestError, requestUnavailable, requireRequestActor, requireRequestRouting,
	type RequestScope, type ScopedGrant } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { addRequestAssignment, closeRequestAssignment, dueRequestRouting, leastLoadedRequestManager,
	lockRequestWorkloads, scheduleRequestRouting } from '../repositories/RequestAssignmentRepository.ts';
import { advanceRequest, currentRequestAssignment, lockRequestReplay, outstandingRequestPrompt, publicRequestId,
	readManagedRequest, requestFingerprint, requestIsTerminal, saveRequestReplay, writeRequestNotice,
	type ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';

export type RoutingSnapshot = { scope: RequestScope; managerIds: readonly string[] };
/** The owner adapter must hold the current scope and eligible account facts through commit. */
export type RequestRoutingProvider = (db: PoolClient, head: ManagedRequest) => Promise<RoutingSnapshot | null>;
export type AdministratorGrant = (db: PoolClient, actor: string, head: ManagedRequest, scope: RequestScope) => Promise<ScopedGrant>;
type AssignmentReceipt = { requestId: string; version: number; managerId: string; status?: ManagedRequest['status']; recordedAt?: string };

export class RequestAssignmentService {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly resolve: RequestRoutingProvider;
	private readonly options: { pollSeconds: number; maxBackoffSeconds: number };

	constructor(pool: Pick<Pool, 'connect'>, resolve: RequestRoutingProvider,
		options: { pollSeconds: number; maxBackoffSeconds: number }) {
		const { pollSeconds, maxBackoffSeconds } = options;
		if (!Number.isInteger(pollSeconds) || !Number.isInteger(maxBackoffSeconds) ||
			pollSeconds < 1 || maxBackoffSeconds < pollSeconds || maxBackoffSeconds > 2147483647) {
			throw new RangeError('Invalid routing retry configuration');
		}
		this.pool = pool;
		this.resolve = resolve;
		this.options = options;
	}

	private async snapshot(db: PoolClient, head: ManagedRequest) {
		const result = await this.resolve(db, head);
		if (!result || (head.activityId === null ? result.scope.kind !== 'faculty'
			: result.scope.kind !== 'activity' || result.scope.id !== head.activityId)) return null;
		const managerIds: string[] = [];
		for (const id of [...new Set(result.managerIds)].sort()) {
			const actor = await readRequestActor(db, id);
			if (actor?.active && !actor.mustChangePassword && actor.roles.length === 1 && actor.roles[0] === 'manager' &&
				actor.permissions.includes('appeal.review')) managerIds.push(id);
		}
		return { ...result, managerIds };
	}

	async routeInitial(db: PoolClient, head: ManagedRequest) {
		const snapshot = await this.snapshot(db, head) ?? requestUnavailable();
		await lockRequestWorkloads(db, snapshot.managerIds);
		const manager = await leastLoadedRequestManager(db, snapshot.managerIds);
		await scheduleRequestRouting(db, head.id, this.options.pollSeconds);
		if (!manager) return head;
		await addRequestAssignment(db, head.id, manager, snapshot.scope, { cause: 'initial_filing' });
		const assigned = await advanceRequest(db, head, 'pending_review');
		await writeRequestNotice(db, assigned, `${head.id}:${assigned.version}`, 'assigned', manager);
		return assigned;
	}

	async manuallyAssign(actorId: string, requestId: string, key: string,
		input: { expectedVersion: number; managerId: string; reason: string }, authorize: AdministratorGrant) {
		const reason = input.reason.trim();
		if (!reason) throw new RequestError(422, 'VALIDATION_FAILED', 'Provide an assignment reason');
		return withTransaction(this.pool, async db => {
			const actor = await readRequestActor(db, actorId);
			requireRequestActor(actor, 'administrator');
			const observed = await readManagedRequest(db, requestId) ?? requestNotFound();
			const routing = await this.snapshot(db, observed) ?? requestUnavailable();
			requireRequestRouting(actor, await authorize(db, actorId, observed, routing.scope));
			const head = await readManagedRequest(db, requestId, true) ?? requestNotFound();
			const replay = { actorId, operation: 'manually_assign', target: `request:${head.id}`, key,
				fingerprint: requestFingerprint({ ...input, reason }) };
			const existing = await lockRequestReplay<AssignmentReceipt>(db, replay);
			if (existing) return { replayed: true, original: existing, version: head.version,
				current: { requestId:publicRequestId(head),version:head.version,status:head.status,
					recordedAt:existing.recordedAt ?? head.submittedAt.toISOString() } };
			if (input.expectedVersion !== head.version || observed.version !== head.version) {
				throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the current request');
			}
			if (head.appealId !== null || requestIsTerminal(head.status)) {
				throw new RequestError(409, 'INVALID_STATE', 'The request cannot be reassigned');
			}
			if (!routing.managerIds.includes(input.managerId)) return requestNotFound();
			const current = await currentRequestAssignment(db, head.id);
			let changed = head;
			if (current?.managerId !== input.managerId || current.scope.kind !== routing.scope.kind || current.scope.id !== routing.scope.id) {
				await lockRequestWorkloads(db, current ? [current.managerId, input.managerId] : [input.managerId]);
				if (current) await closeRequestAssignment(db, current.id, 'manual_reassignment');
				await addRequestAssignment(db, head.id, input.managerId, routing.scope, { administratorId: actorId });
				const prompt = await outstandingRequestPrompt(db, head.id);
				changed = await advanceRequest(db, head, prompt ? 'additional_information_required' : 'pending_review');
				await scheduleRequestRouting(db, head.id, this.options.pollSeconds);
				await writeAudit(db, { actorUserId: actorId, entityType: 'ManagedRequest', entityId: head.id,
					action: 'request.manually_assign', reason, before: { assignee: current?.managerId ?? null },
					after: { assignee: input.managerId, version: changed.version } });
				await writeRequestNotice(db, changed, `${head.id}:${changed.version}`, 'assigned', input.managerId);
			}
			const original = { requestId: publicRequestId(head), version: changed.version, managerId: input.managerId,
				status:changed.status,recordedAt:new Date().toISOString() };
			await saveRequestReplay(db, replay, original, changed);
			const { managerId: _manager, ...snapshot } = original;
			return { replayed: false, original, version: changed.version, current:snapshot };
		});
	}

	async context(actorId: string, requestId: string, authorize: AdministratorGrant) {
		return withTransaction(this.pool, async db => {
			const user = await readRequestActor(db,actorId);
			requireRequestActor(user,'administrator');
			const head = await readManagedRequest(db,requestId,true) ?? requestNotFound();
			const routing = await this.snapshot(db,head) ?? requestUnavailable();
			requireRequestRouting(user,await authorize(db,actorId,head,routing.scope));
			const assigned = await currentRequestAssignment(db,head.id);
			const { rows } = await db.query<{ id:string; label:string }>(
				`SELECT user_id AS id,full_name AS label FROM "User" WHERE user_id=ANY($1::text[]) ORDER BY full_name,user_id`,
				[requestIsTerminal(head.status) ? [] : routing.managerIds]);
			return { requestId:publicRequestId(head),status:head.status,version:head.version,assignedManagerId:assigned?.managerId ?? null,
				eligibleManagers:rows };
		});
	}

	/** Call from a controlled runner. Each item gets its own transaction and rechecks its due time. */
	async retryDue(limit: number) {
		if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Invalid routing batch size');
		const candidates = await withTransaction(this.pool, db => dueRequestRouting(db, limit));
		const result = { processed: 0, unavailable: 0 };
		for (const candidate of candidates) {
			const outcome = await withTransaction(this.pool, async db => {
				const observed = await readManagedRequest(db, candidate.id);
				if (!observed || requestIsTerminal(observed.status)) return 'skipped';
				const snapshot = await this.snapshot(db, observed);
				const head = await readManagedRequest(db, candidate.id, true);
				if (!head || head.version !== observed.version || requestIsTerminal(head.status) || head.appealId !== null) return 'skipped';
				const due = await db.query('SELECT 1 FROM "ManagedRequest" WHERE request_id=$1 AND next_routing_at <= clock_timestamp()', [head.id]);
				if (!due.rowCount) return 'skipped';
				if (!snapshot) {
					const backoff = Math.min(this.options.maxBackoffSeconds, this.options.pollSeconds * 2 ** candidate.failures);
					await scheduleRequestRouting(db, head.id, backoff, true);
					return 'unavailable';
				}
				await this.reconcile(db, head, snapshot);
				return 'processed';
			});
			if (outcome !== 'skipped') result[outcome]++;
		}
		return result;
	}

	private async reconcile(db: PoolClient, head: ManagedRequest, snapshot: RoutingSnapshot) {
		const current = await currentRequestAssignment(db, head.id);
		await scheduleRequestRouting(db, head.id, this.options.pollSeconds);
		if (current && current.scope.kind === snapshot.scope.kind && current.scope.id === snapshot.scope.id &&
			snapshot.managerIds.includes(current.managerId)) return;
		await lockRequestWorkloads(db, current ? [current.managerId, ...snapshot.managerIds] : snapshot.managerIds);
		if (current) await closeRequestAssignment(db, current.id, 'scope_lost');
		const manager = await leastLoadedRequestManager(db, snapshot.managerIds);
		if (!manager) {
			if (current) await advanceRequest(db, head, 'pending_assignment');
			return;
		}
		await addRequestAssignment(db, head.id, manager, snapshot.scope, { cause: current ? 'scope_lost' : 'retry' });
		const prompt = await outstandingRequestPrompt(db, head.id);
		const assigned = await advanceRequest(db, head, prompt ? 'additional_information_required' : 'pending_review');
		await writeRequestNotice(db, assigned, `${head.id}:${assigned.version}`, 'assigned', manager);
	}
}
