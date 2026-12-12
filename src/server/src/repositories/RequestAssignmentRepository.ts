import type { PoolClient } from 'pg';
import { requestUnavailable, type RequestScope } from '../middleware/RequireRequestAccess.ts';

export async function lockRequestWorkloads(db: PoolClient, managers: readonly string[]) {
	const ids = [...new Set(managers)];
	if (ids.length === 0) return;
	const locked = await db.query(`SELECT user_id FROM "Manager" WHERE user_id=ANY($1::text[])
		ORDER BY user_id COLLATE "C" FOR UPDATE`, [ids]);
	if (locked.rowCount !== ids.length) requestUnavailable();
}

export async function leastLoadedRequestManager(db: PoolClient, managers: readonly string[]) {
	if (managers.length === 0) return null;
	return (await db.query<{ id: string }>(`SELECT m.user_id AS id FROM "Manager" m
		LEFT JOIN "ManagedRequestAssignment" a ON a.manager_id=m.user_id AND a.ended_at IS NULL
		WHERE m.user_id=ANY($1::text[]) GROUP BY m.user_id
		ORDER BY count(a.assignment_id), m.user_id COLLATE "C" LIMIT 1`, [managers])).rows[0].id;
}

export async function addRequestAssignment(db: PoolClient, requestId: string, managerId: string, scope: RequestScope,
	origin: { cause: string } | { administratorId: string }) {
	await db.query(`INSERT INTO "ManagedRequestAssignment"
		(request_id,manager_id,activity_id,faculty_id,origin,actor_id,system_cause) VALUES($1,$2,$3,$4,$5,$6,$7)`,
	[requestId, managerId, scope.kind === 'activity' ? scope.id : null, scope.kind === 'faculty' ? scope.id : null,
		'cause' in origin ? 'automatic' : 'manual', 'administratorId' in origin ? origin.administratorId : null,
		'cause' in origin ? origin.cause : null]);
}

export async function closeRequestAssignment(db: PoolClient, id: string, reason: string) {
	await db.query(`UPDATE "ManagedRequestAssignment" SET ended_at=clock_timestamp(),end_reason=$2
		WHERE assignment_id=$1 AND ended_at IS NULL`, [id, reason]);
}

export async function scheduleRequestRouting(db: PoolClient, id: string, delay: number, unavailable = false) {
	await db.query(`UPDATE "ManagedRequest" SET next_routing_at=clock_timestamp()+make_interval(secs => $2),
		routing_failures=CASE WHEN $3 THEN least(routing_failures + 1, 20) ELSE 0 END
		WHERE request_id=$1`, [id, delay, unavailable]);
}

export async function dueRequestRouting(db: PoolClient, limit: number) {
	return (await db.query<{ id: string; version: number; failures: number }>(`SELECT
		CASE WHEN appeal_id IS NULL THEN 'm-' || request_id::text ELSE appeal_id::text END AS id,
		version, routing_failures AS failures FROM "ManagedRequest"
		WHERE next_routing_at <= clock_timestamp() AND appeal_id IS NULL
		ORDER BY next_routing_at, request_id LIMIT $1`, [limit])).rows;
}
