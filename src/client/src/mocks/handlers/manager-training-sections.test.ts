import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { apiUrl } from "@/mocks/utils/shape";
import { assertMatchesContract } from "../../../tests/contract";

const M1 = "manager1@example.invalid";
const STUDENT = "student1@example.invalid";

async function call(method: string, path: string, email: string, body?: unknown, version?: number) {
  const user = readDb().users.find((u) => u.email === email)!;
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${issueToken(user).token}`, "Content-Type": "application/json", ...(version ? { "If-Match": `"${version}"` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await res.json();
  assertMatchesContract(method, path, res.status, parsed);
  return { status: res.status, body: parsed, headers: res.headers };
}

describe("training section mocks, same contract as the server (spec 010)", () => {
  it("lists the 29 sections of the current policy", async () => {
    const res = await call("GET", "/manager/training-sections", M1);
    expect(res.status).toBe(200);
    expect(res.body.data.policyKey).toBe("hcmus-1028-2020-v1");
    expect(res.body.data.items).toHaveLength(29);
  });

  it("suggests at most three sections, closest first, and checks the description", async () => {
    const ok = await call("POST", "/manager/training-sections/suggestions", M1, { title: "Ngày hội hiến máu", description: "Hiến máu tình nguyện cho sinh viên toàn trường." });
    expect(ok.status).toBe(200);
    expect(ok.body.data.suggestions.length).toBeLessThanOrEqual(3);
    expect(ok.body.data.suggestions[0].sectionKey).toBe("4.1");
    expect(ok.body.data.status).toBe("ok");

    const short = await call("POST", "/manager/training-sections/suggestions", M1, { description: "short" });
    expect(short.status).toBe(400);
    expect(short.body.errors[0].field).toBe("description");
  });

  it("answers 429 with Retry-After and 503 through the failure switches, and 403 to a student", async () => {
    setMockFailures(["suggestTrainingSections:rate-limited"]);
    const busy = await call("POST", "/manager/training-sections/suggestions", M1, { description: "Hiến máu tình nguyện cho sinh viên toàn trường." });
    expect(busy.status).toBe(429);
    expect(busy.headers.get("Retry-After")).toBe("42");
    expect(busy.body.retryAfterSeconds).toBe(42);

    setMockFailures(["suggestTrainingSections:unavailable"]);
    const down = await call("POST", "/manager/training-sections/suggestions", M1, { description: "Hiến máu tình nguyện cho sinh viên toàn trường." });
    expect(down.status).toBe(503);
    expect(down.body.code).toBe("AI_UNAVAILABLE");

    setMockFailures([]);
    expect((await call("POST", "/manager/training-sections/suggestions", STUDENT, { description: "Hiến máu tình nguyện cho sinh viên toàn trường." })).status).toBe(403);
  });

  it("an activity keeps the chosen section as proposed, rejects an unknown one, and clears it with null", async () => {
    const section = { policyKey: "hcmus-1028-2020-v1", sectionKey: "4.1", reason: "A blood donation day" };
    const set = await call("PATCH", "/manager/activities/ACT-1", M1, { trainingSection: section }, 1);
    expect(set.status).toBe(200);
    expect(set.body.data.trainingSection).toMatchObject({ sectionKey: "4.1", classification: "proposed", title: "Voluntary blood donation" });

    const bad = await call("PATCH", "/manager/activities/ACT-1", M1, { trainingSection: { ...section, sectionKey: "6.9" } }, 2);
    expect(bad.status).toBe(400);
    expect(bad.body.errors.map((e: { field: string }) => e.field)).toContain("trainingSection.sectionKey");

    const cleared = await call("PATCH", "/manager/activities/ACT-1", M1, { trainingSection: null }, 2);
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.trainingSection).toBeNull();
    expect(ensureManager(readDb()).activities.find((a) => a.activityId === "ACT-1")!.trainingSection).toBeNull();
  });
});
