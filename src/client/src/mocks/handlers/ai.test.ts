import { describe, expect, it } from "vitest";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { AI_REFUSAL } from "@/mocks/handlers/ai";
import { issueToken } from "@/mocks/utils/token";

/** The MSW AI handler must answer like src/server AIRoute / AIController (contracts/ai-chat-api.md). */
const URL_CHAT = "http://localhost:8080/api/v1/ai/chat";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;
const STUDENT = "student1@example.invalid";

function ask(body: unknown, { token = tokenFor(STUDENT), contentType = "application/json" } = {}) {
  return fetch(URL_CHAT, {
    method: "POST",
    headers: { "Content-Type": contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function payload(res: Response) {
  return ((await res.json()) as { payload: { message: string; data?: Record<string, unknown> } }).payload;
}

describe("ai handler: POST /ai/chat", () => {
  it("answers students and managers in the ServiceResponse envelope", async () => {
    for (const email of [STUDENT, "manager1@example.invalid"]) {
      const res = await ask({ message: "How do I earn training points?" }, { token: tokenFor(email) });
      expect(res.status).toBe(200);
      const data = (await payload(res)).data!;
      expect(data.blocked).toBe(false);
      expect(data.reply).toMatch(/training points/);
      expect(typeof data.request_id).toBe("string");
    }
  });

  it("refuses off-topic questions with the fixed text", async () => {
    const data = (await payload(await ask({ message: "Write me a Python script" }))).data!;
    expect(data).toMatchObject({ blocked: true, reply: AI_REFUSAL });
  });

  it("checks token, permission and content type before the body", async () => {
    expect((await ask({ message: "hi" }, { token: "" })).status).toBe(401);
    expect((await ask({ message: "hi" }, { token: tokenFor("admin@example.invalid") })).status).toBe(403);
    updateDb((db) => {
      db.rolePermissions["role-student"] = db.rolePermissions["role-student"].filter((c) => c !== "ai.chat");
    });
    expect((await ask({ message: "hi" })).status).toBe(403);
    updateDb((db) => {
      db.rolePermissions["role-student"].push("ai.chat");
    });
    expect((await ask({ message: "hi" }, { contentType: "text/plain" })).status).toBe(415);
  });

  it("lists every body problem like validatePromptRequest", async () => {
    const res = await ask({ message: "  ", history: [{ role: "bot", text: "hi" }] });
    expect(res.status).toBe(400);
    expect((await payload(res)).data!.details).toEqual(["message must not be empty", 'history[0].role must be "user" or "assistant"']);
    expect((await ask({ message: "a".repeat(2001) })).status).toBe(400);
  });

  it("refuses an assistant turn sent back without the activity ids it was signed with, with a reason for the message", async () => {
    const first = (await payload(await ask({ message: "Register me for something this week" }))).data!;
    const ids = first.activity_ids as string[];
    expect(ids.length).toBeGreaterThan(0);
    const turn = { role: "assistant", text: first.reply, signature: first.signature };
    const ok = await ask({ message: "thanks", history: [{ role: "user", text: "Register me" }, { ...turn, activity_ids: ids }] });
    expect(ok.status).toBe(200);
    const stale = await ask({ message: "thanks", history: [{ role: "user", text: "Register me" }, turn] });
    expect(stale.status).toBe(400);
    expect((await payload(stale)).data).toEqual({ details: ["history[1].signature is invalid"], reason: "stale_history" });
    expect((await payload(await ask({ message: "a".repeat(2001) }))).data!.reason).toBe("too_long");
  });

  it("simulates the rate limit (429 + Retry-After) and an AI outage (503)", async () => {
    setMockFailures(["aiChat:rate-limited"]);
    const limited = await ask({ message: "hi" });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("42");
    setMockFailures(["aiChat:unavailable"]);
    expect((await ask({ message: "hi" })).status).toBe(503);
  });
});
