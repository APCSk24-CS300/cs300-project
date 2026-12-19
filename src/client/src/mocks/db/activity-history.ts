import { MOCK_ORGANIZATIONS } from "@/mocks/db/lookups";
import { pushAudit } from "@/mocks/db/admin";
import { ensureManager, isActiveMember, ORGANIZATION_PARENT } from "@/mocks/db/manager-activities";
import type { MockDb } from "@/mocks/db/types";

const name = (id: string) => MOCK_ORGANIZATIONS.find((o) => o.id === id)?.name ?? `Organization ${id}`;

/**
 * Where a change came from, with the server's rule (spec 007 D-099): a membership of the owning organization is its own scope; else the
 * nearest faculty membership above it is a `faculty` parent scope; else an office membership is an `office` one.
 */
export function changeOrigin(db: MockDb, userId: string, activityId: string): Record<string, unknown> {
  const m = ensureManager(db);
  const owning = m.activities.find((a) => a.activityId === activityId)?.organizationId;
  if (!owning) return {};
  const mine = m.members.filter((x) => x.userId === userId && x.scopeLevel && isActiveMember(x));
  const from = (actor: string | null, actorScope?: "faculty" | "office") => ({
    ...(actorScope ? { actorScope } : {}),
    actorOrganizationId: actor, actorOrganizationName: actor ? name(actor) : null,
    owningOrganizationId: owning, owningOrganizationName: name(owning),
  });
  if (mine.some((x) => x.organizationId === owning)) return from(owning);
  for (let id = ORGANIZATION_PARENT[owning], depth = 0; id && depth < 20; id = ORGANIZATION_PARENT[id], depth += 1) {
    if (mine.some((x) => x.scopeLevel === "faculty" && x.organizationId === id)) return from(id, "faculty");
  }
  const office = mine.find((x) => x.scopeLevel === "office");
  return office ? from(office.organizationId, "office") : from(null);
}

/** One audit row of a change to an activity, with its origin in the after values (also for a removal). */
export function recordChange(
  db: MockDb,
  change: { actorId: string; activityId: string; action: string; reason: string; before?: Record<string, unknown>; after?: Record<string, unknown>; announcementId?: string },
): void {
  pushAudit(db, {
    actorId: change.actorId,
    action: change.action,
    entityType: change.announcementId ? "ActivityAnnouncement" : "Activity",
    entityId: change.announcementId ?? change.activityId,
    reason: change.reason,
    before: change.before,
    after: { ...(change.announcementId ? { activityId: change.activityId } : {}), ...change.after, ...changeOrigin(db, change.actorId, change.activityId) },
  });
}
