import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { TrainingPolicyRepository,TRAINING_POLICY_KEY } from '../../src/repositories/TrainingPolicyRepository.ts';
const connectionString=process.env.POLICY_TEST_DATABASE_URL;
if(connectionString && !(new URL(connectionString).searchParams.get('host')??'').startsWith('/tmp/cs300-policy-pg')) throw new Error('Persistence tests require the isolated local Unix-socket database');
test('real repository reads verified evidence, SQL nulls, caps and reviewed context',{skip:!connectionString},async()=>{
 const pool=new Pool({connectionString});
 try {
  const student=(await pool.query('SELECT user_id FROM "Student" ORDER BY user_id LIMIT 1')).rows[0].user_id;
  const reviewer=(await pool.query('SELECT user_id FROM "Administrator" ORDER BY user_id LIMIT 1')).rows[0].user_id;
  const repo=new TrainingPolicyRepository(pool);
  const source=JSON.parse(readFileSync(new URL('../../../../docs/assets/training-score-rules.json',import.meta.url),'utf8'));
  const installed=(await pool.query('SELECT metadata FROM "TrainingPolicyRule" WHERE policy_key=$1',[TRAINING_POLICY_KEY])).rows.map(r=>r.metadata);
  assert.deepEqual(installed.sort((a,b)=>a.id.localeCompare(b.id)),source.rules.sort((a:any,b:any)=>a.id.localeCompare(b.id)));
  for(let i=0;i<3;i++) await pool.query(`INSERT INTO "TrainingPolicyEvidence"(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,status,verified_by_user_id,verified_at) VALUES($1,20261,$2,'1.3.4.seminar',$3,'local-test-certificate','verified',$4,now())`,[student,TRAINING_POLICY_KEY,'policy-test-seminar-'+i,reviewer]);
  await pool.query(`INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id) VALUES($1,20261,'none',false,false,false,'local-test-context',$2)`,[student,reviewer]);
  const result=await repo.preview(student,20261);
  assert.equal(result?.coreTotal,10);assert.equal(result?.verifiedEvidenceCount,3);assert.equal(result?.contextVerified,true);assert.equal(result?.final,false);
  assert.equal(await repo.preview('NONEXISTENT-POLICY-STUDENT',20261),null);
  assert.equal(await repo.preview(student,99999),null);
 } finally {
  await pool.query(`DELETE FROM "TrainingPolicyEvidence" WHERE occurrence_key LIKE 'policy-test-seminar-%'`);
  await pool.query(`DELETE FROM "TrainingAssessmentContext" WHERE evidence_ref='local-test-context'`);
  await pool.end();
 }
});
