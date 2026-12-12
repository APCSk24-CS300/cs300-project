import type { MockAudit, MockDb } from "@/mocks/db/types";

/** Appends one audit entry (BR-ADM-03). Call it inside `updateDb`, with the same change it records. */
export function pushAudit(
  db: MockDb,
  entry: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  },
): void {
  const audit = (db.audit ??= []);
  const reason = entry.reason?.trim();
  const record: MockAudit = {
    id: String(audit.length + 1),
    occurredAt: new Date().toISOString(),
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    reason: reason ? reason : entry.action,
    beforeValues: entry.before ?? null,
    afterValues: entry.after ?? null,
  };
  audit.push(record);
}

export function roleVersionOf(db: MockDb, roleId: string): number {
  return db.roleVersions?.[roleId] ?? 1;
}
