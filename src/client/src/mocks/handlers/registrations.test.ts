import { beforeEach, describe, expect, it } from "vitest";
import { readDb } from "@/mocks/db/store";
import { readRegistrationDb, resetRegistrationDb } from "@/mocks/db/registration-store";
import { issueToken } from "@/mocks/utils/token";

/**
 * The MSW registration handlers must answer like src/server RegistrationRoute / RegistrationController
 * (src/specs/006-activity-registration/contracts/registration-api.md).
 */
const BASE = "http://localhost:8080/api/v1";
const STUDENT = "student1@example.invalid";
const MANAGER = "manager1@example.invalid";
const ADMIN = "admin@example.invalid";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function call(path: string, { method = "GET", body, as = STUDENT }: { method?: string; body?: unknown; as?: string | null } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(as ? { Authorization: `Bearer ${tokenFor(as)}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as { payload?: { message: string; data?: unknown } }) : null;
  const data = json?.payload?.data as Record<string, unknown> | undefined;
  const details = (data?.details as { code: string }[] | undefined) ?? [];
  return { status: res.status, data: data as never, codes: details.map((d) => d.code) };
}

beforeEach(() => resetRegistrationDb());

describe("registration handlers: access", () => {
  it("needs a token and the matching permission", async () => {
    expect((await call("/activities/open", { as: null })).status).toBe(401);
    expect((await call("/activities/open", { as: MANAGER })).status).toBe(403);
    expect((await call("/manager/activities", { as: STUDENT })).status).toBe(403);
    expect((await call("/activities/ACT-M01/registrations", { method: "POST", body: {}, as: ADMIN })).status).toBe(403);
  });
});

describe("registration handlers: UC-10 / UC-13", () => {
  it("opens every homepage demo card and allows a student to act on its detail", async () => {
    for (const id of ["act-001", "act-002", "act-003", "act-004", "act-005"]) {
      const detail = await call(`/activities/${id}`, { as: null });
      expect(detail.status, id).toBe(200);
      expect((detail.data as { title: string; sessions: unknown[] }).title, id).toBeTruthy();
      expect((detail.data as { sessions: unknown[] }).sessions.length, id).toBeGreaterThan(0);
    }
    expect((await call("/activities/act-001/follow", { method: "POST" })).status).toBe(200);
    expect((await call("/activities/act-001/registrations", { method: "POST", body: {} })).status).toBe(201);
  });

  it("lists open activities with state and the student's own entry", async () => {
    const r = await call("/activities/open");
    expect(r.status).toBe(200);
    const list = r.data as { id: string; registrationState: string; myRegistration: { status: string } | null }[];
    const byId = Object.fromEntries(list.map((a) => [a.id, a]));
    expect(byId["ACT-M01"]!.registrationState).toBe("open");
    expect(byId["ACT-M03"]!.registrationState).toBe("full");
    expect(byId["ACT-M05"]!.registrationState).toBe("upcoming");
    expect(byId["ACT-M08"]!.myRegistration?.status).toBe("waitlisted");
    expect(byId["ACT-M09"]).toBeUndefined(); // closed
    expect(byId["ACT-M10"]).toBeUndefined(); // completed
  });

  it("registers, then rejects a duplicate", async () => {
    const ok = await call("/activities/ACT-M01/registrations", { method: "POST", body: {} });
    expect(ok.status).toBe(201);
    expect((ok.data as { registration: { status: string } }).registration.status).toBe("confirmed");
    const again = await call("/activities/ACT-M01/registrations", { method: "POST", body: {} });
    expect([again.status, again.codes]).toEqual([409, ["ALREADY_REGISTERED"]]);
  });

  it("maps the rules to their codes", async () => {
    const post = (id: string, body: unknown = {}) => call(`/activities/${id}/registrations`, { method: "POST", body });
    expect((await post("ACT-M04")).codes).toEqual(["NOT_ELIGIBLE"]);
    expect((await post("ACT-M05")).codes).toEqual(["REGISTRATION_CLOSED"]);
    expect((await post("ACT-M02")).codes).toEqual(["SESSION_REQUIRED"]);
    expect((await post("ACT-M02", { sessionIds: ["999"] })).codes).toEqual(["INVALID_SESSION"]);
    expect((await post("ACT-M02", { sessionIds: ["203"] })).codes).toEqual(["SESSION_FULL"]);
    expect((await post("ACT-M03")).codes).toEqual(["WAITLIST_AVAILABLE"]);
    expect((await post("ACT-M06")).codes).toEqual(["SCHEDULE_CONFLICT"]);
    expect((await post("NOPE")).status).toBe(404);

    const warned = await post("ACT-M02", { sessionIds: ["201"] });
    expect(warned.status).toBe(201);
    expect((warned.data as { warnings: { code: string }[] }).warnings.map((w) => w.code)).toEqual(["BELOW_MIN_SESSIONS"]);

    const acknowledged = await post("ACT-M06", { acknowledgeConflicts: true });
    expect(acknowledged.status).toBe(201);
  });

  it("joins the waiting list at the end of the FIFO queue", async () => {
    const r = await call("/activities/ACT-M03/registrations", { method: "POST", body: { joinWaitlist: true } });
    expect(r.status).toBe(201);
    expect((r.data as { registration: { status: string; queuePosition: number } }).registration).toMatchObject({ status: "waitlisted", queuePosition: 2 });
  });
});

describe("registration handlers: UC-11 / UC-12 / UC-13 A7", () => {
  it("lists my registrations newest first and denies other students' records", async () => {
    const r = await call("/registrations/me");
    const list = r.data as { activityId: string; status: string; canCancel: boolean }[];
    expect(list.map((x) => x.activityId)).toEqual(["ACT-M11", "ACT-M08", "ACT-M07", "ACT-M09", "ACT-M10"]);
    expect(list.find((x) => x.activityId === "ACT-M09")!.canCancel).toBe(false);
    const someoneElse = readRegistrationDb().registrations.find((x) => x.userId === "stu-101")!;
    expect((await call(`/registrations/${someoneElse.id}`)).status).toBe(403);
  });

  it("cancels before the deadline, refuses after it, and leaves the waiting list with 204", async () => {
    const mine = readRegistrationDb().registrations.filter((x) => x.userId === "user-001");
    const club = mine.find((x) => x.activityId === "ACT-M07")!;
    const orientation = mine.find((x) => x.activityId === "ACT-M09")!;
    const waiting = mine.find((x) => x.activityId === "ACT-M08")!;

    const cancelled = await call(`/registrations/${club.id}/cancel`, { method: "POST" });
    expect([cancelled.status, (cancelled.data as { status: string }).status]).toEqual([200, "cancelled"]);
    expect((await call(`/registrations/${club.id}/cancel`, { method: "POST" })).codes).toEqual(["INVALID_STATE"]);
    expect((await call(`/registrations/${orientation.id}/cancel`, { method: "POST" })).codes).toEqual(["CANCELLATION_CLOSED"]);

    expect((await call(`/registrations/${waiting.id}`, { method: "DELETE" })).status).toBe(204);
    expect(readRegistrationDb().registrations.some((x) => x.id === waiting.id)).toBe(false);
  });
});

describe("registration handlers: UC-14", () => {
  it("lists assigned activities, filters registrations and refuses unassigned activities", async () => {
    const activities = (await call("/manager/registrations/activities", { as: MANAGER })).data as { id: string }[];
    expect(activities.map((a) => a.id)).not.toContain("ACT-M04");
    expect((await call("/manager/activities/ACT-M04/registrations", { as: MANAGER })).status).toBe(403);

    const list = await call("/manager/activities/ACT-M03/registrations", { as: MANAGER });
    const items = (list.data as { items: { status: string; queuePosition: number | null }[] }).items;
    expect(items.map((i) => i.status)).toEqual(["confirmed", "confirmed", "confirmed", "waitlisted"]);
    const waiting = await call("/manager/activities/ACT-M03/registrations?status=waitlisted", { as: MANAGER });
    expect((waiting.data as { items: unknown[] }).items).toHaveLength(1);
    expect((await call("/manager/activities/ACT-M03/registrations?status=bad", { as: MANAGER })).codes).toEqual(["INVALID_TYPE"]);
  });

  it("cancels with a reason, audits it and promotes the first waiting student", async () => {
    const confirmed = readRegistrationDb().registrations.find((x) => x.activityId === "ACT-M03" && x.status === "confirmed")!;
    expect((await call(`/manager/registrations/${confirmed.id}/cancel`, { method: "POST", body: {}, as: MANAGER })).codes).toEqual(["REQUIRED"]);
    const ok = await call(`/manager/registrations/${confirmed.id}/cancel`, { method: "POST", body: { reason: "Duplicate" }, as: MANAGER });
    expect(ok.data).toEqual({ registrationId: confirmed.id, outcome: "cancelled", promotedCount: 1 });
    const db = readRegistrationDb();
    expect(db.audit).toHaveLength(1);
    expect(db.registrations.find((x) => x.userId === "stu-105" && x.activityId === "ACT-M03")!.status).toBe("confirmed");
  });
});
