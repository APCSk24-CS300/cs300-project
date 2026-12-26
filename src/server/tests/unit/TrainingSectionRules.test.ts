import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trainingSectionErrors, validateDraft } from '../../src/helper/activityRules.ts';
import { validateSuggestionRequest } from '../../src/controllers/TrainingSectionController.ts';
import { suggestionLimiter } from '../../src/routes/ManagerTrainingSectionsRoute.ts';

const fields = (errors: { field: string }[]) => errors.map(e => e.field).sort();

test('trainingSection: absent or null is valid; a full choice is valid', () => {
	assert.deepEqual(trainingSectionErrors(undefined), []);
	assert.deepEqual(trainingSectionErrors(null), []);
	assert.deepEqual(trainingSectionErrors({ policyKey: 'hcmus-1028-2020-v1', sectionKey: '1.3.4', reason: 'A seminar.' }), []);
});

test('trainingSection: bad key, blank or long reason, extra fields and wrong types are field errors', () => {
	assert.deepEqual(fields(trainingSectionErrors({ policyKey: '', sectionKey: '7.1', reason: ' ' })),
		['trainingSection.policyKey', 'trainingSection.reason', 'trainingSection.sectionKey']);
	assert.deepEqual(fields(trainingSectionErrors({ policyKey: 'p', sectionKey: '1.1', reason: 'x'.repeat(501) })), ['trainingSection.reason']);
	assert.deepEqual(fields(trainingSectionErrors({ policyKey: 'p', sectionKey: '1.1', reason: 'ok', classification: 'confirmed' })), ['trainingSection.classification']);
	assert.deepEqual(fields(trainingSectionErrors('1.1')), ['trainingSection']);
});

test('boundaries: a 500-character reason and descriptions of exactly 20 and 5000 characters are accepted; 19 is not', () => {
	assert.deepEqual(trainingSectionErrors({ policyKey: 'p', sectionKey: '1.1', reason: 'x'.repeat(500) }), []);
	assert.ok(validateSuggestionRequest({ description: 'd'.repeat(20) }).ok);
	assert.ok(validateSuggestionRequest({ description: 'd'.repeat(5000) }).ok);
	assert.ok(!validateSuggestionRequest({ description: 'd'.repeat(19) }).ok);
});

test('validateDraft accepts trainingSection as a draft field', () => {
	const errors = validateDraft({ title: 'T', trainingSection: { policyKey: 'p', sectionKey: '3.3', reason: 'Workshop' } } as any, { semesters: [] });
	assert.deepEqual(errors, []);
});

test('suggestion request: description 20 to 5000 characters, optional title up to 200', () => {
	assert.deepEqual(validateSuggestionRequest({ description: '  A research seminar on papers.  ', title: ' Journal ' }),
		{ ok: true, value: { title: 'Journal', description: 'A research seminar on papers.' } });
	const bad = validateSuggestionRequest({ description: 'too short', title: 'x'.repeat(201) });
	assert.ok(!bad.ok && fields(bad.errors).join() === 'description,title');
	const missing = validateSuggestionRequest(null);
	assert.ok(!missing.ok && missing.errors[0]!.code === 'REQUIRED');
	assert.ok(!validateSuggestionRequest({ description: 'x'.repeat(5001) }).ok);
});

test('suggestion limiter: 5 per user per minute, then RATE_LIMITED with retryAfterSeconds and Retry-After', () => {
	let t = 0;
	const limit = suggestionLimiter(5, 60_000, () => t);
	const run = (sub: string) => {
		let passed = false, status = 0, body: any = null;
		const headers: Record<string, string> = {};
		const res: any = { locals: { user: { sub } }, set: (k: string, v: string) => { headers[k] = v; return res; },
			status: (s: number) => { status = s; return res; }, json: (b: unknown) => { body = b; return res; } };
		limit({} as any, res, () => { passed = true; });
		return { passed, status, body, headers };
	};
	for (let i = 0; i < 5; i++) assert.equal(run('M1').passed, true);
	t = 15_000;
	const sixth = run('M1');
	assert.equal(sixth.status, 429);
	assert.equal(sixth.body.code, 'RATE_LIMITED');
	assert.equal(sixth.body.retryAfterSeconds, 45);
	assert.equal(sixth.headers['Retry-After'], '45');
	assert.equal(run('M2').passed, true, 'limits are per user');
	t = 61_000;
	assert.equal(run('M1').passed, true);
});
