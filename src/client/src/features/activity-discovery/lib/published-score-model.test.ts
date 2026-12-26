import { describe, expect, it } from "vitest";
import { toActivityCardModel } from "./card-model";
import type { DiscoverySummary } from "../types";

const base = { id: "A1", title: "Activity", category: "Volunteer", organization: "Org", startsAt: null, endsAt: null,
  location: null, sessionCount: 1, capacity: null, confirmedCount: 0, availableSeats: null, waitlistEnabled: false,
  waitlistCount: 0, registrationOpensAt: "2026-01-01", registrationClosesAt: "2026-01-02", registrationState: "open",
  myRegistration: null, isFollowed: false, activityStatus: "published", semester: { id: 1, name: "HK1" }, topic: "neither", score: null } satisfies DiscoverySummary;

describe("published Base projection in Discovery card model", () => {
  it("retains the existing server projection without deriving earned points", () => {
    const score = { basePoints: 10, criterionId: "42", criterion: "4.2" };
    expect(toActivityCardModel({ ...base, score }).publishedScore).toEqual(score);
    expect(toActivityCardModel(base).publishedScore).toBeNull();
  });
});
