import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createTrainingPolicyRoute } from '../../src/routes/TrainingPolicyRoute.ts';
import type { AdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import type { TrainingPolicyRepository } from '../../src/repositories/TrainingPolicyRepository.ts';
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
