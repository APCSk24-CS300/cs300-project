import { msg } from "@/i18n/message";
import type { OrganizationOption } from "@/features/admin-lookups/types/admin-lookups";

export interface OrganizationNode {
  organization: OrganizationOption;
  children: OrganizationNode[];
}

/** Office first, then faculties and departments, then clubs: the wider scopes lead each level. */
const TYPE_RANK: Record<string, number> = { student_affairs_office: 0, faculty: 1, faculty_unit: 1, department: 2, club: 3 };

export function organizationTypeLabel(type: string): string {
  if (type === "student_affairs_office") return msg("adminOrganizations.type.office");
  if (type === "club") return msg("adminOrganizations.type.club");
  return type === "department" ? msg("adminOrganizations.type.department") : msg("adminOrganizations.type.faculty");
}

const order = (a: OrganizationOption, b: OrganizationOption) => (TYPE_RANK[a.type] ?? 9) - (TYPE_RANK[b.type] ?? 9) || a.name.localeCompare(b.name);

/**
 * The tree of `parentOrganizationId` (D-053). Every organization appears exactly once: one whose parent is not in the list becomes a root,
 * and the members of a parent cycle are added as roots instead of being lost.
 */
export function buildOrganizationTree(all: OrganizationOption[]): OrganizationNode[] {
  const ids = new Set(all.map((o) => o.id));
  const seen = new Set<string>();
  const node = (organization: OrganizationOption): OrganizationNode => {
    seen.add(organization.id);
    const children = all.filter((o) => o.parentOrganizationId === organization.id && !seen.has(o.id)).sort(order);
    return { organization, children: children.map(node) };
  };
  const roots = all.filter((o) => !o.parentOrganizationId || !ids.has(o.parentOrganizationId)).sort(order).map(node);
  for (const o of [...all].sort(order)) if (!seen.has(o.id)) roots.push(node(o));
  return roots;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

/** The matching organizations with the path above them; a matching organization keeps everything below it. Accents are ignored. */
export function filterOrganizationTree(nodes: OrganizationNode[], search: string): OrganizationNode[] {
  const wanted = plain(search.trim());
  if (!wanted) return nodes;
  return nodes.flatMap((n) => {
    if (plain(n.organization.name).includes(wanted)) return [n];
    const children = filterOrganizationTree(n.children, search);
    return children.length > 0 ? [{ ...n, children }] : [];
  });
}
