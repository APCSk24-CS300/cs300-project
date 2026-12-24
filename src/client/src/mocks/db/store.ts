import { createSeed, migrateAdmin, migrateAi, migrateHub, migrateOwnParticipationPermissions, migrateProfile } from "@/mocks/db/seed";
import { clearAvatarFiles } from "@/mocks/db/avatar-files";
import { resetReferenceData } from "@/mocks/db/reference-data";
import { seedVerificationDemo } from "@/mocks/db/function7-verification";
import { migratePermissionModel } from "@/mocks/db/permissions";
import type { MockDb, OperationId } from "@/mocks/db/types";

/** Persistent mock store (research R3): survives reloads so admin-created accounts can sign in. */
export const MOCK_DB_KEY = "myhcmus:mock-db:v1";

let memoryFallback: MockDb | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDb(): MockDb {
  const store = storage();
  if (!store) {
    memoryFallback ??= createSeed();
    seedVerificationDemo(memoryFallback);
    return memoryFallback;
  }
  try {
    const raw = store.getItem(MOCK_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb;
      if (parsed && parsed.version === 1) {
        // Stores written before plans 005/006 / UC-06 lack the hub data / avatarUrl / ai.chat: add it, keep everything else.
        const hub = migrateHub(parsed);
        const profile = migrateProfile(parsed);
        const admin = migrateAdmin(parsed);
        const ai = migrateAi(parsed);
        const permissions = migratePermissionModel(parsed);
        const participation = migrateOwnParticipationPermissions(parsed);
        const verification = seedVerificationDemo(parsed);
        if (hub || profile || admin || ai || permissions || participation || verification) {
          writeDb(parsed);
        }
        return parsed;
      }
    }
  } catch {
    // corrupted -> re-seed below
  }
  const seed = createSeed();
  seedVerificationDemo(seed);
  writeDb(seed);
  return seed;
}

export function writeDb(db: MockDb): void {
  const store = storage();
  if (!store) {
    memoryFallback = db;
    return;
  }
  try {
    store.setItem(MOCK_DB_KEY, JSON.stringify(db));
  } catch {
    memoryFallback = db;
  }
}

/** Read-modify-write helper. */
export function updateDb<T>(mutate: (db: MockDb) => T): T {
  const db = readDb();
  const result = mutate(db);
  writeDb(db);
  return result;
}

export function resetMockDb(): void {
  memoryFallback = null;
  resetReferenceData();
  clearAvatarFiles();
  const seed = createSeed();
  seedVerificationDemo(seed);
  writeDb(seed);
}

export function setMockFailures(failures: OperationId[]): void {
  updateDb((db) => {
    db.failures = [...failures];
  });
}
