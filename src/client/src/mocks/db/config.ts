import { MOCK_SEMESTERS } from "@/mocks/db/lookups";
import type { MockConfig, MockDb } from "@/mocks/db/types";

type Status = "draft" | "scheduled" | "active" | "superseded";

/** Seed of the configuration the mock starts with: two categories (one used by activities), two criteria with one used rule each. */
export function createConfigSeed(): MockConfig {
  const start = "2026-09-01T00:00:00.000+07:00";
  return {
    categories: [
      { id: "1", name: "Volunteering", description: "Community work", active: true, version: 1 },
      { id: "2", name: "Research", description: "", active: true, version: 1 },
    ],
    activitiesByCategory: { "1": 3 },
    criteria: [
      { id: "1", code: "SEED-COMMUNITY", name: "Community engagement", description: "", active: true, version: 1 },
      { id: "2", code: "SEED-ACADEMIC", name: "Academic development", description: "", active: true, version: 1 },
    ],
    versions: [
      { id: "1", criterionId: "1", semesterId: "20261", activationAt: start, activatedAt: start, weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, version: 1 },
      { id: "2", criterionId: "2", semesterId: "20261", activationAt: start, activatedAt: start, weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, version: 1 },
    ],
    usedVersions: ["1"],
    awardsByCriterion: { "1": 5 },
    semesterIds: MOCK_SEMESTERS.map((s) => s.id),
    seq: 100,
  };
}

/** Stores written before specs/006-system-admin have no configuration: add it once. */
export function ensureConfig(db: MockDb): MockConfig {
  db.config ??= createConfigSeed();
  return db.config;
}

interface Times {
  id: string;
  criterionId: string;
  semesterId: string;
  activationAt: string;
  activatedAt: string | null;
}

/**
 * Derived, never stored (data-model.md): draft = not activated; scheduled = activated for a future time; active = the latest
 * activated version of its criterion and semester whose time has passed; superseded = a later such version exists.
 */
export function policyStatusOf(row: Times, all: Times[], now = Date.now()): Status {
  if (row.activatedAt === null) return "draft";
  if (Date.parse(row.activationAt) > now) return "scheduled";
  const latest = all
    .filter((s) => s.criterionId === row.criterionId && s.semesterId === row.semesterId && s.activatedAt !== null && Date.parse(s.activationAt) <= now)
    .sort((a, b) => Date.parse(b.activationAt) - Date.parse(a.activationAt) || Number(b.id) - Number(a.id))[0];
  return latest && latest.id === row.id ? "active" : "superseded";
}
