import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import config from '../../src/config/config.ts';
import { createStudentTrainingPolicyScoreRoute } from '../../src/routes/StudentTrainingPolicyScoreRoute.ts';
import { createRequireAdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import { AdminAccessRepository } from '../../src/repositories/AdminAccessRepository.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { policyKey, interpretationRevision, distinctEntitlementRevision, handbookPolicyKey, configuredPolicyRevision } from '../../src/services/TrainingPolicyInterpretation.ts';
import { reviewedEvidencePublication } from '../../src/services/TrainingAssessmentPublisher.ts';
import { TrainingPolicyTextRepository } from '../../src/repositories/TrainingPolicyTextRepository.ts';
import { assertMatchesContract } from '../helpers/openapiContract.ts';

const env = process.env.FUNCTION7_EVIDENCE_TEST_DATABASE_URL;
const read = (path:string) => readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
const summary='/training-scores/me/policy-summary', detail='/training-scores/me/policy-contributions';

test('G owned policy summary and detail use real PostgreSQL and canonical responses', { skip:!env }, async t=>{
	config.jwt.secret ||= 'function7-g-isolated-test';
	const url=new URL(env!);
	assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname) && url.pathname==='/postgres');
	const admin=new pg.Client({ connectionString:url.href }); await admin.connect();
	const dbName='function7_test_g_'+randomUUID().replaceAll('-','');
	await admin.query('CREATE DATABASE '+dbName);
	url.pathname='/'+dbName;
	const pool=new pg.Pool({ connectionString:url.href });
	t.after(async()=>{ await pool.end(); await admin.query('DROP DATABASE '+dbName); await admin.end(); });
	const base=read('db/schema.sql');
	await pool.query(base.slice(base.indexOf('CREATE TABLE "Role"')));
	for (const migration of ['001_schema_migrations','002_system_admin','003_activity_management','008_permission_model',
		'019_function7_training_policy','020_function7_semester_training_policy','021_function7_training_evidence']) {
		await pool.query(read('db/migrations/'+migration+'.sql'));
	}
	await pool.query(`
		INSERT INTO "Role" (role_id,code,name) VALUES (41,'manager','Manager'),(42,'student','Student');
		INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES
			('owner','o@example.invalid','test','Owner'),('student','s@example.invalid','test','Student'),
			('other','s2@example.invalid','test','Other');
		INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('A','A','Faculty A');
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('student','A',2024),('other','A',2024);
		INSERT INTO "Manager"(user_id) VALUES ('owner');
		INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at) VALUES
			(1,'Q12627','2026-09-01','2026-12-31'),(2,'Q22627','2027-01-01','2027-04-01'),(3,'Q32627','2027-05-01','2027-08-01');
		INSERT INTO "SemesterTrainingPolicy" VALUES
			(1,'${policyKey}','${distinctEntitlementRevision}','owner','fixture','fixture','2026-04-01','2026-05-01'),
			(2,'${policyKey}','${interpretationRevision}','owner','fixture','fixture','2026-04-01','2026-05-01');
		INSERT INTO "Permission" (permission_id,code,description) VALUES (53,'score.read_own','Own scores') ON CONFLICT (code) DO NOTHING;
		INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (42,'score.read_own') ON CONFLICT DO NOTHING;
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('student',42,'owner'),('other',42,'owner'),('owner',41,'owner');
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT u.user_id,p.permission_id,'owner' FROM "User" u CROSS JOIN "Permission" p
			WHERE u.user_id IN ('student','other') AND p.code='score.read_own';
		INSERT INTO "TrainingAssessmentContext" (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
			VALUES ('student',1,'none',false,false,false,'fixture','owner');
		INSERT INTO "Organization" (name,type) VALUES ('Fixture','club');
		INSERT INTO "ActivityCategory" (category_id,name) VALUES (1,'Fixture');
		INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,scoring_semester_id,capacity,
			registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions)
			VALUES ('base',1,'Fixture',1,1,1,10,now()-interval '2 days',now()-interval '1 day','completed','owner',1);
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at) VALUES ('base','student',1,'confirmed',now());
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'owner');
		INSERT INTO "ScoreCriterion"(code,name) VALUES ('fixture','Legacy Fixture');
		INSERT INTO "ScoringPolicyVersion"(criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,'2026-08-01',1,0,10,20);
		INSERT INTO "TrainingScore"(participation_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,1,1,5,5,5,'owner');
	`);
	async function add(group:string, occurrence:string|null, entry:object, points:number|null, ruleKey:string|null) {
		const db=await pool.connect();
		const record=randomUUID(), review=randomUUID();
		try {
			await db.query('BEGIN');
			await db.query(`INSERT INTO "TrainingEvidenceReview"
				(review_id,actor_user_id,semester_id,faculty_id,policy_key,interpretation_revision,expires_at,authorization_fence,reviewed_rows)
				VALUES ($1,'owner',1,'A',$2,$3,now(),'fixture','[]')`,[review,policyKey,distinctEntitlementRevision]);
			await db.query(`INSERT INTO "TrainingEvidenceState"
				(record_id,student_user_id,semester_id,policy_key,interpretation_revision,group_key,occurrence_ref,current_revision)
				VALUES ($1,'student',1,$2,$3,$4,$5,1)`,[record,policyKey,distinctEntitlementRevision,group,occurrence]);
			let evidence=null;
			if (ruleKey) evidence=(await db.query(`INSERT INTO "TrainingPolicyEvidence"
				(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
				VALUES ('student',1,$1,$2,$3,$4,$5,'verified','owner',now()) RETURNING evidence_id`,
			[policyKey,ruleKey,'function7:'+record+':1','function7-review:'+review+':rows:1',points])).rows[0].evidence_id;
			const audit=(await db.query(`INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason)
				VALUES ('owner','TrainingEvidenceState',$1,'fixture','fixture') RETURNING audit_id`,[record])).rows[0].audit_id;
			await db.query(`INSERT INTO "TrainingEvidenceEvent"
				(record_id,revision,policy_key,rule_key,evidence_id,effect_status,entry,points,operation,actor_user_id,review_id,input_rows,audit_id)
				VALUES ($1,1,$2,$3,$4,'confirmed',$5,$6,'confirm','owner',$7,ARRAY[1],$8)`,
			[record,policyKey,ruleKey,evidence,JSON.stringify(entry),points,review,audit]);
			await db.query('COMMIT');
		} finally { db.release(); }
	}
	await add('4.1.blood','D1',{ kind:'rule',ruleKey:'4.1.blood',points:5 },5,'4.1.blood');
	await add('2.1.compliance',null,{ kind:'rule',ruleKey:'2.1.compliance',points:15 },15,'2.1.compliance');
	await add('orientation',null,{ kind:'orientation',status:'mandatory_not_completed' },null,null);
	await add('gpa',null,{kind:'points',group:'gpa',points:0},0,null);
	let approved=true;
	const service=new OwnedTrainingPolicyScoreService(pool,async (_db,studentId)=>({
		effects:approved && studentId==='student' ? [{
			legacyScoreId:'1',sourceId:'base-source',entitlementRef:'base-entitlement',approvalRef:'fixture',policyKey,
			interpretationRevision:distinctEntitlementRevision,kind:'base_award',rawPoints:'5',effectivePoints:'5',adjustments:[],
			input:{ id:'base',studentId,semesterId:'1',state:'confirmed',entry:{kind:'rule',ruleKey:'1.3.2.participation'},
				provenance:'verified',eligibility:'verified',occurrenceRef:'base' },
		}] : [],
	}));
	const app=express();
	let handbookLoads = 0;
	const text = new TrainingPolicyTextRepository(pool);
	app.use('/api/v1',createStudentTrainingPolicyScoreRoute(service,createRequireAdminAccess(new AdminAccessRepository(pool)), {
		load(policy) {
			if (policy === handbookPolicyKey) handbookLoads++;
			return text.load(policy);
		},
	}));
	const listener=app.listen(0,'127.0.0.1'); await once(listener,'listening');
	t.after(()=>new Promise<void>((resolve,reject)=>listener.close(error=>error?reject(error):resolve())));
	const address=listener.address(); assert(address&&typeof address==='object');
	async function get(path:string,status=200,actor='student') {
		const response=await fetch('http://127.0.0.1:'+address!.port+'/api/v1'+path,{
			headers:actor?{ Authorization:'Bearer '+jwt.sign({sub:actor},config.jwt.secret) }:{} });
		const body=await response.json();
		assert.equal(response.status,status,JSON.stringify(body));
		assertMatchesContract('GET',path,status,body);
		return body.data;
	}
	await t.test('U01/U02 historical ownership, approved base, physical evidence and concealment',async()=>{
		const owned=await get(summary+'?semesterId=1');
		assert.equal(owned.total,10);
		assert.equal(owned.interpretationRevision,distinctEntitlementRevision);
		const items=(await get(detail+'?semesterId=1')).items;
		assert.equal(items.filter(item=>item.source==='base_award').length,1);
		assert.equal(items.find(item=>item.groupKey==='gpa').state,'confirmed_zero');
		assert.equal(items.find(item=>item.ruleKey==='4.1.blood').effectivePoints,'5');
		assert.equal((await get(summary+'?semesterId=2')).interpretationRevision,interpretationRevision);
		assert.equal((await get(summary+'?semesterId=1',200,'other')).status,'no_records');
		assert.deepEqual((await get(detail+'?semesterId=1',200,'other')).items,[]);
		await get(summary+'?semesterId=1&studentId=other',400);
		await get(detail+'?semesterId=1&ruleKey=5.2.nonexistent',404);
		await get(summary+'?semesterId=1',403,'owner');
		await get(summary+'?semesterId=1',401,'');
	});
	await t.test('U08 absent binding or approved base mapping withholds the authoritative total',async()=>{
		assert.equal((await get(summary+'?semesterId=3')).status,'unavailable');
		approved=false;
		const held=await get(summary+'?semesterId=1');
		assert.equal(held.total,null);
		assert.equal(held.status,'unavailable');
		assert(held.reasonCodes.includes('policy_mapping_unavailable'));
		assert((await get(detail+'?semesterId=1')).items.some(item=>item.ruleKey==='4.1.blood'));
		approved=true;
	});
	await t.test('U09 same summary/detail math, rule limit and orientation override',async()=>{
		for (let index=0;index<3;index++) await add('1.3.4.seminar','seminar-'+index,
			{kind:'rule',ruleKey:'1.3.4.seminar',points:5},5,'1.3.4.seminar');
		const owned=await get(summary+'?semesterId=1');
		assert.equal(owned.total,20);
		assert.deepEqual(owned.categories[1].reasonCodes,['orientation_override']);
		const orientation=(await get(detail+'?semesterId=1&category=2&ruleKey=2.1.compliance')).items[0];
		assert.deepEqual([orientation.rawPoints,orientation.effectivePoints],['15','0']);
		const rule=owned.categories[0].sections.flatMap(section=>section.rules).find(row=>row.ruleKey==='1.3.4.seminar');
		assert.deepEqual([rule.rawPoints,rule.effectivePoints],['15','10']);
		const page=await get(detail+'?semesterId=1&sectionKey=1.3.4&ruleKey=1.3.4.seminar&page=2&limit=1');
		assert.equal(page.pagination.totalItems,3);
		assert.equal(page.items[0].rawPoints,'5');
		assert.equal(page.items[0].effectivePoints,null);
		assert(page.items[0].reasonCodes.includes('rule_limit'));
		const filter=detail+'?semesterId=1&sectionKey=1.3.4&ruleKey=1.3.4.seminar';
		const unpaged=await get(filter+'&limit=10');
		const pages=[await get(filter+'&page=1&limit=1'),page,await get(filter+'&page=3&limit=1')];
		assert(pages.every(result=>result.pagination.totalItems===3 && result.pagination.totalPages===3 && result.items.length===1));
		const ids=pages.flatMap(result=>result.items.map(item=>item.contributionId));
		assert.equal(new Set(ids).size,3);
		assert.deepEqual(ids,unpaged.items.map(item=>item.contributionId));
		await pool.query(`UPDATE "TrainingAssessmentContext" SET suspended=true WHERE student_user_id='student'`);
		assert.equal((await get(summary+'?semesterId=1')).status,'not_assessed');
	});
	await t.test('U04/U07 physical legacy adjustments and cross-term award conflicts stay withheld',async()=>{
		await pool.query(`
			INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
				VALUES (1,5,6,'owner','fixture');
			INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason)
				VALUES (1,1,1,'owner','fixture');
		`);
		const unresolved=await get(summary+'?semesterId=1');
		assert.equal(unresolved.total,null);
		assert(unresolved.reasonCodes.includes('effective_amount_requires_review'));
		assert.equal((await pool.query('SELECT points_awarded::text AS points FROM "TrainingScore" WHERE score_id=1')).rows[0].points,'5.00');
		await pool.query(`
			INSERT INTO "ScoreCriterion"(code,name) VALUES ('duplicate','Fixture duplicate');
			INSERT INTO "ScoringPolicyVersion"(criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
				VALUES (2,2,'2026-12-01',1,0,10,20);
			INSERT INTO "TrainingScore"(participation_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
				VALUES (1,2,2,2,5,5,5,'owner');
		`);
		for (const term of ['1','2']) {
			const held=await get(summary+'?semesterId='+term);
			assert.equal(held.status,'integrity_exception');
			assert(held.reasonCodes.includes('conflicting_entitlement'));
		}
	});

	await t.test('O01-O04 F2 and G agree on stable groups, overlaps, and concurrent cross-rule confirmation',async()=>{
		await pool.query(`
			INSERT INTO "Permission" (permission_id,code,description) VALUES (54,'score.submit','Submit scores')
				ON CONFLICT (code) DO NOTHING;
			INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'score.submit') ON CONFLICT DO NOTHING;
			INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
				SELECT 'owner',permission_id,'owner' FROM "Permission" WHERE code='score.submit';
		`);
		const reviews=new TrainingEvidenceReviewService(pool,{
			faculty:controlledTrainingEvidenceFaculty(()=>({
				assigned:true,revision:'alignment',currentSemesterId:'1',historicalFaculty:new Map([['other','A']]),
			})),
			insertRuleEvidence:async(db,input)=>{
				const { rows }=await db.query(`INSERT INTO "TrainingPolicyEvidence"
					(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
					VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8,now()) RETURNING evidence_id::text AS id`,
				[input.studentId,input.scope.semesterId,input.policyKey,input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
				return rows[0].id;
			},
		});
		const actor='owner';
		const first={ kind:'faculty' as const,facultyId:'A',semesterId:'1' };
		const draft=(rows:unknown[],semesterId='1')=>reviews.create(actor,{...first,semesterId},rows);
		const confirm=(preview:Awaited<ReturnType<typeof draft>>,ids=['1'])=>
			reviews.confirm(actor,preview.previewId,preview.revision,randomUUID(),ids,true);
		const row=(ruleKey:string,occurrenceRef:string,groupKey=ruleKey)=>({
			studentNumber:'other',groupKey,occurrenceRef,action:'record',value:{kind:'rule',ruleKey},
		});
		for (const [occurrence,a,b] of [
			['O01','4.2.volunteer','4.2.organizer'],['O02','4.3.community','4.3.recognition'],
		]) {
			const preview=await draft([row(a,occurrence),row(b,occurrence)]);
			assert.deepEqual(preview.items.map(item=>item.disposition),['ready','ready']);
			assert.equal((await confirm(preview,['1','2'])).items.length,2);
		}
		const role=row('1.3.2.organizer','O03','1.3.2.organizing-role');
		const start=(await confirm(await draft([role,row('1.3.2.participation','O03','1.3.2.contestant')]),['1','2'])).items
			.find(item=>item.record.groupKey===role.groupKey)!.record;
		const correction={ ...row('1.3.2.collaborator','O03',role.groupKey),action:'correct',recordId:start.recordId,
			expectedRevision:start.revision,reason:'Verified organizing role' };
		const revised=(await confirm(await draft([correction]))).items[0].record;
		assert.equal(revised.recordId,start.recordId);
		assert.equal(revised.revision,2);
		await confirm(await draft([{ studentNumber:'other',groupKey:'orientation',action:'record',value:{kind:'status',status:'completed'} }]));
		assert.equal((await get(summary+'?semesterId=1',200,'other')).total,27);
		const beforeRace=await Promise.all([draft([row('4.2.volunteer','O04')]),draft([row('4.4.community','O04')])]);
		assert(beforeRace.every(review=>review.items[0].disposition==='ready'));
		const race=await Promise.allSettled(beforeRace.map(review=>confirm(review)));
		assert.equal(race.filter(result=>result.status==='fulfilled').length,1);
		const winner=race.find(result=>result.status==='fulfilled')!.value.items[0].record;
		assert.match(String(race.find(result=>result.status==='rejected')?.reason),/occurrence conflicts/i);
		const alternate=row(winner.groupKey==='4.2.volunteer'?'4.4.community':'4.2.volunteer','O04');
		assert.equal((await draft([alternate])).items[0].disposition,'conflict');
		assert.equal((await draft([alternate],'2')).items[0].disposition,'conflict');
		const resolution=await draft([{ ...row(winner.groupKey,'O04'),action:'revoke',value:undefined,
			recordId:winner.recordId,expectedRevision:winner.revision,reason:'Select the applicable rule' },alternate]);
		assert.deepEqual(resolution.items.map(item=>item.disposition),['ready','ready']);
		await assert.rejects(confirm(resolution,['2']),/occurrence conflicts/i);
		assert.equal((await confirm(resolution,['1','2'])).items.length,2);
		const violation=await draft([row('2.1.reprimand','one-violation'),row('2.1.warning','one-violation')]);
		assert.deepEqual(violation.items.map(item=>item.disposition),['conflict','conflict']);
		assert.equal((await get(summary+'?semesterId=1',200,'other')).total,32);
	});
	await t.test('UC-24 exposes the bound handbook meanings and signed reviewed contributions',async()=>{
		await pool.query(`DO $$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN CREATE ROLE app_runtime; END IF;
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests') THEN CREATE ROLE phase_c_requests; END IF;
		END $$`);
		await pool.query(read('db/migrations/037_handbook_training_policy.sql'));
		await pool.query(read('db/migrations/038_handbook_policy_localization.sql'));
		await pool.query(`INSERT INTO "Semester" VALUES (4,'Q12728','2027-09-01','2027-12-31')`);
		await pool.query(`INSERT INTO "SemesterTrainingPolicy" VALUES
				(4,$1,$2,'owner','fixture','fixture','2027-04-01','2027-05-01')`,[handbookPolicyKey,configuredPolicyRevision]);
		const reviews = new TrainingEvidenceReviewService(pool,{
			faculty:controlledTrainingEvidenceFaculty(() => ({
				assigned:true,currentSemesterId:'4',historicalFaculty:new Map(),revision:'handbook-fixture',
			})),...reviewedEvidencePublication(),
		});
		const reviewed = await reviews.create('owner',{ kind:'faculty',facultyId:'A',semesterId:'4' },[
			{ studentNumber:'other',reason:'Verified compliance records',value:{ kind:'rule',ruleKey:'1.1.compliance' } },
			{ studentNumber:'other',sourceReference:'Student Affairs / test assessment',reason:'Verified required orientation assessment',
				value:{ kind:'rule',ruleKey:'6.4.failed-assessment' } },
		]);
		assert.deepEqual(reviewed.items.map(item=>item.disposition),['ready','ready']);
		await reviews.confirm('owner',reviewed.previewId,reviewed.revision,randomUUID(),['1','2'],true);
		const score = await get(summary+'?semesterId=4',200,'other');
		assert.equal(score.total,5);
		assert.equal(score.policyKey,handbookPolicyKey);
		assert.deepEqual(score.categories.map(category=>category.maximum),[30,20,25,25,30,null]);
		assert.equal(score.categories[5].polarity,'deduction');
		assert.equal(score.categories[5].effectivePoints,'-10');
		assert.equal(score.categories[5].display.en.label,'Deductions');
		assert.notEqual(score.categories[5].display.en.label,score.categories[5].display.vi.label);
		const section = score.categories[5].sections.find(section => section.sectionKey === '6.4');
		assert.ok(section.display.vi.label);
		assert.ok(section.rules.find(rule => rule.ruleKey === '6.4.failed-assessment').display.en.description);
		assert.equal(handbookLoads,1);
		const contributions = await get(detail+'?semesterId=4&category=6',200,'other');
		assert.deepEqual(contributions.items.map(item=>item.effectivePoints),['-10']);
		assert.deepEqual(contributions.items[0].display,section.rules.find(rule => rule.ruleKey === '6.4.failed-assessment').display);
		assert.equal(handbookLoads,2);
		assert.ok((await get(summary+'?semesterId=1',200,'other')).categories.every(category=>!category.display));
		assert.equal(handbookLoads,2);

		const additional = await reviews.create('owner',{ kind:'faculty',facultyId:'A',semesterId:'4' },[
			{ studentNumber:'other',groupKey:'gpa',reason:'Verified the transcript provided for this semester',
				value:{ kind:'measurement',measurement:6.5 } },
			{ studentNumber:'other',reason:'Verified the residence declaration failure',
				value:{ kind:'rule',ruleKey:'6.2.residence-failure' } },
		]);
		assert.deepEqual(additional.items.map(item=>item.proposedPoints),['7','-15']);
		await reviews.confirm('owner',additional.previewId,additional.revision,randomUUID(),['1','2'],true);
		const clamped = await get(summary+'?semesterId=4',200,'other');
		assert.equal(clamped.status,'available');
		assert.equal(clamped.total,0);
		assert.equal(clamped.categories[0].effectivePoints,'22');
		assert.equal(clamped.categories[5].effectivePoints,'-25');
	});
});
