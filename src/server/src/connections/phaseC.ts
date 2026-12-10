import { Pool } from 'pg';
import config from '../config/config.ts';
import { FacultyAuthority } from '../services/FacultyAuthority.ts';
import { FacultyAuthorityPublisher } from '../services/FacultyAuthorityPublisher.ts';
import { SemesterPolicyPublisher } from '../services/SemesterPolicyPublisher.ts';
import { normalRequests } from '../services/NormalRequests.ts';
import DbConnection from './db.ts';

const officeId = process.env.STUDENT_AFFAIRS_OFFICE_ID?.trim();
export const facultyAuthority = officeId ? new FacultyAuthority(officeId) : undefined;

type VerifyApproval = ConstructorParameters<typeof SemesterPolicyPublisher>[2];
type Approvals = Awaited<ReturnType<VerifyApproval>>;

function phasePool(user: 'phase_c_publisher' | 'phase_c_requests', password: string | undefined) {
	if (!officeId || !password) return undefined;
	const pool = new Pool({ host:config.db.dbHost,port:config.db.dbPort,database:config.db.dbName,ssl:config.db.ssl,user,password });
	pool.on('error', () => console.error('Phase C database connection disconnected'));
	return pool;
}
const publisherPool = phasePool('phase_c_publisher',process.env.PHASE_C_PUBLISHER_PASSWORD);
const requestsPool = phasePool('phase_c_requests',process.env.PHASE_C_REQUESTS_PASSWORD);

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

const approvals = publisherPool ? approvedPolicies() : null;
export const trainingAdministration = publisherPool && officeId ? {
	faculty:new FacultyAuthorityPublisher(publisherPool, { managerAssignments:null, academicFacts:null }, officeId),
	policy:new SemesterPolicyPublisher(publisherPool,null,async () => approvals),
} : undefined;

function recognitionRuleMapping() {
	const value: unknown = JSON.parse(process.env.PHASE_C_RECOGNITION_RULES ?? '{}');
	if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.entries(value).every(([category,keys]) =>
		/^[1-9]\d*$/.test(category) && Array.isArray(keys) && keys.every(key => typeof key === 'string' && key.trim()))) {
		throw new Error('Invalid Activity category to Recognition rule mapping');
	}
	return value as Record<string,readonly string[]>;
}
export const requestRuntime = requestsPool && facultyAuthority
	? normalRequests(requestsPool,DbConnection.pool,facultyAuthority,config.jwt.secret,recognitionRuleMapping()) : undefined;

export const closePhaseCConnections = () => Promise.all([publisherPool?.end(),requestsPool?.end()]);
