import type { Pool, PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { once } from 'node:events';
import { RequestAssignmentService } from '../../src/services/RequestAssignmentService.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { RecognitionFilingService, type RecognitionReferences } from '../../src/services/RecognitionFilingService.ts';
import { StudentRequestReadService } from '../../src/services/StudentRequestReadService.ts';
import { AppealFilingService, readActivityAppealResult, type AppealAuthority } from '../../src/services/AppealFilingService.ts';
import { FacultyAppealWindowService } from '../../src/services/FacultyAppealWindowService.ts';
import { RequestEditContext, StudentRequestMutationService } from '../../src/services/StudentRequestMutationService.ts';
import { RequestReviewService, RequestDecisionService } from '../../src/services/RequestReviewService.ts';
import { RequestWorkflowService } from '../../src/services/RequestWorkflowService.ts';
import { ActivityAppealApproval } from '../../src/services/ActivityAppealApproval.ts';
import { NonActivityAppealApproval, type NonActivityAppealAuthority } from '../../src/services/NonActivityAppealApproval.ts';
import { RecognitionApproval, type RecognitionApprovalAuthority } from '../../src/services/RecognitionApproval.ts';
import type { RequestScopeProvider } from '../../src/middleware/RequireRequestAccess.ts';
import { assertMatchesContract } from './openapiContract.ts';
import { PDF } from './fileBytes.ts';

export const defaultReferences: RecognitionReferences = {
	semester: { id: '1', label: 'Q1 2026–2027' }, revision: 'fixture-1',
	categories: [{ id: 'community', label: 'Community service / Hoạt động cộng đồng' }, { id: 'academic', label: 'Academic / Học thuật' }],
	rules: [{ rule: { policyKey: 'fixture-policy', ruleKey: 'fixture-rule' }, label: 'Community participation' }],
};

export async function requestRecognitionHttp(pool: Pool, options: {
	configured?: boolean; port?: number; lifecycle?: boolean; activityApproval?: boolean;
	nonActivityApproval?: NonActivityAppealAuthority; filingSubjects?: AppealAuthority['subjects'];
	recognitionApproval?: RecognitionApprovalAuthority;
	ownedTrainingPolicy?: boolean;
} = {}) {
	process.env.JWT_SECRET ||= 'local-recognition-test-secret';
	// These fixtures supply their own providers or exercise the unconfigured routes.
	process.env.STUDENT_AFFAIRS_OFFICE_ID = ' ';
	const { createApp } = await import('../../src/app.ts');
	const { AdminAccessRepository } = await import('../../src/repositories/AdminAccessRepository.ts');
	let refs: RecognitionReferences | null = defaultReferences;
	let managers: string[] | null = ['f7-manager'];
	let official: 'ineligible'|'unavailable'|'not_applicable'|'function7' = 'ineligible';
	let windowManagers = ['f7-manager'];
	let scoringAuthority = true;
	if (options.lifecycle) {
		await pool.query(`UPDATE "Activity" SET status='completed',scoring_semester_id=1 WHERE activity_id='F7-ACT';
			INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
			VALUES ('F7',1,now()-interval '1 day',now()+interval '1 day','f7-manager');
			INSERT INTO "Role"(role_id,code,name) VALUES(43,'administrator','Administrator');
			INSERT INTO "User"(user_id,email,password_hash,full_name) VALUES('fixture-admin','fixture-admin@example.invalid','test-hash','Request Administrator');
			INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id) VALUES('fixture-admin',43,'fixture-admin');
			INSERT INTO "Administrator"(user_id) VALUES('fixture-admin')`);
		if (options.nonActivityApproval) await pool.query(`INSERT INTO "FacultyAppealWindow"
			(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
			VALUES ('HIST',1,now()-interval '1 day',now()+interval '1 day','f7-manager')`);
	}
	const evidence = new RequestEvidenceService(pool, 600);
	const faculty = async (db: PoolClient, actor: string) =>
		(await db.query<{ id:string }>('SELECT faculty_id AS id FROM "Student" WHERE user_id=$1 FOR SHARE',[actor])).rows[0]?.id ?? null;
	const assignment = new RequestAssignmentService(pool, async (db,head) => {
		if (!managers) return null;
		if (head.activityId) return { scope:{ kind:'activity',id:head.activityId },managerIds:managers };
		const id = head.kind === 'non_activity_score_appeal' && options.nonActivityApproval ? 'HIST' : await faculty(db,head.ownerId);
		return id ? { scope:{ kind:'faculty',id },managerIds:managers.filter(() => id === 'F7' || id === 'HIST') } : null;
	}, { pollSeconds: 30, maxBackoffSeconds: 300 });
	const filing = new RecognitionFilingService(pool, {
		references: async () => refs,
		verifySubject: async (db, _actor, input) => {
			const internal = await db.query('SELECT 1 FROM "Activity" WHERE activity_id=$1 OR title=$1', [input.subject]);
			if (internal.rowCount) return 'internal';
			return input.subject === 'Multiple fixture entitlements' ? 'invalid' : 'eligible';
		},
	}, randomUUID(), (db, head) => assignment.routeInitial(db, head));
	const windows = new FacultyAppealWindowService(pool, {
		currentFaculty:faculty,
		semesterFaculty:async (db, actor) => options.nonActivityApproval ? 'HIST' : faculty(db, actor),
		options:async (_db,manager) => ({
			faculties:windowManagers.includes(manager) ? [{ id:'F7',label:'Faculty of the local fixture' }] : [],
			semesters:[defaultReferences.semester],
		}),
		manage:async (_db,manager,id,term) => windowManagers.includes(manager) && id === 'F7' && term === '1' ? 'allowed' : 'denied',
	});
	const authority: AppealAuthority = {
		activityResult:async (db,actor,registration) => {
			if (official === 'function7') return readActivityAppealResult(db,actor,registration);
			return official === 'unavailable' ? null : {
				officialResult:'ineligible',awardState:official === 'not_applicable' ? 'not_applicable' : 'missing',
				baseRule:{policyKey:'fixture-policy',ruleKey:'ordinary-base'},revision:official,
			};
		},
		semesters:async () => [defaultReferences.semester],
		subjects:options.filingSubjects ?? (async (_db,actor,term) => actor !== 'f7-s1' || term !== '1' ? [] : [
			{ subject:{ subjectRef:'fixture:occurrence',label:'External seminar occurrence',kind:'occurrence' },record:{state:'missing'} },
			{ subject:{ subjectRef:'fixture:assessment',label:'Semester assessment',kind:'semester_assessment' },
				record:{state:'recorded',ref:'fixture:assessment-result',revision:'1',effectivePoints:'0'} },
			{ subject:{ subjectRef:'fixture:outcome',label:'Outcome',kind:'outcome' },
				record:{state:'revoked',ref:'fixture:revoked-outcome',revision:'2'} },
			{ subject:{ subjectRef:'fixture:status',label:'Applicable status',kind:'status' },record:{state:'unavailable'} },
		]),
	};
	const reviewScope: RequestScopeProvider = async (_db,actor,scope) => managers === null ? 'unavailable' :
		managers.includes(actor) && (scope.kind === 'activity' ? scope.id === 'F7-ACT' : (scope.id === 'F7' || scope.id === 'HIST')) ? 'allowed' : 'denied';
	const appeals = new AppealFilingService(pool,windows,authority,randomUUID(),(db,head) => assignment.routeInitial(db,head));
	const edit = new RequestEditContext(windows,randomUUID());
	const reads = new StudentRequestReadService(pool,evidence,options.lifecycle ? {
		edit,reviewScope,subjectOption:(db,actor,term,ref,ownerRead) => appeals.subjectOption(db,actor,term,ref,ownerRead),
	} : undefined);
	const activityApproval = options.activityApproval ? new ActivityAppealApproval(async (db,actor,scope) => {
		if (!scoringAuthority) return 'unavailable';
		if (scope.kind !== 'activity' || await reviewScope(db,actor,scope) !== 'allowed') return 'denied';
		const authority = await db.query('SELECT FROM "ActivityManage" WHERE activity_id=$1 AND user_id=$2 FOR SHARE',[scope.id,actor]);
		return authority.rowCount ? 'allowed' : 'denied';
	},randomUUID()) : undefined;
	const nonActivityApproval = options.nonActivityApproval && new NonActivityAppealApproval(pool,options.nonActivityApproval,randomUUID());
	const recognitionApproval = options.recognitionApproval && new RecognitionApproval(options.recognitionApproval,randomUUID());
	const review = new RequestReviewService(pool,reviewScope,reads,activityApproval,nonActivityApproval,recognitionApproval);
	const workflow = new RequestWorkflowService(pool,{
		authorizeFiling:async () => { throw new Error('Use the scoped filing service'); },
		authorizeEdit:(db,head,input,token) => edit.authorize(db,head,input,token),
		routeInitial:(db,head) => assignment.routeInitial(db,head),
		reviewScope,prepareReview:(db,head,assigned) => review.detail(db,head,assigned),activityAppealApproval:activityApproval,
		nonActivityAppealApproval:nonActivityApproval,
		recognitionApproval,
	});
	const decisions = new RequestDecisionService(workflow);
	const mutations = new StudentRequestMutationService(workflow);
	const app = createApp({ quiet: true, adminAccessStore: new AdminAccessRepository(pool),
		ownedTrainingPolicyPool: options.ownedTrainingPolicy ? pool : undefined,
		requests: options.configured === false ? undefined : { filing, evidence, ownerReads:reads, ...(options.lifecycle ? {
			appeals,mutations,staff:{ windows,review,decisions },
		} : {}) } });
	const server = app.listen(options.port ?? 0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('Expected a loopback HTTP server');
	const base = `http://127.0.0.1:${address.port}/api/v1`;
	const token = (actor: string) => jwt.sign({ sub: actor }, process.env.JWT_SECRET!, { expiresIn: '1h' });
	const request = (path: string, options: RequestInit = {}, actor: string | null = 'f7-s1') => {
		const headers = new Headers(options.headers);
		if (actor) headers.set('Authorization', `Bearer ${token(actor)}`);
		return fetch(base + path, { ...options, headers });
	};
	async function json(path: string, status: number, init: RequestInit = {}, actor?: string | null) {
		const response = await request(path, init, actor);
		const data = await response.json();
		if (response.status !== status) throw new Error(`${path} expected ${status}, got ${response.status}: ${JSON.stringify(data)}`);
		assertMatchesContract(init.method ?? 'GET', path, status, data);
		return { response, data: data.data, code: data.code };
	}
	async function stage(draftKey: string) {
		const form = new FormData();
		form.set('operation', 'create');
		form.set('draftKey', draftKey);
		form.set('file', new Blob([new Uint8Array(PDF())], { type: 'application/pdf' }), 'recognition.pdf');
		return (await json('/requests/evidence-uploads', 201, { method: 'POST', body: form,
			headers: { 'Idempotency-Key': randomUUID() } })).data.original.handle as string;
	}
	return { base, request, json, stage, token, setReferences: (value: RecognitionReferences | null) => { refs = value; },
		setManagers: (value: string[] | null) => { managers = value; },
		setOfficial: (value: typeof official) => { official = value; },
		setScoringAuthority: (available: boolean) => { scoringAuthority = available; },
		setWindowManagers: (value: string[]) => { windowManagers = value; },
		retryAssignments: () => assignment.retryDue(20),
		close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
