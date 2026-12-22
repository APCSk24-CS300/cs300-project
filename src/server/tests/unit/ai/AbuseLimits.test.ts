// T033: InFlightGuard, RepeatCache, ProjectLimiter and IpRateLimit (design 7.5). CooldownPolicy has its own file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { InFlightGuard } from '../../../src/ai/limits/InFlightGuard.ts';
import { REPEAT_TTL_MS, RepeatCache } from '../../../src/ai/limits/RepeatCache.ts';
import { MAX_CONCURRENT, ProjectBusyError, ProjectLimiter, quotaDayStart, WAIT_MS } from '../../../src/ai/limits/ProjectLimiter.ts';
import { clientAddress, createIpRateLimit, isPrivateAddress } from '../../../src/middleware/IpRateLimit.ts';
import type { ChatResult } from '../../../src/types/ChatResult.ts';

function fakeRes(sub?: string) {
	const res = Object.assign(new EventEmitter(), {
		locals: { user: sub ? { sub } : undefined } as Record<string, unknown>,
		statusCode: 200, headers: {} as Record<string, string>, body: undefined as any,
		status(code: number) { this.statusCode = code; return this; },
		set(name: string, value: string) { this.headers[name] = value; return this; },
		json(body: unknown) { this.body = body; return this; }
	});
	return res;
}

test('InFlightGuard: a second question of the same user gets 429 in_flight until the first finishes; other users pass', () => {
	const guard = new InFlightGuard();
	const mw = guard.middleware();
	let passed = 0;
	const first = fakeRes('u1');
	mw({} as any, first as any, () => { passed++; });
	const second = fakeRes('u1');
	mw({} as any, second as any, () => { passed++; });
	assert.equal(passed, 1);
	assert.equal(second.statusCode, 429);
	assert.equal(second.body.payload.data.reason, 'in_flight');
	assert.equal(second.headers['Retry-After'], '2');
	mw({} as any, fakeRes('u2') as any, () => { passed++; });
	assert.equal(passed, 2, 'another user is not blocked');
	first.emit('finish');
	first.emit('close');
	mw({} as any, fakeRes('u1') as any, () => { passed++; });
	assert.equal(passed, 3, 'free again after the first answer');
	assert.equal(guard.tryEnter('u3'), true);
	assert.equal(guard.tryEnter('u3'), false);
});

const answered = (extra: Partial<ChatResult> = {}): ChatResult =>
	({ statusCode: 200, requestId: 'r', outcome: 'answered', blocked: false, reply: 'Section 4.1 gives 5 points.', ...extra });
const q = (message: string, extra = {}) => ({ message, history: [], ...extra });

test('RepeatCache: same user, message and history within 2 minutes; never another user, conversation, or after expiry', () => {
	let now = 0;
	const cache = new RepeatCache(() => now);
	const key = RepeatCache.key('u1', q('What is section 4.1?'));
	cache.set(key, answered());
	assert.equal(cache.get(key)?.reply, 'Section 4.1 gives 5 points.');
	assert.notEqual(RepeatCache.key('u2', q('What is section 4.1?')), key, 'another user has another key');
	assert.notEqual(RepeatCache.key('u1', { message: 'What is section 4.1?', history: [{ role: 'user', text: 'hi' }] }), key, 'another conversation');
	assert.equal(RepeatCache.key('u1', q('  What is section 4.1?  ')), key, 'spaces around the message do not matter');
	now = REPEAT_TTL_MS;
	assert.equal(cache.get(key), null);
});

test('RepeatCache.cacheable: only plain answers from official documents', () => {
	assert.equal(RepeatCache.cacheable(q('x'), answered(), []), true);
	assert.equal(RepeatCache.cacheable(q('x'), answered(), ['search_policy', 'search_handbook']), true);
	assert.equal(RepeatCache.cacheable(q('x'), answered(), ['search_activities']), false, 'seats change');
	assert.equal(RepeatCache.cacheable(q('x'), answered(), ['get_my_registrations']), false, 'registrations change');
	assert.equal(RepeatCache.cacheable(q('x'), answered(), ['get_my_training_score']), false);
	assert.equal(RepeatCache.cacheable(q('x'), answered(), ['get_policy_section', 'find_university_service', 'list_activity_categories']), true,
		'official, non-personal lookups');
	for (const personal of ['get_my_score_by_section', 'get_my_schedule', 'get_my_participation_history', 'get_my_requests',
		'recommend_activities', 'find_activities_by_section', 'get_activity', 'check_registration']) {
		assert.equal(RepeatCache.cacheable(q('x'), answered(), ['get_policy_section', personal]), false, personal);
	}
	assert.equal(RepeatCache.cacheable(q('x', { actionResult: { kind: 'registration', results: [] } }), answered(), []), false);
	assert.equal(RepeatCache.cacheable(q('x'), answered({ proposal: { kind: 'registration', activities: [] } }), []), false);
	assert.equal(RepeatCache.cacheable(q('x'), answered({ outcome: 'blocked_input', blocked: true }), []), false);
});

const limits = { rpm: 3, rpd: 5 };

