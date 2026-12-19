import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePromptRequest } from '../../src/helper/validatePromptRequest.ts';

function details(body: unknown): string[] {
	const r = validatePromptRequest(body);
	assert.equal(r.ok, false);
	return r.ok ? [] : r.details;
}

test('accepts a message and trims it; history defaults to empty', () => {
	const r = validatePromptRequest({ message: '  hello  ' });
	assert.deepEqual(r, { ok: true, value: { message: 'hello', history: [] } });
});

test('rejects missing, non-string, blank and too long messages', () => {
	assert.deepEqual(details({}), ['message is required']);
	assert.deepEqual(details(undefined), ['message is required']);
	assert.deepEqual(details({ message: 5 }), ['message must be a string']);
	assert.deepEqual(details({ message: '   ' }), ['message must not be empty']);
	assert.deepEqual(details({ message: 'a'.repeat(2001) }), ['message must be at most 2000 characters']);
	assert.equal(validatePromptRequest({ message: 'a'.repeat(2000) }).ok, true);
});

test('accepts valid history in order', () => {
	const history = [{ role: 'user', text: 'q1' }, { role: 'assistant', text: 'a1' }];
	const r = validatePromptRequest({ message: 'q2', history });
	assert.deepEqual(r, { ok: true, value: { message: 'q2', history } });
});

test('rejects bad history: not an array, too many turns, bad role, bad text', () => {
	assert.deepEqual(details({ message: 'x', history: 'no' }), ['history must be an array']);

	const many = Array.from({ length: 21 }, () => ({ role: 'user', text: 'x' }));
	assert.deepEqual(details({ message: 'x', history: many }), ['history must have at most 20 turns']);
	const twenty = many.slice(0, 20);
	assert.equal(validatePromptRequest({ message: 'x', history: twenty }).ok, true);

	assert.deepEqual(
		details({ message: 'x', history: [{ role: 'system', text: 'hi' }] }),
		['history[0].role must be "user" or "assistant"']);
	assert.deepEqual(
		details({ message: 'x', history: [{ role: 'user', text: ' ' }] }),
		['history[0].text must not be empty']);
	assert.deepEqual(
		details({ message: 'x', history: [{ role: 'user', text: 'a'.repeat(2001) }] }),
		['history[0].text must be at most 2000 characters']);
	assert.deepEqual(details({ message: 'x', history: [null] }), ['history[0] must be an object']);
});

test('reports every problem at once', () => {
	const d = details({ message: '', history: [{ role: 'bot', text: 3 }] });
	assert.equal(d.length, 3);
});

test('action_result: optional, kind registration, 1 to 5 results with known outcomes', () => {
	const ok = validatePromptRequest({ message: 'done', action_result: { kind: 'registration', results: [
		{ activity_id: ' A1 ', title: 'Green Summer', outcome: 'waitlisted' },
		{ activity_id: 'A2', title: 'Book Fair', outcome: 'failed', reason: 'Full' }] } });
	assert.equal(ok.ok, true);
	assert.deepEqual(ok.ok && ok.value.actionResult, { kind: 'registration', results: [
		{ activity_id: 'A1', title: 'Green Summer', outcome: 'waitlisted' },
		{ activity_id: 'A2', title: 'Book Fair', outcome: 'failed', reason: 'Full' }] });
	assert.equal(validatePromptRequest({ message: 'x' }).ok && 'actionResult' in (validatePromptRequest({ message: 'x' }) as any).value, false);

	assert.deepEqual(details({ message: 'x', action_result: { kind: 'cancel', results: [] } }), ['action_result must be an object with kind "registration"']);
	assert.deepEqual(details({ message: 'x', action_result: { kind: 'registration', results: [] } }), ['action_result.results must have 1 to 5 items']);
	assert.deepEqual(
		details({ message: 'x', action_result: { kind: 'registration', results: [{ activity_id: 'A1', title: 'T', outcome: 'hacked' }] } }),
		['action_result.results[0].outcome must be one of confirmed, pending_approval, waitlisted, failed']);
	assert.deepEqual(
		details({ message: 'x', action_result: { kind: 'registration', results: [{ activity_id: 'A1', title: 'a'.repeat(201), outcome: 'failed' }] } }),
		['action_result.results[0].title must be text of 1 to 200 characters']);
});
