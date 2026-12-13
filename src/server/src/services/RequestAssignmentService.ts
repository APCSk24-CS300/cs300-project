import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestUnavailable, type RequestScope } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { addRequestAssignment, closeRequestAssignment, dueRequestRouting, leastLoadedRequestManager,
	lockRequestWorkloads, scheduleRequestRouting } from '../repositories/RequestAssignmentRepository.ts';
import { advanceRequest, currentRequestAssignment, outstandingRequestPrompt,
	readManagedRequest, requestIsTerminal, writeRequestNotice,
	type ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';

export type RoutingSnapshot = { scope: RequestScope; managerIds: readonly string[] } |
	{ scope: null; reason: 'no_membership' | 'unsupported_history' };
/** The owner adapter must hold the current scope and eligible account facts through commit. */
export type RequestRoutingProvider = (db: PoolClient, head: ManagedRequest) => Promise<RoutingSnapshot | null>;

function assignmentCause(head: ManagedRequest, cause: string) {
	return head.kind === 'non_activity_score_appeal' ? 'semester_faculty:' + cause : cause;
}

/** Start with the authorized Requests composition. The next batch starts after the current one completes. */
export function startRequestAssignmentWorker(service: RequestAssignmentService, intervalMs: number, limit: number,
	reportError: (error: unknown) => void) {
	if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2147483647 ||
		!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Invalid routing worker configuration');
	let stopped = false;
	let timer: ReturnType<typeof setTimeout>;
	const tick = async () => {
		try { await service.retryDue(limit); }
		catch (error) { reportError(error); }
		finally { if (!stopped) timer = setTimeout(() => void tick(), intervalMs); }
	};
	void tick();
	return () => { stopped = true; clearTimeout(timer); };
}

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
		if (!result) return null;
		if (!result.scope) return result;
		if ((head.activityId === null ? result.scope.kind !== 'faculty'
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
		if (!snapshot.scope) {
			await scheduleRequestRouting(db, head.id, this.options.pollSeconds);
			return head;
		}
		await lockRequestWorkloads(db, snapshot.managerIds);
		await this.revalidate(db, head, snapshot);
		const manager = await leastLoadedRequestManager(db, snapshot.managerIds);
		await scheduleRequestRouting(db, head.id, this.options.pollSeconds);
		if (!manager) return head;
		await addRequestAssignment(db, head.id, manager, snapshot.scope, assignmentCause(head, 'initial_filing'));
		const assigned = await advanceRequest(db, head, 'pending_review');
		await writeRequestNotice(db, assigned, `${head.id}:${assigned.version}`, 'assigned', manager);
		return assigned;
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
		if (!snapshot.scope) {
			if (current) {
				await lockRequestWorkloads(db, [current.managerId]);
				await closeRequestAssignment(db, current.id, 'scope_lost');
				await advanceRequest(db, head, 'pending_assignment');
			}
			return;
		}
		if (current && current.scope.kind === snapshot.scope.kind && current.scope.id === snapshot.scope.id &&
			snapshot.managerIds.includes(current.managerId)) return;
		await lockRequestWorkloads(db, current ? [current.managerId, ...snapshot.managerIds] : snapshot.managerIds);
		await this.revalidate(db, head, snapshot);
		if (current) await closeRequestAssignment(db, current.id, 'scope_lost');
		const manager = await leastLoadedRequestManager(db, snapshot.managerIds);
		if (!manager) {
			if (current) await advanceRequest(db, head, 'pending_assignment');
			return;
		}
		await addRequestAssignment(db, head.id, manager, snapshot.scope, assignmentCause(head, current ? 'scope_lost' : 'retry'));
		const prompt = await outstandingRequestPrompt(db, head.id);
		const assigned = await advanceRequest(db, head, prompt ? 'additional_information_required' : 'pending_review');
		await writeRequestNotice(db, assigned, `${head.id}:${assigned.version}`, 'assigned', manager);
	}

	private async revalidate(db: PoolClient, head: ManagedRequest, prior: Extract<RoutingSnapshot, { scope: RequestScope }>) {
		const now = await this.snapshot(db, head);
		if (!now?.scope || now.scope.kind !== prior.scope.kind || now.scope.id !== prior.scope.id ||
			now.managerIds.length !== prior.managerIds.length || now.managerIds.some((id, index) => id !== prior.managerIds[index])) {
			requestUnavailable();
		}
	}
}
