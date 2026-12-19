import { describe, expect, it } from "vitest";
import { readDb, updateDb } from "@/mocks/db/store";
import { issueToken } from "@/mocks/utils/token";
import { assertMatchesContract } from "../../../tests/contract";

const BASE = "http://localhost:8080/api/v1";
const tokenFor = (email: string) => issueToken(readDb().users.find((u) => u.email === email)!).token;

async function finish(method: string, path: string, res: Response) {
  const body = await res.json();
  assertMatchesContract(method, path, res.status, body);
  return { status: res.status, body };
}

async function upload(csv: string, resource = "users", fileName = "import.csv", email = "admin@example.invalid") {
  const form = new FormData();
  form.append("resource", resource);
  form.append("file", new File([csv], fileName, { type: "text/csv" }), fileName);
  const res = await fetch(`${BASE}/admin/imports`, { method: "POST", headers: { Authorization: `Bearer ${tokenFor(email)}` }, body: form });
  return finish("POST", "/admin/imports", res);
}

async function call(method: string, path: string, body?: unknown, email = "admin@example.invalid") {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenFor(email)}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return finish(method, path, res);
}

const MIXED = [
  "email,fullName,role,studentNumber,facultyId,phoneNumber",
  "ok.one@example.invalid,Valid One,student,23127201,120,",
  "ok.two@example.invalid,Valid Two,manager,,,",
  "ok.one@example.invalid,Duplicate Email,student,23127202,120,",
  "bad.faculty@example.invalid,Unknown Faculty,student,23127203,NOPE,",
  "bad.role@example.invalid,Invalid Role,organizer,,,",
  "no.number@example.invalid,No Number,student,,120,",
].join("\n");

