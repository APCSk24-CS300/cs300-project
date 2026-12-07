import { ensureManager, type MockActivity, type MockRegistration } from "@/mocks/db/manager-activities";
import type { MockDb } from "@/mocks/db/types";
import type { components } from "@/types/openapi.gen";

type Receipt = components["schemas"]["VerifyReceipt"];
export const officialConfirmationMockActivityId = "UC21-E1-CONFIRM";
export interface StoredVerification {
  actor: string;
  revision: string;
  reason: string;
  summary: Omit<Receipt, "results">;
  results: Receipt["results"]["items"];
}

interface VerificationFixture {
  completedAt: string;
  hasScoringConfiguration: boolean;
  independentCredit: string[];
  invalidatedParticipation: Record<string, string>;
  receipts: StoredVerification[];
}

export type VerificationDemo = Record<string, VerificationFixture>;

/** Controlled inputs for the mock worker. Each completion instant is fixed when the demo is seeded. */
export function seedVerificationDemo(db: MockDb): boolean {
  const manager = ensureManager(db);
  if (manager.verificationDemo) return false;
  manager.verificationDemo = {};
  const template = manager.activities.find(activity => activity.activityId === "ACT-DONE");
  if (!template) return true;

  const now = Date.now();
  const hours = (value: number) => value * 3600000;
  const seed = (key: string, title: string, age: number, registrations: MockRegistration[],
    options: Partial<Omit<VerificationFixture, "completedAt">> = {}) => {
    const activityId = `UC21-DEMO-${key}`;
    const completion = now - hours(age);
    const time = (before: number) => new Date(completion - hours(before)).toISOString();
    const activity: MockActivity = {
      ...template, activityId, title: `UC-21 demo · ${title}`, organizationId: "1", status: "completed",
      minAttendedSessions: 1, version: 1, updatedAt: time(0), description: "Controlled verification fixture",
      registrationOpensAt: time(72), registrationClosesAt: time(24), cancellationDeadline: time(24),
      sessions: [{ sessionId: `s-${activityId}`, startsAt: time(2), endsAt: time(1), accessMode: "offline",
        location: "Demo room", accessLink: null, capacity: null }],
    };
    manager.activities.push(activity);
    manager.links.push(`user-002|${activityId}`);
    manager.registrations.push(...registrations.map(row => ({ ...row, activityId })));
    manager.verificationDemo![activityId] = {
      completedAt: time(0), hasScoringConfiguration: true, independentCredit: [], invalidatedParticipation: {}, receipts: [], ...options,
    };
  };
  const registration = (id: number, userId: string, verified = false): MockRegistration => ({
    id: `R${id}`, activityId: "", userId, status: "confirmed", registeredAt: id, queue: null, attended: true, verified,
  });
  seed("PENDING", "Pending review", 24, [
    registration(7101, "user-001"), registration(7102, "user-s2"), registration(7103, "user-s3"),
  ], { independentCredit: ["7102"], invalidatedParticipation: { "7103": "7303" } });
  seed("OVERDUE", "Overdue follow-up", 144, [registration(7111, "user-001", true), registration(7112, "user-s2")]);
  seed("BLOCKED", "Scoring configuration unavailable", 48, [registration(7121, "user-001")], { hasScoringConfiguration: false });
  return true;
}
