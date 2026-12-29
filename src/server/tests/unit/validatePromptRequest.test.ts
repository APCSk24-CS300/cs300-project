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
	assert.deepEqual(d, ['message must not be empty', 'history[0].role must be "user" or "assistant"', 'history[0].text must be a non-empty string']);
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

// Seen live (2026-12-22): after registering through the chat, the summary request was refused with 400 because the
// browser still ran a client build from before activity_ids were sent back, so the reply's v2 signature did not
// match. The body below is exactly what the current client sends (toHistoryDTO + toActionResultDTO).
test('round trip: a reply signed with its activity ids is accepted back only with the same ids; reasons tell the client why', async () => {
	const { HistorySigner } = await import('../../src/ai/history/HistorySigner.ts');
	const signer = new HistorySigner('test-secret');
	const verify = (text: string, signature: unknown, ids: string[]) => signer.verify('S1', text, signature, ids);
	const reply = 'Bạn có thể chọn các hoạt động dưới đây.';
	const ids = ['MOCK-journal_hub_2026', 'MOCK-mua_he_xanh_2026', 'MOCK-viet_bao_cao'];
	const signature = signer.sign('S1', reply, ids);
	const body = (turn: Record<string, unknown>) => ({
		message: 'Tôi đã xác nhận 2 đăng ký.',
		history: [{ role: 'user', text: 'tôi nên đăng ký hoạt động nào?' }, { role: 'assistant', text: reply, signature, ...turn }],
		action_result: { kind: 'registration', results: [
			{ activity_id: 'MOCK-journal_hub_2026', title: 'Journal Hub 2026: The Health Era', outcome: 'confirmed' },
			{ activity_id: 'MOCK-mua_he_xanh_2026', title: 'Chiến dịch tình nguyện Mùa hè xanh HCMUS 2026', outcome: 'pending_approval' }] }
	});
	const ok = validatePromptRequest(body({ activity_ids: ids }), verify);
	assert.equal(ok.ok, true);
	if (ok.ok) assert.deepEqual(ok.value.history[1]!.activityIds, ids);

	const old = validatePromptRequest(body({}), verify);   // a client that drops activity_ids
	assert.equal(old.ok, false);
	if (!old.ok) assert.deepEqual([old.reason, old.details], ['stale_history', ['history[1].signature is invalid']]);
	const reordered = validatePromptRequest(body({ activity_ids: [...ids].reverse() }), verify);
	assert.equal(reordered.ok === false && reordered.reason, 'stale_history');

	const long = validatePromptRequest({ message: 'x'.repeat(2001) });
	assert.equal(long.ok === false && long.reason, 'too_long');
	const blank = validatePromptRequest({ message: ' ' });
	assert.equal(blank.ok === false && blank.reason, 'invalid');
	const mixed = validatePromptRequest({ message: 'x'.repeat(2001), history: 'no' });
	assert.equal(mixed.ok === false && mixed.reason, 'invalid', 'too_long only when every problem is a length');
});