describe("import (UC-29)", () => {
  it("validates every row with reasons and writes nothing else", async () => {
    const before = readDb().users.length;
    const res = await upload(MIXED);
    expect(res.status).toBe(201);
    const s = res.body.data;
    expect([s.status, s.totalRows, s.validRows, s.invalidRows]).toEqual(["validated", 6, 2, 4]);
    expect(s.rows[2].errors[0].code).toBe("DUPLICATE_VALUE");
    expect(s.rows[3].errors[0].code).toBe("UNKNOWN_FACULTY");
    expect(s.rows[4].errors[0].code).toBe("INVALID_ROLE");
    expect(s.rows[5].errors[0].code).toBe("REQUIRED");
    expect(readDb().users.length).toBe(before);
  });

  it("rejects unsupported and unreadable files, missing columns, bad forms and other roles", async () => {
    expect((await upload("a,b\n1,2", "users", "book.xlsx")).body.code).toBe("UNSUPPORTED_FILE");
    expect((await upload("a,b\n1,2")).body.code).toBe("UNSUPPORTED_FILE");
    expect((await upload('email,role\n"open,student')).body.code).toBe("UNSUPPORTED_FILE");
    expect((await upload("email,role\n", "activities")).status).toBe(400);
    expect((await upload("email,fullName,role\n", "users", "x.csv", "manager1@example.invalid")).status).toBe(403);
  });

  it("confirm applies the valid rows once, shows the passwords once, and cancel after confirm is refused", async () => {
    const id = (await upload(MIXED)).body.data.id;
    const done = await call("POST", `/admin/imports/${id}/confirm`);
    expect(done.status).toBe(200);
    expect([done.body.data.result.created, done.body.data.result.skipped]).toEqual([2, 4]);
    const credentials = done.body.data.result.credentials as { email: string; temporaryPassword: string }[];
    expect(credentials).toHaveLength(2);
    const created = readDb().users.find((u) => u.email === "ok.one@example.invalid")!;
    expect(created.mustChangePassword).toBe(true);
    expect(created.passwordPlain).toBe(credentials.find((c) => c.email === "ok.one@example.invalid")!.temporaryPassword);

    const repeat = await call("POST", `/admin/imports/${id}/confirm`);
    expect(repeat.body.data.result.credentials).toBeUndefined();
    expect(readDb().users.filter((u) => u.email.startsWith("ok.")).length).toBe(2);
    expect((await call("DELETE", `/admin/imports/${id}`)).body.code).toBe("INVALID_STATE");
  });

  it("cancel keeps everything as it was, and a cancelled import cannot be confirmed", async () => {
    const before = readDb().users.length;
    const id = (await upload(MIXED)).body.data.id;
    expect((await call("DELETE", `/admin/imports/${id}`)).status).toBe(200);
    expect(readDb().users.length).toBe(before);
    const confirm = await call("POST", `/admin/imports/${id}/confirm`);
    expect(confirm.status).toBe(409);
    expect(confirm.body.code).toBe("IMPORT_EXPIRED");
    expect((await call("GET", "/admin/imports/import-999")).status).toBe(404);
  });

  it("an expired session and data changed after validation are refused", async () => {
    const id = (await upload(MIXED)).body.data.id;
    updateDb((db) => {
      db.users.push({ ...db.users[0], id: "taken", email: "ok.two@example.invalid", studentNumber: null });
    });
    const changed = await call("POST", `/admin/imports/${id}/confirm`);
    expect(changed.status).toBe(409);
    expect(readDb().users.some((u) => u.email === "ok.one@example.invalid")).toBe(false);

    const second = (await upload("email,fullName,role\nlate@example.invalid,Late Person,manager")).body.data.id;
    updateDb((db) => {
      db.imports!.find((s) => s.id === second)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    });
    expect((await call("GET", `/admin/imports/${second}`)).body.data.status).toBe("expired");
    expect((await call("POST", `/admin/imports/${second}/confirm`)).status).toBe(409);
  });

  it("user-role: updates the single role of each listed account and flags unknown users and invalid roles", async () => {
    const id = (await upload("email,role\nstudent1@example.invalid,manager\nnobody@example.invalid,student\nmanager1@example.invalid,organizer", "user-role")).body.data.id;
    const s = (await call("GET", `/admin/imports/${id}`)).body.data;
    expect(s.rows.map((r: { status: string }) => r.status)).toEqual(["valid", "invalid", "invalid"]);
    const done = await call("POST", `/admin/imports/${id}/confirm`);
    expect([done.body.data.result.updated, done.body.data.result.skipped]).toEqual([1, 2]);
    expect(readDb().users.find((u) => u.email === "student1@example.invalid")?.role).toBe("manager");
  });
});

describe("POST /admin/users/{userId}/temporary-password", () => {
  const id = () => readDb().users.find((u) => u.email === "student1@example.invalid")!.id;

  it("issues a new temporary password once and marks the account for a password change", async () => {
    updateDb((db) => {
      db.users.find((u) => u.id === id())!.mustChangePassword = false;
    });
    expect((await call("POST", `/admin/users/${id()}/temporary-password`, {})).status).toBe(400);
    const res = await call("POST", `/admin/users/${id()}/temporary-password`, { reason: "Response was lost" });
    expect(res.status).toBe(200);
    expect(res.body.data.temporaryPassword).toMatch(/^KHTN@[A-Z]+\d{4}$/);
    const user = readDb().users.find((u) => u.id === id())!;
    expect(user.mustChangePassword).toBe(true);
    expect(user.passwordPlain).toBe(res.body.data.temporaryPassword);
    const entry = readDb().audit!.at(-1)!;
    expect(entry.action).toBe("user.password.reissue");
    expect(JSON.stringify(entry)).not.toContain(res.body.data.temporaryPassword);
  });

  it("refuses an unknown or disabled account and non-administrators", async () => {
    expect((await call("POST", "/admin/users/nobody/temporary-password", { reason: "x" })).status).toBe(404);
    updateDb((db) => {
      db.users.find((u) => u.id === id())!.status = "inactive";
    });
    expect((await call("POST", `/admin/users/${id()}/temporary-password`, { reason: "x" })).status).toBe(409);
    expect((await call("POST", `/admin/users/${id()}/temporary-password`, { reason: "x" }, "manager1@example.invalid")).status).toBe(403);
  });
});
