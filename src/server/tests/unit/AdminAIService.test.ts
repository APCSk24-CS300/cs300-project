// T046: AdminAIService setting validation and the budget alert sent once per month (BudgetGuard).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminAIService } from '../../src/services/AdminAIService.ts';
import { BudgetGuard, saigonMonth } from '../../src/ai/limits/BudgetGuard.ts';
import { FakeAdminAiStore } from '../helpers/fakes.ts';

test('settings: each type is checked and stored as text; prices as JSON', async () => {
	const store = new FakeAdminAiStore();
	const service = new AdminAIService(store);
	const out = await service.updateSettings({ changes: {
		'ai.enabled': false, 'ai.budget_alert_percent': 90, 'ai.limit.week.manager': 500000, 'ai.model.chat': 'gemini-2.5-pro',
		'ai.price.gemini-2.5-pro': { inPer1m: 1.25, outPer1m: 10 }
	}, reason: 'Term start' }, 'admin-1');
	assert.equal(out.kind, 'ok');
	assert.equal(store.settings['ai.enabled'], 'false');
	assert.equal(store.settings['ai.budget_alert_percent'], '90');
	assert.equal(store.settings['ai.price.gemini-2.5-pro'], '{"in_per_1m":1.25,"out_per_1m":10}');
	assert.equal(store.audit.length, 1);
});

test('settings: bad values are refused with one error per field and nothing is written', async () => {
	const store = new FakeAdminAiStore();
	const service = new AdminAIService(store);
	const cases: [Record<string, unknown>, string][] = [
		[{ 'ai.budget_alert_percent': 0 }, 'changes.ai.budget_alert_percent'],
		[{ 'ai.budget_alert_percent': 50.5 }, 'changes.ai.budget_alert_percent'],
		[{ 'ai.monthly_budget_usd': -1 }, 'changes.ai.monthly_budget_usd'],
		[{ 'ai.monthly_budget_usd': '5' }, 'changes.ai.monthly_budget_usd'],
		[{ 'ai.enabled': 'false' }, 'changes.ai.enabled'],
		[{ 'ai.model.chat': 'Gemini Pro; DROP' }, 'changes.ai.model.chat'],
		[{ 'ai.price.x': { inPer1m: 1 } }, 'changes.ai.price.x'],
		[{ 'ai.budget_alert_sent_month': '2026-12' }, 'changes.ai.budget_alert_sent_month'],
		[{ 'SystemSetting.other': 1 }, 'changes.SystemSetting.other']
	];
	for (const [changes, field] of cases) {
		const out = await service.updateSettings({ changes, reason: 'x' }, 'admin-1');
		assert.equal(out.kind, 'invalid', JSON.stringify(changes));
		assert.deepEqual(out.kind === 'invalid' && out.errors.map(e => e.field), [field]);
	}
	const noReason = await service.updateSettings({ changes: { 'ai.enabled': true } }, 'admin-1');
	assert.deepEqual(noReason.kind === 'invalid' && noReason.errors.map(e => e.field), ['reason']);
	const empty = await service.updateSettings({ changes: {}, reason: 'x' }, 'admin-1');
	assert.deepEqual(empty.kind === 'invalid' && empty.errors.map(e => e.field), ['changes']);
	assert.equal(store.audit.length, 0);
});

test('range: defaults to 30 days, refuses from after to and more than 366 days', () => {
	const service = new AdminAIService(new FakeAdminAiStore(), () => Date.parse('2026-12-22T00:00:00Z'));
	const errors: { field: string }[] = [];
	const r = service.range({}, errors as any);
	assert.equal(r.to.toISOString(), '2026-12-22T00:00:00.000Z');
	assert.equal(r.from.toISOString(), '2026-11-22T00:00:00.000Z');
	service.range({ from: '2026-12-23', to: '2026-12-22' }, errors as any);
	service.range({ from: '2024-01-01', to: '2026-01-01' }, errors as any);
	assert.deepEqual(errors.map(e => e.field), ['from', 'from']);
});

test('saigonMonth: the month starts at midnight Asia/Saigon', () => {
	assert.deepEqual(saigonMonth(Date.parse('2026-11-30T17:00:00Z')), { key: '2026-12', start: new Date('2026-11-30T17:00:00Z') });
	assert.equal(saigonMonth(Date.parse('2026-11-30T16:59:59Z')).key, '2026-11');
});

test('BudgetGuard: stops at the budget, alerts once per month at the alert percentage, never on a zero budget', async () => {
	let now = Date.parse('2026-12-10T00:00:00Z');
	let cost = 3.9;
	const queued: { recipientUserId: string }[] = [];
	const store = new FakeAdminAiStore();
	const guard = new BudgetGuard({ costs: { async costSince() { return cost; } }, alerts: store,
		notifications: { async queueMany(inputs) { queued.push(...inputs); return inputs.length; } }, now: () => now });
	assert.equal((await guard.check(5, 80)).exceeded, false);
	assert.equal(queued.length, 0, '78% is below the alert');
	guard.add(0.2);
	const at82 = await guard.check(5, 80);
	assert.equal(Math.round(at82.usedPercent), 82, 'a logged cost counts before the next read');
	assert.equal(queued.length, 1);
	now += 60_000; cost = 4.5;
	await guard.check(5, 80);
	assert.equal(queued.length, 1, 'once per month, also after a new read');
	now += 60_000; cost = 5;   // past the 30 s cache, so the new total is read
	assert.equal((await guard.check(5, 80)).exceeded, true);
	assert.equal((await guard.check(0, 80)).exceeded, false, 'a budget of 0 means no budget');

	now = Date.parse('2027-01-02T00:00:00Z');
	cost = 4.1;
	await guard.check(5, 80);
	assert.equal(queued.length, 2, 'a new month alerts again');
	assert.equal(store.alertMonth, '2027-01');
});

test('BudgetGuard: another server already sent this month\'s alert; the log cannot be read', async () => {
	const store = new FakeAdminAiStore();
	store.alertMonth = saigonMonth(Date.now()).key;
	const queued: unknown[] = [];
	let fail = false;
	const guard = new BudgetGuard({ costs: { async costSince() { if (fail) throw new Error('down'); return 4.5; } }, alerts: store,
		notifications: { async queueMany(inputs) { queued.push(...inputs); return inputs.length; } } });
	await guard.check(5, 80);
	assert.equal(queued.length, 0);
	fail = true;
	const fresh = new BudgetGuard({ costs: { async costSince() { throw new Error('down'); } } });
	assert.equal((await fresh.check(5, 80)).exceeded, false, 'an unreadable log does not stop every question');
});
