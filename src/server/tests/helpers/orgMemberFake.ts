// In-memory membership store with the rules of AdminOrganizationMemberRepository, working on the ManagerWorld so that an assignment or an end
// changes the scope the manager endpoints read on the very next request (spec 007 D-054, D-055).
import type {
	AdminOrganizationMemberStore, AssignMemberInput, AssignOutcome, EndOutcome, MemberListOutcome, MemberListQuery, OrganizationMemberView, ScopeLevel
} from '../../src/types/AdminOrganizationMember.ts';
import { expectedScopeLevel } from '../../src/types/AdminOrganizationMember.ts';
import type { ChangeContext } from '../../src/types/AdminUser.ts';
import { ORGS, PARENT } from './managerWorld.ts';
import type { ManagerWorld } from './managerWorld.ts';

interface Row { id: string, orgId: string, userId: string, responsibility: string, level: ScopeLevel | null, startsAt: string, endsAt: string | null }

export class FakeOrgMemberStore implements AdminOrganizationMemberStore {
	rows: Row[] = [];
	private next = 100;
	fail = false;
	/** Role and full name of every account the test knows. */
	accounts: Record<string, { role: 'student' | 'manager' | 'administrator', name: string }> = {
		M1: { role: 'manager', name: 'Manager One' }, MC: { role: 'manager', name: 'Club Manager' }, MF: { role: 'manager', name: 'Faculty Manager' },
		MO: { role: 'manager', name: 'Office Manager' }, M3: { role: 'manager', name: 'Manager Three' }, S1: { role: 'student', name: 'Student One' }
	};
	now = () => Date.parse('2026-12-03T00:00:00Z');

	private readonly world: ManagerWorld;

	constructor(world: ManagerWorld) {
		this.world = world;
	}

	private view(r: Row): OrganizationMemberView {
		const o = ORGS[r.orgId]!;
		return {
			membershipId: r.id, organization: { id: o.organizationId, name: o.name, type: o.type, isActive: true, parentOrganizationId: PARENT[r.orgId] ?? null },
			userId: r.userId, userFullName: this.accounts[r.userId]?.name ?? r.userId, responsibility: r.responsibility, scopeLevel: r.level, startsAt: r.startsAt, endsAt: r.endsAt,
			isActive: r.endsAt === null || Date.parse(r.endsAt) > this.now()
		};
	}

	async list(organizationId: string, q: MemberListQuery): Promise<MemberListOutcome> {
		if (this.fail) throw new Error('db down');
		if (!ORGS[organizationId]) return { kind: 'not_found' };
		const all = this.rows.filter(r => r.orgId === organizationId && (q.includeEnded || r.endsAt === null || Date.parse(r.endsAt) > this.now()))
			.sort((a, b) => Number(a.endsAt !== null) - Number(b.endsAt !== null) || a.userId.localeCompare(b.userId));
		return { kind: 'ok', items: all.slice((q.page - 1) * q.limit, q.page * q.limit).map(r => this.view(r)), totalItems: all.length };
	}

	async assign(organizationId: string, input: AssignMemberInput, ctx: ChangeContext): Promise<AssignOutcome> {
		if (this.fail) throw new Error('db down');
		const org = ORGS[organizationId];
		if (!org) return { kind: 'not_found' };
		const account = this.accounts[input.userId];
		if (!account) return { kind: 'unknown_user' };
		if (account.role !== 'manager') return { kind: 'not_manager' };
		const expected = expectedScopeLevel(org.type);
		if (input.scopeLevel !== expected) return { kind: 'scope_mismatch', expected };
		if (this.rows.some(r => r.orgId === organizationId && r.userId === input.userId && r.endsAt === null)) return { kind: 'duplicate' };
		const row: Row = { id: String(this.next++), orgId: organizationId, userId: input.userId, responsibility: input.responsibility, level: input.scopeLevel, startsAt: input.startsAt, endsAt: null };
		this.rows.push(row);
		this.world.members.push({ userId: input.userId, orgId: organizationId, level: input.scopeLevel });
		this.world.audit.push({ actorUserId: ctx.actorUserId, entityType: 'OrganizationMember', entityId: row.id, action: 'organization.member_assign', reason: ctx.reason ?? 'organization.member_assign', after: { organizationId, userId: input.userId, scopeLevel: input.scopeLevel }, at: '' });
		return { kind: 'ok', member: this.view(row) };
	}

	async end(organizationId: string, membershipId: string, endsAt: string, ctx: ChangeContext): Promise<EndOutcome> {
		if (this.fail) throw new Error('db down');
		const row = this.rows.find(r => r.id === membershipId && r.orgId === organizationId);
		if (!row) return { kind: 'not_found' };
		if (row.endsAt !== null) return { kind: 'already_ended' };
		if (Date.parse(endsAt) <= Date.parse(row.startsAt)) return { kind: 'ends_before_start' };
		row.endsAt = endsAt;
		const m = this.world.members.find(x => x.userId === row.userId && x.orgId === organizationId && !x.ended);
		if (m) m.ended = true;
		this.world.audit.push({ actorUserId: ctx.actorUserId, entityType: 'OrganizationMember', entityId: row.id, action: 'organization.member_end', reason: ctx.reason ?? 'organization.member_end', before: { endsAt: null }, after: { endsAt }, at: '' });
		return { kind: 'ok', member: this.view(row) };
	}
}
