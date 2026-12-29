import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ManagedRequest, RequestAssignment } from './RequestWorkflowRepository.ts';

type Subject = { actor: string; student: string; semester: string | null };
type LifecycleScope = { operation: 'lifecycle_scan' } |
	{ operation: 'lifecycle_subject' | 'lifecycle_finalize'; student: string; semester: string };
type ActivityClosureScope = { operation: 'activity_closure'; activity: string; actor: string; reviewToken?: string };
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
type EvidenceScope = { operation:'evidence_stage'; actor:string } |
 { operation:'evidence_read'; actor:string; request:string; revision:number; evidence:string };
async function bindSignedScope(db: PoolClient, scope: Scope | EvidenceScope | StaffScoringScope | LifecycleScope | ActivityClosureScope, expectedRole: string) {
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
		binding.role !== expectedRole) return false;
	const { database, role, pid, transaction, expires } = binding;
	const message = JSON.stringify({ purpose:'myhcmus-private-scoring-v1', database, role, pid, transaction, expires, ...scope });
	if (Buffer.byteLength(message,'utf8') > (scope.operation==='staff_scoring' ? 4194304 : 2048)) return false;
 const signature = createHmac('sha256', Buffer.from(key,'hex')).update(message).digest('hex');
	await db.query(`SELECT set_config('myhcmus.scoring_scope',$1,true), set_config('myhcmus.scoring_scope_mac',$2,true)`,
		[message,signature]);
 return true;
}
export async function bindTrainingScoreLifecycleScope(db: PoolClient, scope: LifecycleScope) {
	if (!await bindSignedScope(db,scope,'app_runtime')) return false;
	const { rows: [row] } = await db.query<{ allowed: boolean }>(
		"SELECT public.phase_d_scoring_claims()->>'operation'=$1 AS allowed",[scope.operation]);
	return row?.allowed === true;
}
export function bindActivityClosureScope(db: PoolClient, actor: string, activity: string, reviewToken?: string) {
	return bindSignedScope(db,{ operation:'activity_closure',activity,actor,reviewToken },'app_runtime');
}
export async function bindSharedEvidenceScope(db: PoolClient, scope: EvidenceScope) {
 if (!await bindSignedScope(db,scope,'app_runtime')) return false;
 const { rows:[result] }=await db.query<{ allowed:boolean }>('SELECT public.phase_d_scoring_claims() IS NOT NULL AS allowed');
 return result.allowed;
}
export async function bindPrivateScoringScope(db: PoolClient, scope: Scope) {
 const assessment = scope.operation === 'assessment';
 if (!await privateScoringScopeRequired(db, assessment)) return true;
 if (!await bindSignedScope(db,scope,'app_runtime')) return false;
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

// The existing backend has already authorized the cohort on this transaction.
// The claim permits integrity reads for those students across terms, not API disclosure.
type StaffScoringScope = { operation:'staff_scoring'|'staff_report'; students:string[]; actor:string|null };
export async function bindF7ScoringSubjects(db:PoolClient, students:readonly string[],
 operation:StaffScoringScope['operation']='staff_scoring',actor:string|null=null) {
 if (!await privateScoringScopeRequired(db)) return;
 const unique=[...new Set(students)].sort();
 const {rows:[existing]}=await db.query<{ claim:{operation?:string;student?:string}|null }>('SELECT public.phase_d_scoring_claims() AS claim');
 // UC-33 calls the native UC-22 lifecycle on the approval transaction. Never overwrite its signed Request.
 if (existing.claim?.operation==='request_read'||existing.claim?.operation==='request_approve') {
  if (unique.every(id=>id===existing.claim?.student)) return;
  throw new Error('Request scoring scope cannot be widened');
 }
 if (operation==='staff_report' && unique.length!==1) throw new Error('A report read requires one subject');
 if (!await bindSignedScope(db,{operation,students:unique,actor},'app_runtime') ||
     !(await db.query('SELECT public.phase_d_scoring_claims() IS NOT NULL AS allowed')).rows[0].allowed)
  throw new Error('Authorized F7 scoring scope is unavailable');
}
// Caller must hold the existing activity authority. Include historical registrations and existing awards,
// not just currently eligible participants. Selected additional-award subjects follow the current F7 rules.
export async function bindF7ActivityScoringSubjects(db:PoolClient,actor:string,activityId:string,selected:readonly string[]=[]){
 if (!await privateScoringScopeRequired(db)) return;
 const {rows}=await db.query<{id:string}>(`SELECT user_id AS id FROM "Registration" WHERE activity_id=$1
 UNION SELECT student_user_id AS id FROM "TrainingEvidenceState" WHERE activity_id=$1
 UNION SELECT user_id AS id FROM "Student" WHERE user_id=ANY($2::text[])`,[activityId,selected]);
 await bindF7ScoringSubjects(db,rows.map(row=>row.id),'staff_scoring',actor);
}
