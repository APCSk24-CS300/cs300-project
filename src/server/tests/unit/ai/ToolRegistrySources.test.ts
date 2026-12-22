import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handbookSource, MAX_SOURCES, newToolSession, policySource, ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'u1', roles: ['student'], facultyId: 'F1' };
const passage = (section: string) => ({ policy_key: 'hcmus-1028-2020-v1', section_key: section, trust: 'official' as const, distance: 0.1,
	content: `Training policy section ${section}: Volunteering` });
const HEADER = 'Sổ tay sinh viên 2025-2026 (HCMUS) › Quy chế đào tạo › Chương 3 › Điều 12. Hoãn thi &amp; thi bù (page 75)';
const piece = (unit: string, chunk = 0) => ({ source: `stsv-2025:${unit}#${chunk}`, trust: 'official' as const, distance: 0.2,
	content: `${HEADER}\nSinh viên được hoãn thi khi ...` });

test('labels: policy section; handbook part, chapter, article and page without the handbook title, unescaped', () => {
	assert.deepEqual(policySource(passage('4.1')),
		{ kind: 'policy', policy_key: 'hcmus-1028-2020-v1', section_key: '4.1', label: 'Training policy, section 4.1' });
	assert.deepEqual(handbookSource(piece('042', 1)), { kind: 'handbook', ref: 'stsv-2025:042',
		label: 'Student handbook: Quy chế đào tạo › Chương 3 › Điều 12. Hoãn thi & thi bù (page 75)' });
});

test('search_policy and search_handbook rows are collected in the session, deduplicated, at most 6', async () => {
	const policy = {
		async searchPolicy() { return [passage('4.1'), passage('4.1'), passage('2.3')]; },
		async searchHandbook() { return [piece('042', 0), piece('042', 1), piece('043'), piece('044'), piece('045'), piece('046')]; }
	};
	const r = new ToolRegistry(new FakeToolDataStore(), Date.now, policy);
	const session = newToolSession();
	await r.run(student, { name: 'search_policy', args: { query: 'hiến máu' } }, session);
	await r.run(student, { name: 'search_policy', args: { query: 'hiến máu lần 2' } }, session);
	assert.deepEqual(session.sources.map(s => s.kind === 'policy' ? s.section_key : s.ref), ['4.1', '2.3']);
	await r.run(student, { name: 'search_handbook', args: { query: 'hoãn thi' } }, session);
	assert.equal(session.sources.length, MAX_SOURCES);
	assert.deepEqual(session.sources.slice(2).map(s => s.kind === 'handbook' ? s.ref : ''),
		['stsv-2025:042', 'stsv-2025:043', 'stsv-2025:044', 'stsv-2025:045']);
});

test('rejected calls and other tools add no sources', async () => {
	const r = new ToolRegistry(new FakeToolDataStore(), Date.now, { async searchPolicy() { return [passage('4.1')]; } });
	const session = newToolSession();
	await r.run(student, { name: 'search_policy', args: { query: 'x', limit: 9 } }, session);
	await r.run(student, { name: 'search_activities', args: { query: 'x' } }, session);
	assert.deepEqual(session.sources, []);
});
