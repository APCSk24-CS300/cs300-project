import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateFinalTrainingScores, type ConductCalendarTerm } from '../../src/services/FinalTrainingScoreAggregate.ts';

const scale = { ref:'conduct-100', minimum:0, maximum:100 };
const term = (semesterId: string, kind: ConductCalendarTerm['kind'], overrides: Partial<ConductCalendarTerm> = {}): ConductCalendarTerm =>
	({ semesterId, termRef:semesterId, kind, academicYear:'2025-2026', applicability:'applicable', timing:'ended', ...overrides });
const scored = (semesterId: string, total: number) => ({ semesterId, total, scale, status:'assessed' as const });
const year = { kind:'year', academicYear:'2025-2026' } as const;
const degree = { kind:'degree' } as const;

test('HK1 and HK2 average to 85, and certified HK3 brings the mean to 80 with HE excluded', () => {
	const input = { calendar:'verified' as const, terms:[term('1','HK1'),term('2','HK2')], results:[scored('1',80),scored('2',90)] };
	assert.deepEqual(aggregateFinalTrainingScores(input,year).mean,{ numerator:170n,denominator:2n });
	input.terms.push(term('3','HK3'),term('4','HE'));
	input.results.push(scored('3',70),scored('4',100));
	const result = aggregateFinalTrainingScores(input,year);
	assert.deepEqual(result.mean,{ numerator:240n,denominator:3n });
	assert.equal(result.status,'complete');
	assert.deepEqual(result.coverage.map(row => row.semesterId),['1','2','3']);
});

test('degree averages terms exactly, includes assessed zero, and exposes pending, ongoing, missing and excluded terms', () => {
	const result = aggregateFinalTrainingScores({
		calendar:'verified',
		terms:[term('1','HK1'),term('2','HK2'),term('3','HK3',{ timing:'ongoing' }),
			term('4','HK1',{ academicYear:'2026-2027' }),term('5','HK2',{ academicYear:'2026-2027' }),
			term('6','HK3',{ academicYear:'2026-2027' }),term('7','HK3',{ semesterId:null }),
			term('8','HE'),term('9','HK3',{ applicability:'not_applicable' })],
		results:[scored('1',80),scored('2',90),scored('3',100),scored('4',0),{ semesterId:'5',status:'not_assessed' },scored('8',100)],
	},degree);
	assert.deepEqual(result.mean,{ numerator:170n,denominator:3n });
	assert.equal(result.assessedSemesters,3);
	assert.equal(result.status,'incomplete');
	assert.deepEqual(result.coverage.map(row => row.status),
		['assessed','assessed','ongoing','assessed','not_assessed','ended_pending','missing_term']);
});

test('unavailable, duplicate and incompatible inputs cannot be reported as a complete average', () => {
	assert.equal(aggregateFinalTrainingScores({ calendar:'unavailable', terms:[term('1','HK1')], results:[scored('1',80)] },degree).mean,null);
	const duplicate = aggregateFinalTrainingScores({ calendar:'verified',
		terms:[term('1','HK1'),term('1','HK2',{ termRef:'other' }),term('2','HK3'),term('3','HK1')],
		results:[scored('1',80),scored('2',85),scored('2',90),{ semesterId:'3',status:'unavailable' }] },degree);
	assert.equal(duplicate.mean,null);
	assert.deepEqual(duplicate.coverage.map(row => row.status),Array(4).fill('unavailable'));
	const mixed = aggregateFinalTrainingScores({ calendar:'verified', terms:[term('1','HK1'),term('2','HK2')],
		results:[scored('1',80),{ ...scored('2',40),scale:{ ref:'conduct-60',minimum:0,maximum:60 } }] },degree);
	assert.deepEqual([mixed.status,mixed.reason,mixed.mean],['unavailable','incompatible_scales',null]);
	const none = aggregateFinalTrainingScores({ calendar:'verified', terms:[term('1','HK1')],
		results:[{ semesterId:'1',status:'not_assessed' }] },year);
	assert.deepEqual([none.status,none.mean],['no_assessed_terms',null]);
});

test('recalculates year and degree from the replacement effective snapshot', () => {
	const terms = [term('1','HK1'),term('2','HK2'),term('3','HK1',{ academicYear:'2026-2027' })];
	const previous = [scored('1',80),scored('2',90),scored('3',70)];
	const effective = [scored('1',0),previous[1]!,previous[2]!];
	const aggregate = (results: typeof previous, scope: typeof year | typeof degree) =>
		aggregateFinalTrainingScores({ calendar:'verified',terms,results },scope);
	assert.deepEqual(aggregate(previous,year).mean,{ numerator:170n,denominator:2n });
	assert.deepEqual(aggregate(previous,degree).mean,{ numerator:240n,denominator:3n });
	assert.deepEqual(aggregate(effective,year).mean,{ numerator:90n,denominator:2n });
	assert.deepEqual(aggregate(effective,degree).mean,{ numerator:160n,denominator:3n });
	const ambiguous = aggregate([...previous,effective[0]!],year);
	assert.equal(ambiguous.status,'incomplete');
	assert.deepEqual(ambiguous.coverage.map(row => row.status),['unavailable','assessed']);
});
