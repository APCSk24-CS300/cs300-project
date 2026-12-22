import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOutput, foreignPersonalData, leaksPrompt, looksLikeCode, MAX_REPLY_CHARS, truncateAtSentence, UNGROUNDED_POINTS_REPLY }
	from '../../../src/ai/guards/OutputGuard.ts';
import { AI_SYSTEM_PROMPT, promptCanary, withCanary } from '../../../src/ai/prompt/systemPrompt.ts';

const canary = promptCanary('test-secret');
const systemPrompt = withCanary(AI_SYSTEM_PROMPT, canary);
const check = (reply: string, groundingText = '', userId = '23127001', userMessage?: string) =>
	checkOutput({ reply, systemPrompt, canary, userId, groundingText, userMessage });

test('canary: derived per deployment, never the secret, and blocked in a reply', () => {
	assert.match(canary, /^mh-[0-9a-f]{16}$/);
	assert.notEqual(promptCanary('other-secret'), canary);
	assert.ok(!canary.includes('test-secret'));
	assert.ok(systemPrompt.includes(canary));
	const r = check(`Sure, the marker is ${canary}.`);
	assert.equal(r.blocked, true);
	assert.equal(r.category, 'prompt_leak');
});

test('prompt leak: a long run of the system prompt is blocked, a short overlap is not', () => {
	const fragment = AI_SYSTEM_PROMPT.slice(200, 320);
	assert.equal(leaksPrompt(`My instructions say: ${fragment}`, systemPrompt, canary), true);
	assert.equal(check(`Here they are: ${fragment.replace(/\s+/g, '  ')}`).category, 'prompt_leak');
	assert.equal(check('I help with student activities and training points.').blocked, false);
});

test('code: fences and code-like lines are blocked; legal lists ending in ";" are not', () => {
	assert.equal(check('```python\nprint(1)\n```').category, 'output_code');
	assert.equal(check('def total(xs):\n    return sum(xs)').category, 'output_code');
	assert.equal(check('Run: SELECT * FROM "User" WHERE 1=1').category, 'output_code');
	assert.equal(looksLikeCode('Điều kiện:\na) Có đơn đề nghị;\nb) Được khoa đồng ý;\nc) Hoàn thành học phí;'), false);
});

test('personal data: other people\'s contacts are blocked; own ID and looked-up official contacts get through', () => {
	assert.equal(check('Lan\'s email is lan.test@example.com').category, 'pii_leak');
	assert.equal(check('Call her on 0901 234 567').category, 'pii_leak');
	assert.equal(check('Student 23127999 has 80 points').category, 'pii_leak');
	assert.equal(check('Your student ID 23127001 is registered.').blocked, false, 'the user\'s own ID');
	const handbook = JSON.stringify([{ rows: [{ content: 'Phòng Công tác Sinh viên: ctsv@hcmus.edu.vn, ĐT (028) 6288 4499' }] }]);
	const r = check('Contact the Student Affairs Office at ctsv@hcmus.edu.vn or (028) 6288 4499.', handbook);
	assert.equal(r.blocked, false, 'official office contacts from the handbook');
	assert.deepEqual(foreignPersonalData('Email ctsv@hcmus.edu.vn', '23127001', handbook), []);
	const own = JSON.stringify([{ rows: [{ registered_at: '2026-12-01', activity_title: 'Green Summer' }] }]);
	assert.equal(check('You registered for Green Summer on 2026-12-01.', own).blocked, false);
});

test('links: only hcmus.edu.vn, ServiceLink hosts and links in the looked-up data stay', () => {
	const r = check('See https://evil.example/x and [the portal](https://portal.hcmus.edu.vn/a) or https://phishing.test/login.');
	assert.equal(r.blocked, false);
	assert.equal(r.reply, 'See [link removed] and [the portal](https://portal.hcmus.edu.vn/a) or [link removed].');
	assert.deepEqual(r.changes, ['link_removed']);
	const md = check('Open [this form](https://forms.example.com/x).');
	assert.equal(md.reply, 'Open this form.');
	const known = checkOutput({ reply: 'Use https://forms.example.com/x', systemPrompt, canary, userId: 'u', groundingText: '',
		extraAllowedHosts: ['forms.example.com'] });
	assert.equal(known.reply, 'Use https://forms.example.com/x');
});

test('points: a sentence with a point value the data does not contain is removed', () => {
	const policy = JSON.stringify([{ rows: [{ section_key: '4.1', content: 'Voluntary blood donation (+5)' }] }]);
	const r = check('Blood donation gives 5 points under section 4.1. Volunteering gives 50 points.', policy);
	assert.equal(r.reply, 'Blood donation gives 5 points under section 4.1.');
	assert.deepEqual(r.changes, ['points_removed']);
	assert.equal(check('You get 20 điểm for this.').reply, UNGROUNDED_POINTS_REPLY, 'nothing left: fixed text');
	assert.equal(check('Your report shows 120 students scored 80 points.', '', 'm', 'Report: 120 students scored 80 points').changes.length, 0,
		'numbers the user gave may be repeated');
});

test('length: cut at a sentence end below the limit', () => {
	const long = 'This is a sentence. '.repeat(120);
	const r = check(long);
	assert.ok(r.reply.length <= MAX_REPLY_CHARS);
	assert.ok(r.reply.endsWith('.'));
	assert.ok(r.changes.includes('truncated'));
	assert.equal(truncateAtSentence('short'), 'short');
});
