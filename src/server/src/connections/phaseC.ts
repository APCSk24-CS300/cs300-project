import { Pool } from 'pg';
import config from '../config/config.ts';
import { FacultyAuthority } from '../services/FacultyAuthority.ts';
import { FacultyAuthorityPublisher } from '../services/FacultyAuthorityPublisher.ts';
import { SemesterPolicyPublisher } from '../services/SemesterPolicyPublisher.ts';
import { normalRequests } from '../services/NormalRequests.ts';
import type { RecognitionApprovalAuthority } from '../services/RecognitionApproval.ts';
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

type VerifiedOccurrence = NonNullable<Awaited<ReturnType<RecognitionApprovalAuthority>>> & {
	requestId:string; requestRevision:number; studentId:string;
};

/** Read the issuer-verified facts for an exact submitted revision from trusted backend configuration. */
function configuredRecognition(): RecognitionApprovalAuthority | undefined {
	const source = process.env.PHASE_D_VERIFIED_RECOGNITIONS;
	if (!source) return undefined;
	const entries: unknown = JSON.parse(source);
	const nonempty = (value: unknown) => typeof value === 'string' && value.trim() === value && value.length > 0;
	if (!Array.isArray(entries) || !entries.every(entry => entry &&
		['requestId','studentId','occurrenceRef','occurredAt','revision'].every(key => nonempty(entry[key])) &&
		Number.isSafeInteger(entry.requestRevision) && entry.requestRevision > 0 &&
		(entry.legacyCategory === undefined || ['volunteering','academic','other'].includes(entry.legacyCategory)) &&
		Array.isArray(entry.choices) && entry.choices.length && entry.choices.every((choice: VerifiedOccurrence['choices'][number]) =>
			choice && nonempty(choice.ruleKey) && nonempty(choice.criterionId) && nonempty(choice.policyVersionId) &&
			(choice.requiredSessionsMet === undefined || typeof choice.requiredSessionsMet === 'boolean')))) {
		throw new Error('Invalid configured verified Recognition occurrences');
	}
	const byRevision = new Map<string,VerifiedOccurrence>();
	for (const entry of entries as VerifiedOccurrence[]) {
		const key = JSON.stringify([entry.requestId,entry.requestRevision,entry.studentId]);
		if (byRevision.has(key)) throw new Error('Duplicate configured Recognition revision');
		byRevision.set(key,entry);
	}
	return async (_db,{ head }) => byRevision.get(JSON.stringify([head.id,head.revision,head.ownerId])) ?? null;
}

const approvals = publisherPool ? approvedPolicies() : null;
export const trainingAdministration = publisherPool && officeId ? {
	faculty:new FacultyAuthorityPublisher(publisherPool, { managerAssignments:null, academicFacts:null }, officeId),
	policy:new SemesterPolicyPublisher(publisherPool,null,async () => approvals),
} : undefined;

export const requestRuntime = requestsPool && facultyAuthority
	? normalRequests(requestsPool,DbConnection.pool,facultyAuthority,config.jwt.secret,configuredRecognition()) : undefined;

export const closePhaseCConnections = () => Promise.all([publisherPool?.end(),requestsPool?.end()]);
