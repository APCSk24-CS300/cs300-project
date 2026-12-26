import assert from 'node:assert/strict';
import test from 'node:test';
import { compiledDisplay, criterionMetadata } from '../../src/services/PolicySelectorDisplay.ts';

const loc=(kind:string,key:string,vi:string,en:string)=>({kind,key,vi:{label:vi},en:{label:en}});
const compiled={canonicalPackage:{sections:[{sectionKey:'5.2',category:5}],definition:{localization:[
 loc('category','5','Thành tích','Achievements'),loc('section','5.2','Giải thưởng','Awards'),
 loc('rule','5.2.second-prize','Giải nhì','Second prize'),
 loc('scoring_group','5.2','Nhóm giải thưởng','Award group'),
]}}} as unknown as Parameters<typeof compiledDisplay>[0];
test('selector metadata is localized by exact kind and key from the admitted package',()=>{
 const data=criterionMetadata(compiled,'5.2');
 assert.equal(data.criterionCode,'5.2');
 assert.equal(data.criterionDisplay?.vi.label,'Giải thưởng');
 assert.equal(data.categoryDisplay?.en.label,'Achievements');
 assert.deepEqual(compiledDisplay(compiled,'rule','5.2.second-prize'),{
  vi:{label:'Giải nhì',description:null},en:{label:'Second prize',description:null},
 });
 assert.deepEqual(compiledDisplay(compiled,'rule','5.2'),undefined);
 assert.deepEqual(criterionMetadata(compiled,'4.2'),{});
});
