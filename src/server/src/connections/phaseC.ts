import config from '../config/config.ts';
import { FacultyAuthority } from '../services/FacultyAuthority.ts';
import { FacultyAuthorityPublisher } from '../services/FacultyAuthorityPublisher.ts';
import { SemesterPolicyPublisher } from '../services/SemesterPolicyPublisher.ts';
import { normalRequests } from '../services/NormalRequests.ts';
import DbConnection from './db.ts';

/** Match the effective and session role contract used by private scoring scopes. */
export async function verifyRestrictedRuntime() {
	try {
		const { rows:[identity] } = await DbConnection.pool.query<{ role: string; sessionRole: string }>(`
			SELECT current_user AS role, session_user AS "sessionRole"`);
		return identity?.role === 'app_runtime' && identity.sessionRole === identity.role;
	} catch (error) {
		console.error('[DB] Restricted runtime verification failed', error instanceof Error ? error.name : 'unknown');
		return false;
	}
}

const officeId = process.env.STUDENT_AFFAIRS_OFFICE_ID?.trim();
export const facultyAuthority = officeId ? new FacultyAuthority(officeId) : undefined;

type VerifyApproval = ConstructorParameters<typeof SemesterPolicyPublisher>[2];
type Approvals = Awaited<ReturnType<VerifyApproval>>;

// Explicit opt-in preserves a separately disabled publication feature without a second DB login.
const publisherEnabled = !!officeId && process.env.PHASE_C_PUBLISHER_ENABLED === 'true';
const requestsEnabled = !!officeId && process.env.PHASE_C_REQUESTS_ENABLED === 'true';

function approvedPolicies(): Approvals {
	const source = process.env.PHASE_C_APPROVED_POLICIES;
	if (!source) return null;
	const approvals: unknown = JSON.parse(source);
	if (!Array.isArray(approvals) || !approvals.every(approval => approval && typeof approval === 'object' &&
		['policyKey','interpretationRevision','approvalRef','approvedBy','approvedAt','applicableFromSemesterId'].every(
			key => typeof approval[key] === 'string') &&
		(approval.designatedSemesterId === undefined || typeof approval.designatedSemesterId === 'string'))) {
		throw new Error('Invalid configured Training Policy approval set');
	}
	return approvals as Approvals;
}

const approvals = publisherEnabled ? approvedPolicies() : null;
export const trainingAdministration = publisherEnabled && officeId ? {
	faculty:new FacultyAuthorityPublisher(DbConnection.pool, { managerAssignments:null, academicFacts:null }, officeId),
	policy:new SemesterPolicyPublisher(DbConnection.pool,null,async () => approvals),
} : undefined;

export const requestRuntime = requestsEnabled && facultyAuthority
	? normalRequests(DbConnection.pool,DbConnection.pool,facultyAuthority,config.jwt.secret) : undefined;

export const closePhaseCConnections = async () => {};
