import { describe, expect, it } from "vitest";
import { isApiError } from "@/libs/api-client";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import { signInAs } from "../../../../tests/test-utils";

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (isApiError(error)) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("managerActivityService (real service, MSW answers in tests)", () => {
  it("lists a page with its pagination and passes the filters", async () => {
    signInAs("manager1@example.invalid");
    const page = await managerActivityService.list({ page: 1, limit: 2, status: "published" });
    expect(page.items).toHaveLength(2);
    expect(page.totalItems).toBeGreaterThan(2);
    expect(page.totalPages).toBeGreaterThan(1);
    expect(page.items.every((a) => a.status === "published")).toBe(true);
    expect((await managerActivityService.list({ q: "bootcamp" })).items.map((a) => a.title)).toEqual(["Research Skills Bootcamp"]);
  });

  it("create returns the draft with its version from the ETag; update and publish send If-Match", async () => {
    signInAs("manager1@example.invalid");
    const created = await managerActivityService.create({ title: "Service test", organizationId: "1" });
    expect(created.activity.status).toBe("draft");
    expect(created.version).toBe(1);
    const updated = await managerActivityService.update(created.activity.activityId, { title: "Service test 2" }, created.version);
    expect(updated.version).toBe(2);
    const stale = await failure(managerActivityService.update(created.activity.activityId, { title: "x" }, 1));
    expect(stale.code).toBe("PRECONDITION_FAILED");
    expect((stale.body.current as { title: string }).title).toBe("Service test 2");
    const refused = await failure(managerActivityService.publish(created.activity.activityId, updated.version, { semesterId: '1', policyKey: 'fixture', interpretationRevision: 'v1', packageDigest: 'a'.repeat(64), mode: 'participation_only', publicationRef: 'fixture-1', reason: 'Test publication' }));
    expect(refused.code).toBe("NOT_PUBLISHABLE");
    expect(refused.details.map((d) => d.field)).toContain("sessions");
  });

  it("keeps the extra members of an error: the counts of a capacity warning and the allowed states", async () => {
    signInAs("manager1@example.invalid");
    const capacity = await failure(managerActivityService.update("ACT-1", { capacity: 1 }, 1));
    expect(capacity.code).toBe("CAPACITY_CONFIRMATION_REQUIRED");
    expect(capacity.body).toMatchObject({ confirmedCount: 3, excessCount: 2 });
    const move = await failure(managerActivityService.transition("ACT-DRAFT", "completed", 1));
    expect(move.code).toBe("INVALID_TRANSITION");
    expect(move.body.allowed).toEqual(["published", "cancelled"]);
  });

  it("lookups: own organizations, faculties, categories and semesters", async () => {
    signInAs("manager1@example.invalid");
    expect((await managerActivityService.organizations()).map((o) => o.organizationId)).toEqual(["1"]);
    expect((await managerActivityService.faculties()).length).toBeGreaterThan(0);
    expect((await managerActivityService.categories()).length).toBe(2);
    expect((await managerActivityService.semesters())[0]!.semesterId).toBe("20262");
  });

  it("a student is refused (403) and an unknown activity is 404", async () => {
    signInAs("student1@example.invalid");
    expect((await failure(managerActivityService.list())).status).toBe(403);
    signInAs("manager1@example.invalid");
    expect((await failure(managerActivityService.get("NOPE"))).status).toBe(404);
  });
});
