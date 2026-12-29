import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import type { PoolClient } from 'pg';
import config from '../../src/config/config.ts';
import { createRequireAdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import { createStudentTrainingPolicyScoreRoute } from '../../src/routes/StudentTrainingPolicyScoreRoute.ts';
import type { PolicyPublicationReceipt } from '../../src/repositories/TrainingPolicyRepository.ts';
import { TrainingPolicyTextRepository } from '../../src/repositories/TrainingPolicyTextRepository.ts';
import { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyCompiler.ts';
import type { DeclarativePolicyPackage } from '../../src/services/TrainingPolicyDeclarativeModel.ts';
import type { ScopedPolicyFacts } from '../../src/services/TrainingPolicyFacts.ts';
import { canonicalPolicyJson } from '../../src/services/TrainingPolicyJson.ts';
import { summarizeTrainingScoreReport } from '../../src/services/TrainingScoreReportSummary.ts';
import { assertMatchesContract } from '../helpers/openapiContract.ts';

const term = '5101';
const summary = '/training-scores/me/policy-summary?semesterId=' + term;
const detail = '/training-scores/me/policy-contributions?semesterId=' + term;
const current = '/training-scores/me/current-policy-summary';
const verified = <T>(value: T) => ({ status:'verified' as const,value });
const dataset = (suffix = '') => readFileSync(new URL('../../../db/datasets/handbook-policy-d1' + suffix + '.json', import.meta.url));
const approvedContext = {
	discipline:'none', disability:false, suspended:false, expelled:false, handbookStatus:null,
	sourceRef:'assessment-fixture', verifiedBy:'reviewer', verifiedAt:'2026-11-01T00:00:00Z',
};

function sealed(bytes: Uint8Array) {
	const compiled = compileTrainingPolicy(bytes);
	assert.equal(compiled.status,'valid',JSON.stringify(compiled.status === 'invalid' ? compiled.issues : []));
	const metadata = compiled.canonicalPackage;
	const receipt: PolicyPublicationReceipt = {
		policyKey:compiled.policyKey, packageDigest:compiled.digest, schemaVersion:compiled.schemaVersion,
		evaluator:compiled.evaluator, canonicalization:compiled.canonicalization, ...compiled.scope,
		approvalRef:'fixture-approval', approvalAuthorityRef:'fixture-authority', approvedByUserId:'fixture-admin',
		publishedByUserId:'fixture-admin', publicationRef:'fixture-publication',
		approvedAt:'2026-01-01T00:00:00Z', publishedAt:'2026-01-02T00:00:00Z',
	};
	const binding = { semesterId:term, policyKey:receipt.policyKey, packageDigest:receipt.packageDigest,
		populationRef:receipt.populationRef, interpretationRevision:receipt.evaluator, publicationRef:receipt.publicationRef,
		approvedByUserId:receipt.approvedByUserId, approvalRef:receipt.approvalRef,
		assignedByUserId:'fixture-admin', bindingRef:'fixture-binding', boundAt:receipt.publishedAt, mode:'prospective' };
	return { key:compiled.policyKey, storageValid:true, metadata, receipt, binding, compiled };
}

test('school-wide candidate preserves D1 rules and the original exact digest', () => {
	const historical = sealed(dataset());
	const candidate = sealed(dataset('-school-wide'));
	assert.equal(historical.receipt.packageDigest,'d8d454abe66eca7b6bea732636618839eee194c0336006e53361a86a43c0b261');
	assert.equal(candidate.receipt.packageDigest,'7009939cadb30dfd2d32a727483d32b949c5b4bbe20cc321ae2acd5e62da6ee6');
	assert.notEqual(candidate.key,historical.key);
	const { id, populationRef, source, ...definition } = candidate.metadata.definition;
	assert.equal(populationRef,'school-wide');
	assert.match(source.note!,/Unpublished school-wide candidate/);
	assert.equal(canonicalPolicyJson({ ...candidate.metadata,definition:{ ...definition,id:historical.key,populationRef:'standard-full-time',
		source:historical.metadata.definition.source } }),canonicalPolicyJson(historical.metadata));
	assert.equal(compileTrainingPolicy(Buffer.from(JSON.stringify({
		...candidate.metadata,definition:{ ...definition,id,source,populationRef:'*' },
	}))).status,'invalid');
});

test('owned HTTP endpoints share the sealed read and expose only verified scoring data', async t => {
	config.jwt.secret ||= 'synthetic-d2a-http';
	const vectors = JSON.parse(readFileSync(new URL('../fixtures/training-policy-a1-vectors.json',import.meta.url),'utf8'));
	const policy: DeclarativePolicyPackage = vectors.policies.C;
	policy.definition.populationRef = 'school-wide';
	policy.definition.assessment.ceilings = [{ discipline:'warning',gradeKey:'beginning' }];
	policy.definition.groups.find(group => group.key === 'community')!.limits = { maxPoints:15 };
	policy.definition.groups.find(group => group.key === 'learning')!.assessment = { required:true,confirmation:'fact_only' };
	let active = sealed(Buffer.from(JSON.stringify(policy)));
	let assessment: Record<string,unknown> | null = approvedContext;
	let inventoryComplete = true;
	let ledgerMode = 'valid';
	let currentTerm = term;
	let certifyPopulation: string | null = null;
	let storedResult: Record<string, unknown> | null = null;
	const roster = new Map([['alice','faculty-a'],['bay','faculty-b']]);
	const enrolments = new Map([['alice','programme-a'],['bay','programme-b'],['lea','programme-a']]);
	let evidenceReads = 0;
	const effects = (student: string) => {
		const rows = ledgerMode === 'empty' ? [] : active.compiled.policyKey.includes('handbook')
			? [{ ruleKey:'1.2.confirmed-zero', id:'zero', occurrence:null, facts:{ 'academic.gpa':verified('4') } }]
			: [
				{ ruleKey:'learning.award', id:'learning', occurrence:null, facts:{} },
				{ ruleKey:'community.award', id:'first', occurrence:'occurrence-1', facts:{} },
				{ ruleKey:'community.award', id:'second', occurrence:'occurrence-2', facts:{} },
				{ ruleKey:'conduct.deduction', id:'deduction', occurrence:null, facts:{ 'compliance.academicSatisfied':verified(false) } },
			];
		const historical = ['cross-version','unrelated-history'].includes(ledgerMode) ?
			[{ ...rows.find(row => row.id === 'first')!,id:'earlier',
				occurrence:ledgerMode === 'cross-version' ? 'occurrence-1' : 'unrelated-occurrence' }] : [];
		return [...rows,...historical].filter(row => ledgerMode !== 'missing-required' || row.id !== 'learning').map(({ ruleKey,id,occurrence,facts }) => {
			const { group,rule } = active.compiled.interpretation.rules[ruleKey]!;
			const unit = occurrence ? { kind:'occurrence', occurrenceRef:occurrence, occurrenceKind:group.occurrenceKind } : { kind:'semester' };
			const reviewId = 'review-' + id;
			const semesterId = id === 'earlier' ? '5102' : term;
			return { id, revision:1, semesterId, activityId:null, group:group.key, occurrenceRef:occurrence,
				policyKey:active.key,ruleKey,interpretationRevision:active.receipt.evaluator,points:rule.metadata.points,
				reviewId,reviewRevision:1,reviewer:'reviewer',matched:true,candidate:true,
				proof:{ version:1, ruleKey, packageDigest:active.receipt.packageDigest,
					populationRef:ledgerMode === 'bad-proof' ? 'other' : active.receipt.populationRef,
					lane:ledgerMode === 'bad-lane' ? 'recognition' : 'non_activity', unit,
					studentId:ledgerMode === 'bad-subject' ? 'foreign' : student, semesterId, activityId:null, eligible:true,
					source:{ kind:'manager_review', evidenceId:'private-' + id, revision:'1' }, facts:facts as ScopedPolicyFacts,
					review:{ id:reviewId, revision:1, reviewer:'reviewer', authority:'manager_review' } } };
		});
	};
	const connection = {
		async query(sql: string, params: string[] = []) {
			const query = sql.replace(/\s+/g,' ').trim();
			const [first,second] = params;
			const rows = (...rows: object[]) => ({ rows,rowCount:rows.length });
			if (['BEGIN','COMMIT','ROLLBACK','SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'].includes(query)) return rows();
			if (query.includes('AS required')) return rows({ required:false });
			if (query.startsWith('SELECT is_active, must_change_password')) return rows({ is_active:true,must_change_password:false });
			if (query.startsWith('SELECT 1 FROM "UserRole"')) return first === 'manager' ? rows() : rows({});
			if (query.startsWith('SELECT user_id FROM "Student"')) return enrolments.has(first) ? rows({ user_id:first }) : rows();
			if (query.startsWith('SELECT semester_id FROM "Semester"')) return first === term ? rows({ semester_id:term }) : rows();
			if (query.includes('public.student_semester_references')) return rows({
				program_id:'7', faculty_id:'faculty-a', term_id:17, semester_id:currentTerm || null, pinned:false,
			});
			if (query.includes('FROM "AcademicYear"')) return rows({ code:'2026-2027', start_date:'2000-01-01', end_date:'2099-12-31' });
			if (query.includes('FROM "TermCalendar"')) return rows({ id:'2',year:'2026-2027',active:true });
			if (query.includes('FROM "Term" t')) return rows({ termId:'17', calendarId:'2',code:'HK1',order:1,type:'regular',
				startDate:'2000-01-01',endDate:'2099-12-31',conductEvaluated:true,endDateConfirmed:true });
			if (query.includes('FROM "ProgramCalendar"')) return rows({ program_id:'7',year:'2026-2027',faculty_id:null,calendar_id:'2' });
			if (query.includes('AS enabled')) return rows({ enabled:true });
			if (query.includes('read_training_policy_binding_seal_v1')) return first === term ? rows(active) : rows();
			if (query.includes('has_function_privilege')) return rows({ available:true });
			if (query.includes('public.d2b_owned_result')) return first === 'alice' && storedResult ? rows(storedResult) : rows();
			if (query.includes('public.d2b_owned_aggregate')) return rows();
			if (query.includes('certified_faculty_for')) {
				const [student] = first;
				assert.equal(second,term);
				return roster.has(student) ? rows({ student_user_id:student,faculty_id:roster.get(student),revision:1 }) : rows();
			}
			if (query.includes('AS allowed')) return rows({ allowed:true });
			if (query.includes('AS complete')) return rows({ complete:inventoryComplete });
			if (query.includes('AS held')) return rows({ held:false });
			if (query.includes('WHERE $1 IN (r.user_id') || query.includes('WHERE b.base_rule_key=$2')) return rows();
			if (query.includes('AS "requestEffect"')) {
				evidenceReads++;
				const refs = params[2] as unknown as string[] | undefined;
				return rows(...effects(first).filter(row => refs ? row.semesterId !== second &&
					row.occurrenceRef !== null && refs.includes(row.occurrenceRef) : row.semesterId === second));
			}
			if (query.includes('FROM "TrainingAssessmentContext"')) return assessment ? rows(assessment) : rows();
			throw Error('Unexpected synthetic query ' + query);
		},
		release() {},
	} as unknown as PoolClient;
	const service = new OwnedTrainingPolicyScoreService({ connect:async () => connection },undefined,undefined,async () => certifyPopulation);
	const access = createRequireAdminAccess({
		getAccountState:async () => ({ exists:true,isActive:true,mustChangePassword:false }),
		getRoles:async () => [], getFacultyId:async () => null, hasPermission:async () => false,
	});
	const app = express();
	app.use(createStudentTrainingPolicyScoreRoute(service,access,new TrainingPolicyTextRepository(connection)));
	const server = app.listen(0,'127.0.0.1');
	await once(server,'listening');
	t.after(() => new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve())));
	async function get(path: string, status = 200, subject = 'alice') {
		const headers = new Headers();
		if (subject) headers.set('Authorization','Bearer ' + jwt.sign({ sub:subject },config.jwt.secret));
		const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + path,{ headers });
		const body = await response.json();
		assert.equal(response.status,status,JSON.stringify(body));
		assertMatchesContract('GET',path,status,body);
		assert.match(response.headers.get('Cache-Control') ?? '',/no-store/);
		return body.data;
	}

	await t.test('nonpositional categories, capped contributions, dynamic grade and filter-before-pagination parity',async () => {
		const score = await get(summary);
		assert.deepEqual(await get(current),score);
		assert.deepEqual(await get(summary,200,'bay'),score);
		assert.equal(score.resultStage,'live');
		assert.deepEqual([score.total,score.maximum,score.classification,score.classificationDisplay.en.label],[56,60,'high','high']);
		assert.deepEqual(score.categories.map((category: { category:number; rawPoints:string; effectivePoints:string }) =>
			[category.category,category.rawPoints,category.effectivePoints]),[[30,'46','45'],[10,'38','15'],[70,'-4','-4']]);
		const page = await get(detail + '&category=10&sectionKey=community&ruleKey=community.award&page=2&limit=1');
		assert.deepEqual(page.pagination,{ page:2,limit:1,totalItems:2,totalPages:2 });
		assert.equal(page.status,score.status);
		assert.equal(page.resultStage,score.resultStage);
		assert.equal(page.policyKey,score.policyKey);
		assert.deepEqual(page.items.map((item: { rawPoints:string; effectivePoints:string|null }) =>
			[item.rawPoints,item.effectivePoints]),[['19',null]]);
		assert.equal(page.items[0].contributionId,(await get(detail + '&category=10')).items[1].contributionId);
		assert.doesNotMatch(JSON.stringify(page),/private-first|review-first|occurrence-1/);
	});

	await t.test('auth and exact scope precede evidence access, even with a valid seal',async () => {
		const before = evidenceReads;
		await get(summary,401,'');
		await get(current,403,'manager');
		await get(detail + '&studentId=bay',400);
		await get(summary.replace(term,'5102'),404);
		assert.equal((await get(summary,200,'lea')).status,'unavailable');
		assert.equal(evidenceReads,before);
		currentTerm = '';
		await get(current,404);
		currentTerm = term;
	});

	await t.test('owned durable results survive missing live inputs and aggregate reads do not use live totals',async () => {
		const live = await get(summary);
		const published = new Date('2027-01-10T07:30:00Z');
		const deadline = new Date('2027-01-25T07:30:00Z');
		storedResult = { stage:'preliminary',summary:live,contributions:[],published_at:published,
			feedback_until:deadline,feedback_open:true };
		try {
			assert.equal((await get(summary)).resultStage,'preliminary');
			assert.equal((await get(current)).feedbackUntil,deadline.toISOString());
			storedResult.feedback_open = false;
			assert.equal((await get(summary)).resultStage,'pending_finalization');
			inventoryComplete = false;
			assert.equal((await get(summary)).status,'unavailable');
			const beforeFinal = evidenceReads;
			storedResult.stage = 'final';
			assert.equal((await get(summary)).total,56);
			assert.equal((await get(detail)).resultStage,'final');
			assert.equal(evidenceReads,beforeFinal);
			assert.equal((await get(summary,200,'bay')).status,'unavailable');
			const aggregate = (await get(summary + '&includeFinalAggregates=true')).finalAggregates;
			assert.equal(aggregate.academicYear,null);
			assert.deepEqual(aggregate.degree,{
				status:'unavailable',mean:null,scale:null,assessedSemesters:0,coverage:[],reason:null,
			});
			await get(summary + '&includeFinalAggregates=true&studentId=bay',400);
			await get(summary + '&includeFinalAggregates=unrecognized',400);
		} finally {
			storedResult = null;
			inventoryComplete = true;
		}
	});

	await t.test('missing context is provisional and verified discipline can cap classification',async () => {
		assessment = null;
		const score = await get(current);
		assert.deepEqual([score.status,score.total,score.provisionalTotal,score.classification],['incomplete',null,56,null]);
		assert.deepEqual(await get(summary),score);
		assert.equal((await get(detail)).status,'incomplete');
		assessment = { ...approvedContext,discipline:'warning' };
		assert.deepEqual([(await get(current)).total,(await get(summary)).classification],[56,'beginning']);
		assessment = approvedContext;
		ledgerMode = 'missing-required';
		const missing = await get(summary);
		assert.deepEqual([missing.status,missing.total,missing.provisionalTotal,missing.classification],['incomplete',null,11,null]);
		assert.ok(missing.reasonCodes.includes('missing_assessment:learning'));
		ledgerMode = 'valid';
	});

	await t.test('inventory, relevant historical proof and the target seal protect numeric results',async () => {
		inventoryComplete = false;
		assert.deepEqual((await get(detail)).items,[]);
		assert.equal((await get(summary)).status,'unavailable');
		inventoryComplete = true;
		for (const value of ['bad-proof','bad-subject','bad-lane','cross-version']) {
			ledgerMode = value;
			const score = await get(current);
			assert.deepEqual([score.status,score.total,score.provisionalTotal],['unavailable',null,null]);
		}
		ledgerMode = 'unrelated-history';
		assert.equal((await get(current)).total,56);
		ledgerMode = 'valid';
		const saved = active;
		active = { ...active,binding:{ ...active.binding,packageDigest:'f'.repeat(64) } };
		const score = await get(summary);
		assert.deepEqual([score.status,score.total,score.provisionalTotal],['unavailable',null,null]);
		assert.deepEqual((await get(detail)).items,[]);
		active = saved;
	});

	await t.test('real D1 classification distinguishes no records, confirmed zero, fixed score and not assessed',async () => {
		active = sealed(dataset('-school-wide'));
		ledgerMode = 'empty';
		const noRecords = await get(summary);
		assert.deepEqual([noRecords.status,noRecords.total,noRecords.confirmedZero],['no_records',null,false]);
		ledgerMode = 'valid';
		const zero = await get(current);
		assert.deepEqual([zero.status,zero.total,zero.confirmedZero,zero.classification],['available',0,true,'poor']);
		assert.equal((await get(detail)).items[0].state,'confirmed_zero');
		ledgerMode = 'empty';
		assessment = { ...approvedContext,handbookStatus:'temporary_leave' };
		assert.equal((await get(current)).total,50);
		assessment = { ...approvedContext,expelled:true };
		assert.deepEqual([(await get(current)).status,(await get(summary)).total],['not_assessed',null]);
		assessment = approvedContext;
	});

	await t.test('B1 successor uses the certified semester roster, leaving unproven membership unavailable', async () => {
		active = sealed(readFileSync(new URL('../../../db/datasets/handbook-policy-b1-school-wide.json', import.meta.url)));
		ledgerMode = 'empty';
		assessment = approvedContext;
		certifyPopulation = null;
		const own = await get(current);
		assert.deepEqual(own,await get(summary));
		assert.deepEqual([own.status,own.total,own.confirmedZero],['no_records',null,false]);
		assert.deepEqual((await get(detail)).items,[]);
		const missingRoster = await get(summary,200,'lea');
		assert.deepEqual([missingRoster.status,missingRoster.total,missingRoster.reasonCodes],
			['unavailable',null,['policy_applicability_unavailable']]);
	});

	await t.test('the old profile still requires the separately supplied standard population',async () => {
		active = sealed(dataset());
		ledgerMode = 'valid';
		certifyPopulation = 'school-wide';
		assert.equal((await get(summary)).status,'unavailable');
		certifyPopulation = 'standard-full-time';
		assert.equal((await get(summary)).total,0);
	});

	await t.test('report adapter keeps the existing 100-point metric and coverage for incompatible filters',async () => {
		active = sealed(dataset('-school-wide'));
		ledgerMode = 'empty';
		assessment = { ...approvedContext,handbookStatus:'temporary_leave' };
		const subject = { studentId:'alice',semesterId:term };
		const whole = await summarizeTrainingScoreReport(connection,[subject]);
		assert.equal(whole.averageScore,50);
		assert.deepEqual(whole.coverage,{ scored:1,confirmedZero:0,incomplete:0,unavailable:0,noRecords:0,notAssessed:0 });
		assert.equal(whole.distribution.reduce((sum,row) => sum + row.studentCount,0),1);
		const restricted = await summarizeTrainingScoreReport(connection,[{ ...subject,activityIds:new Set(['activity']) }]);
		assert.deepEqual([restricted.averageScore,restricted.verifiedAwards,restricted.coverage.unavailable],[null,0,1]);
	});
});
