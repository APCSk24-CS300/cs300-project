import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import config from '../../src/config/config.ts';
import { createTrainingEvidenceRoute } from '../../src/routes/TrainingEvidenceRoute.ts';
import { createRequireAdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import { AdminAccessRepository } from '../../src/repositories/AdminAccessRepository.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { evidenceHeaders, TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { policyKey, interpretationRevision } from '../../src/services/TrainingPolicyInterpretation.ts';
import { assertMatchesContract } from '../helpers/openapiContract.ts';

const env = process.env.FUNCTION7_EVIDENCE_TEST_DATABASE_URL;
const read = (path:string) => readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
const scope = { kind:'non_activity',facultyId:'A',semesterId:'1' };
const root='/manager/training-score-evidence';
const query='?kind=non_activity&facultyId=A&semesterId=1';
const donation=(ref:string)=>({ studentNumber:'student',groupKey:'4.1.blood',occurrenceRef:ref,action:'record',
	value:{ kind:'rule',ruleKey:'4.1.blood' } });
const gpa=(points:number)=>({ studentNumber:'student',groupKey:'gpa',action:'record',value:{ kind:'points',points } });

test('F2b real UC-22 HTTP and OpenAPI contract on isolated PostgreSQL', { skip:!env }, async t=>{
	config.jwt.secret ||= 'function7-f2b-isolated-test';
	const url=new URL(env!);
	assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname) && url.pathname==='/postgres');
	const admin=new pg.Client({ connectionString:url.href });await admin.connect();
	const name='function7_test_f2b_'+randomUUID().replaceAll('-','');
	await admin.query('CREATE DATABASE '+name);
	url.pathname='/'+name;
	const pool=new pg.Pool({ connectionString:url.href });
	const openServers: ReturnType<ReturnType<typeof express>['listen']>[]=[];
	t.after(async()=>{
		await Promise.all(openServers.map(server=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))));
		await pool.end();await admin.query('DROP DATABASE '+name);await admin.end();
	});
	const base=read('db/schema.sql');
	await pool.query(base.slice(base.indexOf('CREATE TABLE "Role"')));
	for (const migration of ['001_schema_migrations','002_system_admin','008_permission_model','019_function7_training_policy',
		'020_function7_semester_training_policy','021_function7_training_evidence']) {
		await pool.query(read('db/migrations/'+migration+'.sql'));
	}
	await pool.query(`
		INSERT INTO "Role" (role_id,code,name) VALUES (41,'manager','Manager');
		INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES
			('manager','m@example.invalid','test','Manager'),('other','o@example.invalid','test','Other'),
			('student','s@example.invalid','test','Student'),('student2','s2@example.invalid','test','Student Two'),('outsider','x@example.invalid','test','Outsider');
		INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('A','A','Faculty A'),('B','B','Faculty B');
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('student','A',2024),('student2','A',2024),('outsider','B',2024);
		INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at) VALUES
			(1,'Q12627','2026-09-01','2026-12-31'),(2,'Q22627','2027-01-01','2027-04-01');
		INSERT INTO "SemesterTrainingPolicy" VALUES
			(1,'${policyKey}','${interpretationRevision}','manager','local-approved','local-published','2026-04-01','2026-05-01');
		INSERT INTO "Permission" (permission_id,code,description) VALUES (53,'score.submit','Submit scores') ON CONFLICT (code) DO NOTHING;
		INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'score.submit') ON CONFLICT DO NOTHING;
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('manager',41,'manager'),('other',41,'manager');
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT u.user_id,p.permission_id,'manager' FROM "User" u CROSS JOIN "Permission" p
			WHERE u.user_id IN ('manager','other') AND p.code='score.submit';
	`);
	let assigned=true;
	const faculty=controlledTrainingEvidenceFaculty(({ facultyId })=>({
		revision:'fixture',assigned:assigned && facultyId==='A',currentSemesterId:'1',historicalFaculty:new Map(),
	}));
	const controlled = new TrainingEvidenceReviewService(pool,{
		faculty,listFacultyIds:async()=>assigned?['A']:[],
		insertRuleEvidence:async(db,input)=>{
			const { rows }=await db.query(`INSERT INTO "TrainingPolicyEvidence"
				(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
				VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8,now()) RETURNING evidence_id::text AS id`,
			[input.studentId,input.scope.semesterId,input.policyKey,input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
			return rows[0].id;
		},
	});
	const auth=createRequireAdminAccess(new AdminAccessRepository(pool));
	async function launch(service:TrainingEvidenceReviewService) {
		const app=express();app.use('/api/v1/manager',createTrainingEvidenceRoute(service,auth));
		const server=app.listen(0,'127.0.0.1');openServers.push(server);await once(server,'listening');
		const address=server.address();assert(address&&typeof address==='object');
		return async (method:string,path:string,status:number,body?:unknown,headers:Record<string,string>={},actor='manager')=>{
			const bearer=actor ? { Authorization:'Bearer '+jwt.sign({ sub:actor },config.jwt.secret) } : {};
			const response=await fetch('http://127.0.0.1:'+address.port+'/api/v1'+path,{ method,
				headers:{ ...bearer,...(body && !(body instanceof FormData) && { 'Content-Type':'application/json' }),...headers },
				body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body) });
			const json=response.status===204 ? undefined : await response.json();
			assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(json));
			if (json) assertMatchesContract(method,path,status,json);
			return { json,data:json?.data,etag:response.headers.get('ETag'),location:response.headers.get('Location') };
		};
	}
	const call=await launch(controlled);
	const create=(rows:unknown[])=>call('POST',root+'/previews',201,{scope,rows});
	const confirm=(preview:Awaited<ReturnType<typeof create>>,keys:string[],expected=200,key=randomUUID(),ack=true)=>
		call('POST',root+'/previews/'+preview.data.previewId+'/confirm',expected,{ confirmedRowIds:keys,acknowledgeCorrectionsAndRevocations:ack },
			{ 'If-Match':preview.etag!,'Idempotency-Key':key });
	const upload=(file:File,includeScope=true)=>{
		const data=new FormData();
		for (const [key,value] of Object.entries(scope)) if (includeScope||key!=='semesterId') data.set(key,value);
		data.set('file',file);return data;
	};
	await t.test('L08/L09/L15–L19 scoped lookups fail closed without owner data',async()=>{
		await call('GET','/manager/non-activity-scores/faculties',200);
		await call('GET','/manager/non-activity-scores/semesters?facultyId=A',200);
		const {data}=await call('GET',root+'/options'+query,200);
		assert.deepEqual(data.groups.find(group=>group.groupKey==='gpa').allowedPoints,[0,5,7,10]);
		await call('GET',root+'/options'+query.replace('=A','=B'),403);
		await call('GET',root+'/options'+query.replace('Id=1','Id=2'),503);
		await call('GET',root+'/options'+query,401,undefined,{},'');
		const unconfigured=await launch(new TrainingEvidenceReviewService(pool));
		await unconfigured('GET',root+'/options'+query,503);
		const unauthorizedWriter=await launch(new TrainingEvidenceReviewService(pool,{ faculty }));
		const draft=await unauthorizedWriter('POST',root+'/previews',201,{scope,rows:[gpa(0)]});
		await unauthorizedWriter('POST',root+'/previews/'+draft.data.previewId+'/confirm',503,{confirmedRowIds:['1']},
			{ 'If-Match':draft.etag!, 'Idempotency-Key':'no-production-writer' });
	});
	await t.test('L01/L02/L08/L20 equivalent manual, CSV and XLSX ready rows and real receipts',async()=>{
		const csv=[evidenceHeaders,['student','4.1.blood','','csv-donation','record','','','rule','4.1.blood','','','','','']]
			.map(row => row.join(',')).join('\n');
		const workbook=readFileSync(new URL('../fixtures/function7-training-evidence.xlsx',import.meta.url));
		const inputs=[
			{ scope,rows:[donation('manual-donation')] },
			upload(new File([csv],'entries.csv')),
			upload(new File([new Uint8Array(workbook)],'entries.xlsx')),
		];
		for (const body of inputs) {
			const draft=await call('POST',root+'/previews',201,body);
			assert.equal(draft.data.items[0].proposedPoints,'5');
			assert.equal(draft.location,'/api/v1'+root+'/previews/'+draft.data.previewId);
			const receipt=await confirm(draft,['1']);
			assert.equal(receipt.data.items[0].record.rawPoints,'5');
		}
		const shared=await create([donation('shared-local-id'),{ ...donation('shared-local-id'),studentNumber:'student2' }]);
		const separate=(await confirm(shared,['1','2'])).data.items;
		assert.notEqual(separate[0].record.recordId,separate[1].record.recordId);
		const repeated=await call('POST',root+'/previews',201,upload(new File([
			csv.replace('csv-donation','manual-donation'),
		],'same-occurrence.csv')));
		assert.equal(repeated.data.items[0].disposition,'unchanged');
		assert.equal((await confirm(repeated,['1'])).data.items[0].disposition,'unchanged');
		const direct=await create([{ ...gpa(7),studentNumber:'student2' }]);
		assert.equal((await confirm(direct,['1'])).data.items[0].record.rawPoints,'7');
		const ambiguous=await create([{ ...donation('points-only'),value:{kind:'points',points:5} }]);
		assert.equal(ambiguous.data.items[0].disposition,'invalid');
		await call('POST',root+'/previews',400,upload(new File([csv],'entries.csv'),false));
		await call('POST',root+'/previews',400,upload(new File(['not an XLSX'],'entries.xlsx')));
	});
	await t.test('L02/L03/L10/L11/L12/L21/L22 repair, exclusion, selection, replay and conditional requests',async()=>{
		const draft=await create([gpa(5),gpa(10),gpa(7.5),donation('grouped'),donation('grouped'),
			{ ...donation('other-student'),studentNumber:'outsider' }]);
		assert.deepEqual(draft.data.items.map(row=>row.disposition),['conflict','conflict','invalid','ready','duplicate','invalid']);
		assert.deepEqual(draft.data.items[3].inputRows,[4,5]);
		const path=root+'/previews/'+draft.data.previewId;
		await call('GET',path,404,undefined,{},'other');
		await call('PATCH',path,428,{ excludedRowIds:['2'] });
		const edited=await call('PATCH',path,200,{ excludedRowIds:['2'],edits:[{ rowId:'3',replacement:donation('repaired') }] },{ 'If-Match':draft.etag! });
		assert.notEqual(edited.etag,draft.etag);
		await confirm(draft,['1'],412);
		await confirm(edited,['2'],422);
		const stable=randomUUID();
		const first=await confirm(edited,['1','3'],200,stable);
		assert.deepEqual(first.data.items.map((item:{rowId:string})=>item.rowId).sort(),['1','3']);
		assert.deepEqual((await confirm(edited,['3','1'],200,stable)).data,first.data);
		await confirm(edited,['1'],409,stable);
		assert.equal((await call('GET',path,200)).data.status,'confirmed');
		const cancelled=await create([donation('cancelled')]);
		await call('DELETE',root+'/previews/'+cancelled.data.previewId,204,undefined,{ 'If-Match':cancelled.etag! });
		assert.equal((await call('GET',root+'/previews/'+cancelled.data.previewId,200)).data.status,'cancelled');
		await confirm(cancelled,['1'],412);
	});
	await t.test('L04–L07/L11/L18 corrections, zero, revocations and permission recheck',async()=>{
		const page=await call('GET',root+'/records'+query+'&studentNumber=student',200);
		const record=page.data.items.find(item=>item.groupKey==='gpa');
		assert.equal(record.rawPoints,'5');
		const corrected=await create([{ ...gpa(0),action:'correct',recordId:record.recordId,expectedRevision:record.revision,reason:'Verified correction' }]);
		await confirm(corrected,['1'],422,randomUUID(),false);
		const correctedRecord=(await confirm(corrected,['1'])).data.items[0].record;
		assert.equal(correctedRecord.rawPoints,'0');
		const revoke=await create([{ studentNumber:'student',groupKey:'gpa',action:'revoke',recordId:record.recordId,
			expectedRevision:correctedRecord.revision,reason:'Withdraw assessment' }]);
		const key=randomUUID();
		assigned=false;
		await confirm(revoke,['1'],403,key);
		assigned=true;
		const revoked=await confirm(revoke,['1'],200,key);
		assert.equal(revoked.data.items[0].record.state,'revoked');
		assert.equal(revoked.data.items[0].record.rawPoints,null);
		assigned=false;
		await confirm(revoke,['1'],403,key);
		assigned=true;
	});
});
