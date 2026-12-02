import type { Pool, PoolClient } from 'pg';
import type { ChangeContext } from '../types/AdminUser.ts';
import type { OrganizationType } from '../types/AdminLookup.ts';
import type {
	AdminOrganizationMemberStore, AssignMemberInput, AssignOutcome, EndOutcome, MemberListOutcome, MemberListQuery, OrganizationMemberView, ScopeLevel
} from '../types/AdminOrganizationMember.ts';
import { expectedScopeLevel } from '../types/AdminOrganizationMember.ts';
import { withTransaction, writeAudit } from './AdminAudit.ts';

interface Row {
	membership_id: string, organization_id: string, org_name: string, org_type: string, org_active: boolean, parent: string | null,
	user_id: string, full_name: string, responsibility: string, scope_level: string | null, starts_at: Date, ends_at: Date | null, is_active: boolean
}

const SELECT = `SELECT m.membership_id::text, o.organization_id::text, o.name AS org_name, o.type AS org_type, o.is_active AS org_active,
		o.parent_organization_id::text AS parent, m.user_id, u.full_name, m.responsibility, m.scope_level, m.starts_at, m.ends_at,
		(m.ends_at IS NULL OR m.ends_at > CURRENT_TIMESTAMP) AS is_active
	FROM "OrganizationMember" m JOIN "Organization" o ON o.organization_id = m.organization_id JOIN "User" u ON u.user_id = m.user_id`;

const view = (r: Row): OrganizationMemberView => ({
	membershipId: r.membership_id,
	organization: { id: r.organization_id, name: r.org_name, type: r.org_type as OrganizationType, isActive: r.org_active, parentOrganizationId: r.parent },
	userId: r.user_id, userFullName: r.full_name, responsibility: r.responsibility, scopeLevel: r.scope_level as ScopeLevel | null,
	startsAt: r.starts_at.toISOString(), endsAt: r.ends_at ? r.ends_at.toISOString() : null, isActive: r.is_active
});

const isId = (v: string): boolean => /^[0-9]{1,18}$/.test(v);

/**
 * Memberships of one organization for the administration screen "Organization managers" (UC-29, spec 007 D-053, D-054). Every value is a
 * bound parameter; a write and its "AuditLog" row commit or roll back together. The scope of a manager is read from these rows on every
 * request, so an assignment or an end applies from the manager's next request.
 */
export class AdminOrganizationMemberRepository implements AdminOrganizationMemberStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async list(organizationId: string, q: MemberListQuery): Promise<MemberListOutcome> {
		if (!isId(organizationId)) return { kind: 'not_found' };
		const org = await this.pool.query('SELECT 1 FROM "Organization" WHERE organization_id = $1', [organizationId]);
		if (org.rowCount === 0) return { kind: 'not_found' };
		const clause = `m.organization_id = $1${q.includeEnded ? '' : ' AND (m.ends_at IS NULL OR m.ends_at > CURRENT_TIMESTAMP)'}`;
		const total = await this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n FROM "OrganizationMember" m WHERE ${clause}`, [organizationId]);
		const { rows } = await this.pool.query<Row>(
			`${SELECT} WHERE ${clause} ORDER BY (m.ends_at IS NOT NULL AND m.ends_at <= CURRENT_TIMESTAMP), lower(u.full_name), m.membership_id LIMIT $2 OFFSET $3`,
			[organizationId, q.limit, (q.page - 1) * q.limit]);
		return { kind: 'ok', items: rows.map(view), totalItems: Number(total.rows[0]!.n) };
	}

	async assign(organizationId: string, input: AssignMemberInput, ctx: ChangeContext): Promise<AssignOutcome> {
		if (!isId(organizationId)) return { kind: 'not_found' };
		return withTransaction(this.pool, async (client): Promise<AssignOutcome> => {
			const org = await client.query<{ type: string }>('SELECT type FROM "Organization" WHERE organization_id = $1 FOR SHARE', [organizationId]);
			if (org.rowCount === 0) return { kind: 'not_found' };
			const user = await client.query<{ role: string | null }>(
				`SELECT (SELECT r.code FROM "UserRole" ur JOIN "Role" r ON r.role_id = ur.role_id WHERE ur.user_id = u.user_id LIMIT 1) AS role
				 FROM "User" u WHERE u.user_id = $1`, [input.userId]);
			if (user.rowCount === 0) return { kind: 'unknown_user' };
			if (user.rows[0]!.role !== 'manager') return { kind: 'not_manager' };
			const expected = expectedScopeLevel(org.rows[0]!.type as OrganizationType);
			if (input.scopeLevel !== expected) return { kind: 'scope_mismatch', expected };
			const open = await client.query('SELECT 1 FROM "OrganizationMember" WHERE organization_id = $1 AND user_id = $2 AND ends_at IS NULL FOR UPDATE', [organizationId, input.userId]);
			if ((open.rowCount ?? 0) > 0) return { kind: 'duplicate' };
			const inserted = await client.query<{ id: string }>(
				`INSERT INTO "OrganizationMember" (organization_id, user_id, responsibility, starts_at, scope_level) VALUES ($1, $2, $3, $4, $5) RETURNING membership_id::text AS id`,
				[organizationId, input.userId, input.responsibility, input.startsAt, input.scopeLevel]);
			const id = inserted.rows[0]!.id;
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'OrganizationMember', entityId: id, action: 'organization.member_assign', reason: ctx.reason,
				after: { organizationId, userId: input.userId, scopeLevel: input.scopeLevel, responsibility: input.responsibility, startsAt: input.startsAt }
			});
			return { kind: 'ok', member: await this.load(client, id) };
		});
	}

	async end(organizationId: string, membershipId: string, endsAt: string, ctx: ChangeContext): Promise<EndOutcome> {
		if (!isId(organizationId) || !isId(membershipId)) return { kind: 'not_found' };
		return withTransaction(this.pool, async (client): Promise<EndOutcome> => {
			const cur = await client.query<{ starts_at: Date, ends_at: Date | null, user_id: string, scope_level: string | null }>(
				'SELECT starts_at, ends_at, user_id, scope_level FROM "OrganizationMember" WHERE membership_id = $1 AND organization_id = $2 FOR UPDATE', [membershipId, organizationId]);
			if (cur.rowCount === 0) return { kind: 'not_found' };
			const row = cur.rows[0]!;
			if (row.ends_at !== null) return { kind: 'already_ended' };
			if (new Date(endsAt).getTime() <= row.starts_at.getTime()) return { kind: 'ends_before_start' };
			await client.query('UPDATE "OrganizationMember" SET ends_at = $1 WHERE membership_id = $2', [endsAt, membershipId]);
			await writeAudit(client, {
				actorUserId: ctx.actorUserId, entityType: 'OrganizationMember', entityId: membershipId, action: 'organization.member_end', reason: ctx.reason,
				before: { organizationId, userId: row.user_id, scopeLevel: row.scope_level, endsAt: null }, after: { endsAt }
			});
			return { kind: 'ok', member: await this.load(client, membershipId) };
		});
	}

	private async load(client: PoolClient, membershipId: string): Promise<OrganizationMemberView> {
		const { rows } = await client.query<Row>(`${SELECT} WHERE m.membership_id = $1`, [membershipId]);
		return view(rows[0]!);
	}
}
