import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const M1 = "manager1@example.invalid";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function call(method: string, path: string, email: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenFor(email)}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  assertMatchesContract(method, path, res.status, json);
  return { status: res.status, body: json };
}
const doc = (text: string, ...marks: object[]) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text, ...(marks.length ? { marks } : {}) }] }] });

describe("rich content in the mock (D-046 to D-048), like the server", () => {
  it("create with a document returns both forms; a plain description becomes paragraphs; both at once is 400", async () => {
    const rich = await call("POST", "/manager/activities", M1, { title: "Rich", organizationId: "1", descriptionDoc: doc("Agenda", { type: "bold" }) });
    expect(rich.status).toBe(201);
    expect(rich.body.data.descriptionDoc.content[0].content[0].marks).toEqual([{ type: "bold" }]);
    expect(rich.body.data.description).toBe("Agenda");
    const plain = await call("POST", "/manager/activities", M1, { title: "Plain", organizationId: "1", description: "One\nTwo" });
    expect(plain.body.data.descriptionDoc.content).toHaveLength(2);
    const both = await call("POST", "/manager/activities", M1, { title: "x", organizationId: "1", description: "a", descriptionDoc: doc("a") });
    expect(both.status).toBe(400);
    expect(both.body.errors[0].field).toBe("descriptionDoc");
    const seeded = await call("GET", "/manager/activities/ACT-1", M1);
    expect(seeded.body.data.descriptionDoc.content[0].content[0].text).toBe("Open to every student");
  });

  it("a refused document is 400 with the path and nothing is stored", async () => {
    const before = ensureManager(readDb()).activities.length;
    for (const [bad, field] of [
      [{ type: "doc", content: [{ type: "codeBlock" }] }, "descriptionDoc.content[0].type"],
      [doc("x", { type: "link", attrs: { href: "http://example.com" } }), "descriptionDoc.content[0].content[0].marks[0].attrs.href"],
      [{ type: "doc", content: [{ type: "image", attrs: { attachmentId: "5" } }] }, "descriptionDoc.content[0].attrs.attachmentId"],
    ] as const) {
      const res = await call("POST", "/manager/activities", M1, { title: "x", organizationId: "1", descriptionDoc: bad });
      expect(res.status).toBe(400);
      expect(res.body.errors.some((e: { field: string }) => e.field === field), JSON.stringify(res.body.errors)).toBe(true);
    }
    expect(ensureManager(readDb()).activities.length).toBe(before);
  });

  it("update replaces the document; an image is accepted only when it is an inline image of this activity", async () => {
    const img = { type: "doc", content: [{ type: "image", attrs: { attachmentId: "42" } }, { type: "paragraph", content: [{ type: "text", text: "x" }] }] };
    expect((await call("PATCH", "/manager/activities/ACT-1", M1, { descriptionDoc: img }, { "If-Match": '"1"' })).status).toBe(400);
    updateDb((db) => {
      ensureManager(db).inlineImages = { "ACT-1": ["42"] };
    });
    const ok = await call("PATCH", "/manager/activities/ACT-1", M1, { descriptionDoc: img }, { "If-Match": '"1"' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.description).toBe("x");
  });

  it("announcements take a document; the student read returns both documents", async () => {
    const res = await call("POST", "/manager/activities/ACT-1/announcements", M1, { title: "Hi", bodyDoc: doc("Bring ID", { type: "italic" }) });
    expect(res.status).toBe(201);
    expect(res.body.data.announcement.message).toBe("Bring ID");
    expect((await call("POST", "/manager/activities/ACT-1/announcements", M1, { title: "x", message: "a", bodyDoc: doc("a") })).status).toBe(400);
    const bad = await call("POST", "/manager/activities/ACT-1/announcements", M1, { title: "x", bodyDoc: { type: "doc", content: [{ type: "table" }] } });
    expect(bad.body.errors[0].field).toBe("bodyDoc.content[0].type");
    expect((await call("POST", "/manager/activities/ACT-1/announcements", M1, { title: "x", bodyDoc: { type: "doc", content: [{ type: "paragraph" }] } })).body.errors[0].field).toBe("bodyDoc");
    const student = await call("GET", "/activities/ACT-1", "student1@example.invalid");
    expect(student.body.data.descriptionDoc.type).toBe("doc");
    expect(student.body.data.announcements[0].bodyDoc.content[0].content[0].text).toBe("Bring ID");
  });
});
