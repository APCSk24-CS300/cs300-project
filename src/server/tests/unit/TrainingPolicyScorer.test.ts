import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreTrainingPolicy,meanAssessedScores } from '../../src/services/TrainingPolicyScorer.ts';
import type { TrainingPolicy,VerifiedEvidence } from '../../src/services/TrainingPolicyScorer.ts';
const policy:TrainingPolicy=JSON.parse(readFileSync(new URL('../../../../docs/assets/training-score-rules.json',import.meta.url),'utf8'));
const ev=(ruleId:string,occurrence=ruleId,extra:Partial<VerifiedEvidence>={}):VerifiedEvidence=>({ruleId,occurrence,evidenceRef:'reviewed-test-certificate',verified:true,...extra});
test('all 29 sections and 74 award variants have unique normalized keys',()=>{
 assert.equal(policy.rules.length,74);assert.equal(new Set(policy.rules.map(r=>r.id)).size,74);
 assert.equal(new Set(policy.rules.map(r=>r.section)).size,29);
});
test('semester caps: seminars two, education two, mobilizations four, community two',()=>{
 for(const [rule,n,category,total] of [['1.3.4.seminar',3,1,10],['3.3.education',3,3,10],['3.5.mobilization',5,3,12],['4.4.community',3,4,10]] as const){
  const result=scoreTrainingPolicy(policy,Array.from({length:n},(_,i)=>ev(rule,`event-${i}`)));
  assert.equal(result.categories[category-1].points,total);
 }
});
test('caps categories, floors penalties and applies orientation category-zero override',()=>{
 const evidence=[ev('2.1.compliance'),ev('2.2.promotion','campus'),ev('2.2.award','campus'),ev('2.3.security','security'),ev('2.3.security-award','security'),ev('1.1.violation','breach')];
 assert.equal(scoreTrainingPolicy(policy,evidence).categories[1].points,25);
 assert.equal(scoreTrainingPolicy(policy,evidence).categories[0].points,0);
 assert.equal(scoreTrainingPolicy(policy,[...evidence,ev('2.5.absence')]).categories[1].points,0);
});
test('GPA bands use correct boundaries and improvement excludes zero',()=>{
 assert.equal(scoreTrainingPolicy(policy,[ev('1.2.gpa-good','gpa',{measurement:6.5})]).coreTotal,7);
 assert.equal(scoreTrainingPolicy(policy,[ev('1.2.gpa-excellent','gpa',{measurement:10})]).coreTotal,10);
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('1.2.gpa-good','gpa',{measurement:8})]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('1.2.improvement-0','delta',{measurement:0})]));
 assert.equal(scoreTrainingPolicy(policy,[ev('1.2.improvement-1','delta',{measurement:.2})]).coreTotal,4);
});
test('ambiguous prize combinations and cross-section double claims are rejected',()=>{
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('1.3.1.participation','research'),ev('1.3.1.first','research')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('3.4.participation','campaign'),ev('4.2.volunteer','campaign')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('3.1.first','cup'),ev('3.1.organizer','cup')]));
});
test('evidence required, duplicate claims rejected, unverified evidence ignored',()=>{
 assert.equal(scoreTrainingPolicy(policy,[ev('4.1.blood','donation',{verified:false})]).coreTotal,0);
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('4.1.blood','donation'),ev('4.1.blood','donation')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('4.1.blood','donation',{evidenceRef:''})]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('2.2.award','award')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('4.1.blood','donation',{reviewedPoints:20})]));
});
test('survey rate remains manual and incentives are separate with a 20 point cap',()=>{
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('2.4.survey')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('2.4.survey','survey',{reviewedPoints:11})]));
 const result=scoreTrainingPolicy(policy,[ev('2.4.survey','survey',{reviewedPoints:8}),ev('6.2.orphan'),ev('6.3.hardship')]);
 assert.equal(result.coreTotal,8);assert.equal(result.incentives,20);
});
test('frequency not stated is never silently multiplied; officer contribution excluded',()=>{
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('4.6.violation','one'),ev('4.6.violation','two')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('5.1.good'),ev('5.2.contribution')]));
 assert.throws(()=>scoreTrainingPolicy(policy,[ev('2.1.compliance'),ev('2.1.reprimand')]));
});
test('classification restrictions, suspension and arithmetic means preserve policy boundaries',()=>{
 assert.equal(scoreTrainingPolicy(policy,[],{disability:true}).classification,'Fairly good');
 assert.equal(scoreTrainingPolicy(policy,[],{disability:true,discipline:'warning'}).classification,null);
 assert.equal(scoreTrainingPolicy(policy,[],{suspended:true}).assessed,false);
 const high=[ev('1.1.compliance'),ev('1.2.gpa-excellent','gpa',{measurement:9}),ev('1.3.4.seminar','seminar'),ev('2.1.compliance'),ev('2.4.survey','survey',{reviewedPoints:10}),ev('3.3.education','education1'),ev('3.3.education','education2'),ev('3.5.mobilization','mobilization1'),ev('3.5.mobilization','mobilization2'),ev('3.5.mobilization','mobilization3'),ev('3.5.mobilization','mobilization4'),ev('4.6.compliance'),ev('4.1.blood','blood1'),ev('4.1.blood','blood2'),ev('4.1.blood','blood3'),ev('5.1.outstanding'),ev('5.2.attendance')];
 assert.equal(scoreTrainingPolicy(policy,high).coreTotal,100);
 assert.equal(scoreTrainingPolicy(policy,high,{discipline:'warning'}).classification,'Average');
 assert.equal(scoreTrainingPolicy(policy,high,{discipline:'reprimand'}).classification,'Fairly good');
 assert.equal(meanAssessedScores([60,null,81]),70.5);assert.equal(meanAssessedScores([]),null);
});
