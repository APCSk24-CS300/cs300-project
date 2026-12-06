// Where a change to an activity came from (spec 007 FR-056, D-099). Pure rules, shared by the SQL repositories and the test fakes.
import type { ChangeOrigin } from '../types/ManagerActivity.ts';

export interface OriginOrganization {
	organizationId: string,
	name: string
}

export interface OriginMembership extends OriginOrganization {
	level: 'club' | 'faculty' | 'office'
}

/**
 * The organization a person acted for on an activity. A direct membership of the owning organization wins and is not a parent scope; else the
 * nearest faculty membership above it (`faculty`); else an office membership (`office`).
 * @param {OriginMembership[]} memberships - The person's active memberships that have a scope level.
 * @param {OriginOrganization[]} chain - The owning organization first, then its parents, nearest first.
 * @returns {ChangeOrigin | undefined} Undefined when the owning organization is unknown.
 */
export function changeOrigin(memberships: OriginMembership[], chain: OriginOrganization[]): ChangeOrigin | undefined {
	const owning = chain[0];
	if (!owning) return undefined;
	const from = (actor: OriginOrganization | null, actorScope?: ChangeOrigin['actorScope']): ChangeOrigin => ({
		...(actorScope ? { actorScope } : {}),
		actorOrganizationId: actor?.organizationId ?? null, actorOrganizationName: actor?.name ?? null,
		owningOrganizationId: owning.organizationId, owningOrganizationName: owning.name
	});
	if (memberships.some(m => m.organizationId === owning.organizationId)) return from(owning);
	for (const above of chain.slice(1)) {
		if (memberships.some(m => m.level === 'faculty' && m.organizationId === above.organizationId)) return from(above, 'faculty');
	}
	const office = memberships.find(m => m.level === 'office');
	return office ? from(office, 'office') : from(null);
}
