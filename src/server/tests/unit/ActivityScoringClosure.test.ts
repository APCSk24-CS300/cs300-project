import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PoolClient } from 'pg';
import { ActivityScoringClosure } from '../../src/services/ActivityScoringClosure.ts';

const tick = new Date('2026-12-22T00:00:00Z');
const subject = {
	studentId:'s1',deadline:'2026-12-21T00:00:00Z',requests:[],participant:'1',base:null,
	claims:[],evidence:[],conflict:false,
};
const inventory = (subjects: unknown[], mode='outcome_deferred') => ({
	officialVersion:2,officialAuditId:'8',semesterId:20261,binding:{ mode },subjects,
});

function fixture(review: unknown, authorize = true) {
	const writes: unknown[][] = [];
	const db = {
		async query(sql: string, values: unknown[] = []) {
			let rows: unknown[] = [];
			if (sql.includes('SELECT organization_id::text, status')) rows = [{ organization_id:'1',status:'completed' }];
			else if (sql.includes('SELECT is_active')) rows = [{ is_active:true,must_change_password:false }];
			else if (sql.includes('SELECT 1 FROM "UserRole"')) {
				assert.deepEqual(values,['manager','manager',['score.submit']]);
				if (authorize) rows = [{}];
			} else if (sql.includes('AS organization_id, scope_level')) rows = [{ organization_id:'1',scope_level:'member' }];
			else if (sql.includes('WITH RECURSIVE tree')) rows = [{ id:'1' }];
			else if (sql.includes('FROM "ActivityManage"')) rows = [{}];
			else if (sql.includes('pg_try_advisory_xact_lock')) rows = [{ held:true }];
			else if (sql.includes('has_function_privilege')) rows = [{ available:true }];
			else if (sql.includes('pg_current_xact_id()')) rows = [{
				database:'test',role:'app_runtime',sessionRole:'app_runtime',pid:'1',transaction:'2',expires:'9',verifier:true,
			}];
			else if (sql.includes('SELECT public.p1_activity_review')) rows = [{ review,tick }];
			else if (sql.includes('SELECT public.p1_close_activity')) {
				writes.push(values);
				rows = [{ closedAt:tick }];
			}
			return { rows,rowCount:rows.length };
		},
		release() {},
	} as unknown as PoolClient;
	return { service:new ActivityScoringClosure({ connect:async () => db }),writes };
}

test('Activity closure requires live authority and explicit terminal outcomes',async t => {
	const original = process.env.D3_SCORING_SCOPE_KEY;
	process.env.D3_SCORING_SCOPE_KEY = 'ab'.repeat(32);
	t.after(() => {
		if (original === undefined) delete process.env.D3_SCORING_SCOPE_KEY;
		else process.env.D3_SCORING_SCOPE_KEY = original;
	});
	await t.test('the unauthorized Manager cannot read or confirm',async () => {
		const { service,writes } = fixture(inventory([subject]),false);
		await assert.rejects(service.review('manager','activity'),{ status:403 });
		await assert.rejects(service.confirm('manager','activity','review',[]),{ status:403 });
		assert.deepEqual(writes,[]);
	});
	await t.test('numeric and reviewed Additional outcomes use existing evidence',async () => {
		const { service } = fixture(inventory([
			{ ...subject,base:{ state:'effective',points:5 } },
			{ ...subject,studentId:'s2',base:{ state:'not_applicable',points:null },
				evidence:[{ status:'confirmed',reviewed:true,lane:'reviewed_activity',points:10 }] },
		],'required_numeric_base'));
		const review = await service.review('manager','activity');
		assert.equal(review.status,'ready');
		assert.ok('subjects' in review);
		assert.deepEqual(review.subjects.map(row => row.status),['reviewed_award','reviewed_award']);
	});
	await t.test('future feedback, pending Requests and missing review hold closure',async () => {
		const { service,writes } = fixture(inventory([
			{ ...subject,deadline:'2027-01-01T00:00:00Z' },
			{ ...subject,studentId:'s2',requests:[{ ready:false }] },
			{ ...subject,studentId:'s3',base:{ state:'held' } },
		]));
		const review = await service.review('manager','activity');
		assert.equal(review.status,'held');
		assert.ok('subjects' in review);
		assert.deepEqual(review.subjects.map(row => row.status),['feedback_pending','request_pending','outcome_unavailable']);
		await assert.rejects(service.confirm('manager','activity',review.reviewToken,[]),{ status:409 });
		assert.deepEqual(writes,[]);
	});
	await t.test('deferred absence requires a named no-award and a current revision',async () => {
		const { service,writes } = fixture(inventory([subject]));
		const review = await service.review('manager','activity');
		assert.ok('subjects' in review);
		assert.equal(review.subjects[0]?.status,'requires_no_award_confirmation');
		await assert.rejects(service.confirm('manager','activity','earlier',[subject.studentId]),{ status:412 });
		await assert.rejects(service.confirm('manager','activity',review.reviewToken,[]),{ status:409 });
		assert.deepEqual(writes,[]);
	});
	await t.test('an existing receipt retries the original scoped command',async () => {
		const { service,writes } = fixture({ closedAt:tick.toISOString(),officialVersion:2,semesterId:20261 });
		assert.equal((await service.confirm('manager','activity','original',[subject.studentId])).status,'closed');
		assert.deepEqual(writes[0]?.slice(0,2),['activity','original']);
		assert.deepEqual(writes[0]?.[3],[subject.studentId]);
	});
});
