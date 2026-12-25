import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createTrainingPolicyRoute } from '../../src/routes/TrainingPolicyRoute.ts';
import type { AdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import { readBoundDeclarativeTrainingPolicy,
	type PolicyPublicationReceipt, type TrainingPolicyRepository } from '../../src/repositories/TrainingPolicyRepository.ts';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyInterpretation.ts';
import { policyProofContext, readReviewedPolicyProof, verifyReviewedPolicyProof,
	type PolicyProofInput } from '../../src/services/TrainingEvidenceProof.ts';
import { validateDeclarativePolicyEntry } from '../../src/services/TrainingPolicyEvaluator.ts';
import type { PoolClient } from 'pg';
import { readFileSync } from 'node:fs';
test('preview route enforces report permission, validates scope and returns no final award',async()=>{
 let calls=0;
 const access={method:()=> (_q:any,_s:any,next:any)=>next(),permission:(code:string)=>[(req:any,res:any,next:any)=>{
  assert.equal(code,'reports.view');if(req.headers['x-test-permission']!=='yes')return res.sendStatus(403);next();
 }]} as unknown as AdminAccess;
 const store={preview:async()=>{calls++;return {coreTotal:0,final:false,verifiedEvidenceCount:0};}} as unknown as Pick<TrainingPolicyRepository,'preview'>;
 const app=express();app.use('/preview',createTrainingPolicyRoute(store,access));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
 const port=(server.address() as {port:number}).port;
 try {
  assert.equal((await fetch(`http://127.0.0.1:${port}/preview/STUDENT/20261`)).status,403);assert.equal(calls,0);
  assert.equal((await fetch(`http://127.0.0.1:${port}/preview/STUDENT/invalid`,{headers:{'x-test-permission':'yes'}})).status,422);assert.equal(calls,0);
  const result=await fetch(`http://127.0.0.1:${port}/preview/STUDENT/20261`,{headers:{'x-test-permission':'yes'}});
  assert.equal(result.status,200);assert.equal((await result.json() as any).data.final,false);assert.equal(calls,1);
 } finally {await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});

test('declarative snapshot reconstruction requires exact children, profile, receipt and certified binding', async () => {
	const fixture = JSON.parse(readFileSync(new URL('../fixtures/training-policy-a1-vectors.json', import.meta.url), 'utf8'));
	const compiled = compileTrainingPolicy(Buffer.from(JSON.stringify(fixture.policies.C)));
	assert.equal(compiled.status, 'valid');
	const metadata = JSON.parse(Buffer.from(compiled.canonicalBytes).toString('utf8'));
	const receipt: PolicyPublicationReceipt = {
		policyKey: compiled.policyKey, packageDigest: compiled.digest, schemaVersion: compiled.schemaVersion,
		evaluator: compiled.evaluator, ...compiled.scope, canonicalization: compiled.canonicalization,
		approvalRef: 'approval', approvalAuthorityRef: 'test-authority', approvedByUserId: 'ADMIN', approvedAt: '2026-01-01T00:00:00Z',
		publicationRef: 'publication', publishedByUserId: 'ADMIN', publishedAt: '2026-01-02T00:00:00Z',
	};
	const row = { key: compiled.policyKey, metadata, receipt, storageValid: true };
	const semesterId = receipt.effectiveFromSemesterId;
	const binding = { semesterId, policyKey: compiled.policyKey, interpretationRevision: compiled.evaluator,
		packageDigest: compiled.digest, populationRef: receipt.populationRef, publicationRef: receipt.publicationRef,
		approvalRef: receipt.approvalRef, approvedByUserId: receipt.approvedByUserId, assignedByUserId: 'ADMIN',
		bindingRef: 'binding', boundAt: '2026-01-03T00:00:00Z', mode: 'prospective' };
	const lookup = (snapshot: (typeof row & { binding: typeof binding | null }) | null, population = receipt.populationRef) =>
		readBoundDeclarativeTrainingPolicy({
			query: async () => ({ rows: snapshot ? [snapshot] : [] }),
		} as unknown as Pick<PoolClient, 'query'>, semesterId, population);
	const resolved = await lookup({ ...row, binding });
	assert.equal(resolved.kind, 'resolved');
	assert.equal(resolved.compiled.digest, compiled.digest);
	for (const mutate of [
		(draft: typeof row) => { draft.metadata.sections.pop(); },
		(draft: typeof row) => { draft.metadata.rules.pop(); },
		(draft: typeof row) => { draft.metadata.definition.source.documentRef = 'changed'; },
		(draft: typeof row) => { draft.metadata.definition.categories.reverse(); },
		(draft: typeof row) => { draft.storageValid = false; },
		(draft: typeof row) => { draft.receipt.approvalAuthorityRef = ''; },
		(draft: typeof row) => { draft.receipt.populationRef = 'wrong'; },
		(draft: typeof row) => { draft.receipt.packageDigest = 'b'.repeat(64); },
		(draft: typeof row) => { draft.receipt.designatedSemesterId = String(Number(semesterId) + 1); },
	]) {
		const drift = structuredClone(row);
		mutate(drift);
		assert.deepEqual(await lookup({ ...drift, binding }), { kind: 'unavailable', reason: 'incompatible' });
	}
	assert.deepEqual(await lookup(null), { kind: 'unavailable', reason: 'missing' });
	assert.equal((await lookup({ ...row, binding: null })).kind, 'unavailable');
	assert.equal((await lookup({ ...row, binding: { ...binding, semesterId: String(Number(semesterId) + 1) } })).kind, 'unavailable');
	assert.equal((await lookup({ ...row, binding: { ...binding, packageDigest: 'b'.repeat(64) } })).kind, 'unavailable');
	assert.equal((await lookup({ ...row, binding }, 'other-population')).kind, 'unavailable');
});

test('R6B Manager proof distinguishes missing facts, verified negative and non-applicability', async () => {
	const fixture = JSON.parse(readFileSync(new URL('../fixtures/training-policy-a1-vectors.json', import.meta.url), 'utf8'));
	const compiled = compileTrainingPolicy(Buffer.from(JSON.stringify(fixture.policies.B)));
	assert.equal(compiled.status,'valid');
	const receipt: PolicyPublicationReceipt = {
		policyKey:compiled.policyKey, packageDigest:compiled.digest, schemaVersion:compiled.schemaVersion,
		evaluator:compiled.evaluator, ...compiled.scope, canonicalization:compiled.canonicalization,
		approvalRef:'approval',approvalAuthorityRef:'authority',approvedByUserId:'ADMIN',approvedAt:'2026-01-01T00:00:00Z',
		publicationRef:'publication',publishedByUserId:'ADMIN',publishedAt:'2026-01-02T00:00:00Z',
	};
	const bound = {
		kind:'resolved' as const, profile:'declarative' as const, receipt, compiled,
		binding:{ semesterId:compiled.scope.effectiveFromSemesterId, policyKey:compiled.policyKey,
			interpretationRevision:compiled.evaluator, packageDigest:compiled.digest, populationRef:receipt.populationRef,
			publicationRef:receipt.publicationRef, approvedByUserId:'ADMIN', approvalRef:receipt.approvalRef,
			assignedByUserId:'ADMIN', bindingRef:'binding', boundAt:'2026-01-03T00:00:00Z', mode:'prospective' as const },
	};
	const target = { studentId:'S', semesterId:bound.binding.semesterId, activityId:null, lane:'non_activity' as const,
		reviewId:'review',reviewRevision:2,actor:'MANAGER' };
	const input: PolicyProofInput = { ruleKey:'feedback.zero', packageDigest:compiled.digest, lane:target.lane,
		populationRef:receipt.populationRef,unit:{kind:'semester'},eligible:true,
		source:{kind:'manager_review',evidenceId:'reviewed feedback report',revision:'1'},facts:{} };
	const db = { query: async () => { throw new Error('A manual semester proof requires no external lookups'); } } as unknown as PoolClient;
	const resolve = async (candidate: PolicyProofInput) => {
		const proof = await verifyReviewedPolicyProof(db,candidate,bound,target);
		assert.deepEqual(readReviewedPolicyProof(proof,bound,target),proof);
		return validateDeclarativePolicyEntry(compiled.interpretation,{kind:'rule',ruleKey:candidate.ruleKey},policyProofContext(proof));
	};
	assert.equal((await resolve(input)).status,'unavailable');
	const verified = { ...input, facts:{ 'academic.courseFeedbackRatio':{status:'verified' as const,value:'0'} } };
	assert.equal((await resolve(verified)).status,'confirmed_zero');
	assert.equal((await resolve({ ...verified, eligible:false })).status,'ineligible');
	assert.equal((await resolve({ ...input, facts:{ 'academic.courseFeedbackRatio':{status:'non_applicable'} } })).status,'not_applicable');
	const proof = await verifyReviewedPolicyProof(db,verified,bound,target);
	assert.throws(() => readReviewedPolicyProof(proof,bound,{ ...target, reviewRevision:1 }),{code:'INVALID_EVIDENCE_REVIEW'});
	assert.throws(() => readReviewedPolicyProof(proof,bound,{ ...target, actor:'FORGED' }),{code:'INVALID_EVIDENCE_REVIEW'});
	await assert.rejects(verifyReviewedPolicyProof(db,{ ...input, populationRef:'wrong' },bound,target),{code:'INVALID_EVIDENCE_REVIEW'});
	await assert.rejects(verifyReviewedPolicyProof(db,{ ...input, facts:{ 'participation.officialEligible':{
		status:'verified',value:true,
	} } },bound,target),{code:'INVALID_EVIDENCE_REVIEW'});

	const request = { id:'10', appealId:'20', ownerId:target.studentId, kind:'non_activity_score_appeal' as const,
		semesterId:Number(target.semesterId), activityId:null, status:'under_review' as const, version:3, revision:2, submittedAt:new Date() };
	const requestInput = { ...verified, source:{ kind:'request_evidence' as const, evidenceId:'80', revision:'2', requestId:'10' } };
	let selected = 1;
	let scopedActor = target.actor;
	let scopedRevision = request.revision;
	const requestDb = { query: async (sql: string, values: unknown[]) => {
		if (sql.includes('phase_d_request_scoring_scope')) return { rows:[{ claim:{
			operation:'request_approve',actor:scopedActor,request:'10',revision:scopedRevision,student:target.studentId,semester:target.semesterId,
		} }] };
		assert.match(sql,/ManagedRequestRevisionEvidence/);
		assert.deepEqual(values,['10',2,['80']]);
		return { rowCount:selected };
	} } as unknown as PoolClient;
	assert.equal((await verifyReviewedPolicyProof(requestDb,requestInput,bound,target,request)).review.authority,'request_review');
	scopedRevision++;
	await assert.rejects(verifyReviewedPolicyProof(requestDb,requestInput,bound,target,request),{ code:'INVALID_EVIDENCE_REVIEW' });
	scopedRevision = request.revision;
	await assert.rejects(verifyReviewedPolicyProof(requestDb,requestInput,bound,target,{ ...request,revision:3 }),
		{ code:'INVALID_EVIDENCE_REVIEW' });
	selected = 0;
	await assert.rejects(verifyReviewedPolicyProof(requestDb,requestInput,bound,target,request),{ status:404 });
	scopedActor = 'REASSIGNED';
	await assert.rejects(verifyReviewedPolicyProof(requestDb,requestInput,bound,target,request),{ code:'INVALID_EVIDENCE_REVIEW' });
});
