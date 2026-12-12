import { describe, expect, it } from "vitest";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const M1 = "manager1@example.invalid";
const STUDENT = "student1@example.invalid";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

const PDF = () => new Uint8Array([...new TextEncoder().encode("%PDF-1.7\n%%EOF\n")]);
const PNG = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const EXE = () => new Uint8Array([0x4d, 0x5a, 0, 0, 0]);

async function json(method: string, path: string, email: string | null, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(email ? { Authorization: `Bearer ${tokenFor(email)}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return { status: 204, body: null as never };
  const parsed = await res.json();
  assertMatchesContract(method, path, res.status, parsed);
  return { status: res.status, body: parsed };
}
async function upload(activityId: string, bytes: Uint8Array, opts: { name?: string; type?: string; inline?: boolean } = {}, email = M1) {
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart], { type: opts.type ?? "application/pdf" }), opts.name ?? "file.pdf");
  if (opts.inline !== undefined) form.append("inline", String(opts.inline));
  const res = await fetch(`${BASE}/manager/activities/${activityId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${tokenFor(email)}` }, body: form });
  const body = await res.json();
  assertMatchesContract("POST", `/manager/activities/${activityId}/attachments`, res.status, body);
  return { status: res.status, body };
}
const image = (activityId: string) => upload(activityId, PNG(), { name: "p.png", type: "image/png", inline: true });

describe("attachments in the mock (spec 007 D-050 to D-052, D-063, D-077, D-079), like the server", () => {
  it("upload, list apart from inline images, download with the headers, delete", async () => {
    const up = await upload("ACT-1", PDF(), { name: "Guide.pdf" });
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ fileName: "Guide.pdf", mimeType: "application/pdf", isInline: false });
    await image("ACT-1");
    const list = await json("GET", "/manager/activities/ACT-1/attachments", M1);
    expect(list.body.data.files.map((a: { fileName: string }) => a.fileName)).toEqual(["Guide.pdf"]);
    expect(list.body.data.inlineImages.map((a: { fileName: string }) => a.fileName)).toEqual(["p.png"]);
    const read = await json("GET", "/manager/activities/ACT-1", M1);
    expect(read.body.data.files).toHaveLength(1);
    expect(read.body.data.inlineImages).toHaveLength(1);
    const file = await fetch(`${BASE}/manager/activities/ACT-1/attachments/${up.body.data.attachmentId}`, { headers: { Authorization: `Bearer ${tokenFor(M1)}` } });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toContain('filename="Guide.pdf"');
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await json("DELETE", `/manager/activities/ACT-1/attachments/${up.body.data.attachmentId}`, M1)).status).toBe(204);
    expect((await json("GET", `/manager/activities/ACT-1/attachments/${up.body.data.attachmentId}`, M1)).status).toBe(404);
    expect(ensureManager(readDb()).attachments!.find((a) => a.attachmentId === up.body.data.attachmentId)!.deleted).toBe(true);
  });

  it("type and signature: a renamed executable, a mismatched type and an inline PDF are refused", async () => {
    expect((await upload("ACT-1", EXE(), { name: "photo.png", type: "image/png" })).body.code).toBe("UNSUPPORTED_FILE");
    expect((await upload("ACT-1", PNG(), { name: "x.pdf", type: "application/pdf" })).body.errors[0].code).toBe("TYPE_MISMATCH");
    expect((await upload("ACT-1", PDF(), { inline: true })).body.errors[0].field).toBe("inline");
    expect((await upload("ACT-1", new Uint8Array(0))).status).toBe(400);
  });

  it("caps: the 11th file and the 21st inline image are 409 ATTACHMENT_LIMIT, each on its own", async () => {
    for (let i = 0; i < 10; i++) expect((await upload("ACT-1", PDF(), { name: `f${i}.pdf` })).status).toBe(201);
    expect((await upload("ACT-1", PDF())).body.code).toBe("ATTACHMENT_LIMIT");
    for (let i = 0; i < 20; i++) expect((await image("ACT-1")).status).toBe(201);
    expect((await image("ACT-1")).body.code).toBe("ATTACHMENT_LIMIT");
  });

  it("status rule: Draft, Published and Ongoing change; Completed and Cancelled are 409 INVALID_STATE", async () => {
    updateDb((db) => {
      const m = ensureManager(db);
      m.links.push("user-002|ACT-DONE");
    });
    const kept = await upload("ACT-1", PDF());
    expect((await upload("ACT-DRAFT", PDF())).status).toBe(201);
    for (const status of ["completed", "cancelled"] as const) {
      updateDb((db) => {
        ensureManager(db).activities.find((a) => a.activityId === "ACT-1")!.status = status;
      });
      const up = await upload("ACT-1", PDF());
      expect(up.status, status).toBe(409);
      expect(up.body.code).toBe("INVALID_STATE");
      expect((await json("DELETE", `/manager/activities/ACT-1/attachments/${kept.body.data.attachmentId}`, M1)).body.code).toBe("INVALID_STATE");
    }
  });

  it("in use: an inline image shown by a published description or an announcement cannot be deleted; an unused one can", async () => {
    const doc = (id: string) => ({ type: "doc", content: [{ type: "image", attrs: { attachmentId: id } }, { type: "paragraph", content: [{ type: "text", text: "x" }] }] });
    const used = (await image("ACT-1")).body.data.attachmentId;
    expect((await json("PATCH", "/manager/activities/ACT-1", M1, { descriptionDoc: doc(used) }, { "If-Match": '"1"' })).status).toBe(200);
    const blocked = await json("DELETE", `/manager/activities/ACT-1/attachments/${used}`, M1);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("ATTACHMENT_IN_USE");
    const noticed = (await image("ACT-1")).body.data.attachmentId;
    expect((await json("POST", "/manager/activities/ACT-1/announcements", M1, { title: "Poster", bodyDoc: doc(noticed) })).status).toBe(201);
    expect((await json("DELETE", `/manager/activities/ACT-1/attachments/${noticed}`, M1)).body.message).toContain('announcement "Poster"');
    const free = (await image("ACT-1")).body.data.attachmentId;
    expect((await json("DELETE", `/manager/activities/ACT-1/attachments/${free}`, M1)).status).toBe(204);
  });

  it("scope: another organization's activity is 404; a manager who is not linked is 403 on writes only; students and anonymous callers are refused", async () => {
    expect((await json("GET", "/manager/activities/ACT-OTHER/attachments", M1)).status).toBe(404);
    expect((await upload("ACT-OTHER", PDF())).status).toBe(404);
    updateDb((db) => {
      ensureManager(db).links = [];
    });
    expect((await upload("ACT-1", PDF())).status).toBe(403);
    expect((await json("GET", "/manager/activities/ACT-1/attachments", M1)).status).toBe(200);
    expect((await json("GET", "/manager/activities/ACT-1/attachments", STUDENT)).status).toBe(403);
    expect((await json("GET", "/manager/activities/ACT-1/attachments", null)).status).toBe(401);
  });

  it("the student's download follows the visibility rule: files and inline images of a visible activity, never a draft's or a deleted one", async () => {
    const file = (await upload("ACT-1", PDF(), { name: "Open.pdf" })).body.data.attachmentId;
    const img = (await image("ACT-1")).body.data.attachmentId;
    const draftFile = (await upload("ACT-DRAFT", PDF())).body.data.attachmentId;
    const get = (activityId: string, id: string, email: string | null) => fetch(`${BASE}/activities/${activityId}/attachments/${id}`, { headers: email ? { Authorization: `Bearer ${tokenFor(email)}` } : {} });
    expect((await get("ACT-1", file, STUDENT)).status).toBe(200);
    expect((await get("ACT-1", img, STUDENT)).status).toBe(200);
    expect((await get("ACT-DRAFT", draftFile, STUDENT)).status).toBe(404);
    expect((await get("ACT-1", file, null)).status).toBe(401);
    const detail = await json("GET", "/activities/ACT-1", STUDENT);
    expect(detail.body.data.files.map((f: { fileName: string }) => f.fileName)).toEqual(["Open.pdf"]);
    await json("DELETE", `/manager/activities/ACT-1/attachments/${file}`, M1);
    expect((await get("ACT-1", file, STUDENT)).status).toBe(404);
  });
});
