import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ManagedRequest, RequestAssignment } from './RequestWorkflowRepository.ts';

type Subject = { actor: string; student: string; semester: string | null };
type Scope = Subject & (
	{ operation: 'assessment'; faculty: string } |
	{ operation: 'student_subject' | 'owned_score' } |
	{ operation: 'request_read' | 'request_approve'; request: string; assignment: string; revision: number; version: number }
);

/** The origin with existing private RLS requires an authenticated scoring scope. */
export async function privateScoringScopeRequired(db: PoolClient, assessment = false) {
	const { rows: [row] } = await db.query<{ required: boolean }>(
		'SELECT coalesce(row_security_active(to_regclass($1)), false) AS required',
		[assessment ? 'public."TrainingAssessmentContext"' : 'public."TrainingPolicyEvidence"']);
	return row.required;
}

/**
 * Only trusted service code calls this, after endpoint authentication and live
 * subject/assignment checks on this client. PostgreSQL treats the settings as
 * untrusted bytes until the MAC, role, database, backend and transaction match.
 */
export async function bindPrivateScoringScope(db: PoolClient, scope: Scope) {
	const assessment = scope.operation === 'assessment';
	if (!await privateScoringScopeRequired(db, assessment)) return true;
	const key = process.env.D3_SCORING_SCOPE_KEY;
	if (!key || !/^[a-f0-9]{64}$/i.test(key)) return false;
	const { rows: [binding] } = await db.query<{
		database: string; role: string; sessionRole: string; pid: string; transaction: string; expires: string;
		verifier: boolean;
	}>(`
		SELECT current_database() AS database, current_user AS role, session_user AS "sessionRole",
			pg_backend_pid()::text AS pid, pg_current_xact_id()::text AS transaction,
			(floor(extract(epoch FROM statement_timestamp()))::bigint + 120)::text AS expires,
			to_regprocedure('public.phase_d_scoring_claims()') IS NOT NULL AS verifier`);
	if (!binding.verifier || binding.role !== binding.sessionRole ||
		binding.role !== (assessment ? 'app_runtime' : 'phase_c_requests')) return false;
	const { database, role, pid, transaction, expires } = binding;
	const message = JSON.stringify({ purpose:'myhcmus-private-scoring-v1', database, role, pid, transaction, expires, ...scope });
	const signature = createHmac('sha256', Buffer.from(key,'hex')).update(message).digest('hex');
	await db.query(`SELECT set_config('myhcmus.scoring_scope',$1,true), set_config('myhcmus.scoring_scope_mac',$2,true)`,
		[message,signature]);
	const result = assessment
		? await db.query<{ allowed: boolean }>('SELECT public.phase_d_assessment_write_scope($1,$2,$3) AS allowed',
			[scope.student,scope.semester,scope.actor])
		: await db.query<{ allowed: boolean }>('SELECT public.phase_d_request_scoring_scope() IS NOT NULL AS allowed');
	return result.rows[0].allowed;
}

export function bindRequestScoringScope(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, approve = false) {
	return bindPrivateScoringScope(db, {
		operation:approve ? 'request_approve' : 'request_read', actor:assignment.managerId,
		student:head.ownerId, semester:String(head.semesterId), request:head.id, assignment:assignment.id, revision:head.revision,
		version:head.version,
	});
}