test('ProjectLimiter: requests per minute and per day, with Retry-After; the day is re-seeded from the log', async () => {
	let now = Date.parse('2026-12-22T10:00:00Z');
	const limiter = new ProjectLimiter({ now: () => now, counter: { async modelCallsSince() { return 3; } } });
	const slot = await limiter.acquire(limits);
	slot.beforeCall();
	slot.beforeCall();
	assert.throws(() => slot.beforeCall(), (e: unknown) => e instanceof ProjectBusyError && e.reason === 'rpd', '3 from the log + 2 = day limit');
	slot.release();

	const fresh = new ProjectLimiter({ now: () => now });
	const s = await fresh.acquire(limits);
	s.beforeCall(); s.beforeCall(); s.beforeCall();
	assert.throws(() => s.beforeCall(), (e: unknown) => e instanceof ProjectBusyError && e.reason === 'rpm' && e.retryAfterSeconds === 60);
	now += 60_000;
	s.beforeCall();
	s.release();
	await assert.rejects(fresh.acquire({ rpm: 10, rpd: 4 }), (e: unknown) => e instanceof ProjectBusyError && e.reason === 'rpd');
});

test('ProjectLimiter: at most 5 at once; a sixth waits for a place, and gives up after 5 s', async () => {
	let wake: (() => void) | null = null;
	const limiter = new ProjectLimiter({ sleep: ms => { assert.equal(ms, WAIT_MS); return new Promise(res => { wake = res; }); } });
	const slots = await Promise.all(Array.from({ length: MAX_CONCURRENT }, () => limiter.acquire({ rpm: 100, rpd: 100 })));
	assert.equal(limiter.inUse, MAX_CONCURRENT);
	const sixth = limiter.acquire({ rpm: 100, rpd: 100 });
	slots[0]!.release();
	const got = await sixth;
	assert.equal(limiter.inUse, MAX_CONCURRENT, 'the place moved to the waiter');
	const seventh = limiter.acquire({ rpm: 100, rpd: 100 });
	await new Promise(res => setImmediate(res));
	wake!();
	await assert.rejects(seventh, (e: unknown) => e instanceof ProjectBusyError && e.reason === 'concurrency');
	got.release();
	slots.slice(1).forEach(s => s.release());
	assert.equal(limiter.inUse, 0);
});

test('quotaDayStart: midnight in America/Los_Angeles', () => {
	assert.equal(quotaDayStart(Date.parse('2026-12-22T10:00:00Z')).toISOString(), '2026-12-22T08:00:00.000Z');
	assert.equal(quotaDayStart(Date.parse('2026-12-22T07:59:00Z')).toISOString(), '2026-12-21T08:00:00.000Z');
	assert.equal(quotaDayStart(Date.parse('2026-07-01T12:00:00Z')).toISOString(), '2026-07-01T07:00:00.000Z', 'daylight saving time');
});

const req = (remoteAddress: string, xff?: string) => ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} }) as any;

test('clientAddress: behind the trusted forwarder the browser address counts; a public client cannot choose its bucket', () => {
	assert.equal(clientAddress(req('172.18.0.5', '203.0.113.7')), '203.0.113.7', 'web client forwarder on the Docker network');
	assert.equal(clientAddress(req('::ffff:127.0.0.1', '198.51.100.2, 10.0.0.3')), '198.51.100.2', 'reverse proxy then forwarder');
	assert.equal(clientAddress(req('203.0.113.9', '1.2.3.4')), '203.0.113.9', 'a forged header from a public address is ignored');
	assert.equal(clientAddress(req('172.18.0.5', '172.18.0.1')), '172.18.0.1', 'everything local: the first hop');
	assert.equal(clientAddress(req('172.18.0.5')), '172.18.0.5');
	// A forwarder on a public host (AI_TRUSTED_PROXY_HOPS=1): its egress address is skipped, so users keep their own bucket.
	assert.equal(clientAddress(req('10.0.0.2', '198.51.100.2, 203.0.113.50'), isPrivateAddress, 1), '198.51.100.2');
	assert.equal(clientAddress(req('10.0.0.2', '198.51.100.2, 203.0.113.50')), '203.0.113.50', 'default 0: the last public hop');
	assert.equal(clientAddress(req('10.0.0.2', '203.0.113.50'), isPrivateAddress, 1), '203.0.113.50', 'never skips the only entry');
	assert.equal(clientAddress(req('203.0.113.9', '1.2.3.4, 5.6.7.8'), isPrivateAddress, 1), '203.0.113.9', 'public peer: header still ignored');
	assert.equal(isPrivateAddress('192.168.1.10'), true);
	assert.equal(isPrivateAddress('8.8.8.8'), false);
	assert.equal(isPrivateAddress('fd00::1'), true);
});

test('IpRateLimit: per client address, 429 with Retry-After and reason ip_limit', () => {
	let now = 0;
	const mw = createIpRateLimit(2, { now: () => now });
	let passed = 0;
	const run = (r: any) => { const res = fakeRes(); mw(r, res as any, () => { passed++; }); return res; };
	run(req('172.18.0.5', '203.0.113.7'));
	run(req('172.18.0.5', '203.0.113.7'));
	const third = run(req('172.18.0.5', '203.0.113.7'));
	assert.equal(passed, 2);
	assert.equal(third.statusCode, 429);
	assert.equal(third.body.payload.data.reason, 'ip_limit');
	assert.equal(third.headers['Retry-After'], '60');
	run(req('172.18.0.5', '203.0.113.8'));
	assert.equal(passed, 3, 'another browser behind the same forwarder has its own bucket');
	now = 60_000;
	run(req('172.18.0.5', '203.0.113.7'));
	assert.equal(passed, 4);
});
