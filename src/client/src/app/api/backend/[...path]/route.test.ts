// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { MAX_FORWARDED_BODY_BYTES } from "@/libs/backend-path";
import { DELETE, GET, PATCH, POST, PUT } from "./route";

const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });

function request(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new NextRequest(`http://localhost:3000/api/backend/${url}`, {
    method: init.method ?? "GET",
    headers: new Headers(init.headers),
    body: init.body,
  });
}

const sentAuthorization = (fetchMock: ReturnType<typeof vi.fn>) =>
  (fetchMock.mock.calls[0]![1].headers as Headers).get("authorization");

describe("/api/backend forwarder (plan 005 step 7, approved Q1)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv("BACKEND_API_URL", "http://backend:8080/api/v1/");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "");
    vi.stubEnv("DEV_BACKEND_TOKEN", "dev-token");
    fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json", ETag: '"2"', "X-Secret": "no" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    warn.mockRestore();
  });

  it("forwards revised attendance preconditions and draft references", async () => {
    const id = "4f1c2a3b-0000-4000-8000-123456789abc";
    const session = ["manager", "attendance-result", "activities", "F7-ACT", "sessions", "1", "previews"];
    const draft = ["manager", "attendance-result", "previews", id, "confirm"];
    const location = "/api/v1/manager/attendance-result/previews/" + id;
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 201, headers: { ETag: '"draft-1"', Location: location } }));
    const create = await POST(request(session.join("/"), { method: "POST", headers: { Authorization: "Bearer manager" }, body: "{}" }), ctx(...session));
    expect(create.status).toBe(201);
    expect(create.headers.get("etag")).toBe('"draft-1"');
    expect(create.headers.get("location")).toBe(location);
    expect(sentAuthorization(fetchMock)).toBe("Bearer manager");
    for (const status of [428, 412, 409]) {
      fetchMock.mockResolvedValueOnce(new Response("{}", { status, headers: { ETag: '"draft-2"' } }));
      const result = await POST(request(draft.join("/"), { method: "POST", headers: { "If-Match": '"draft-1"' }, body: "{}" }), ctx(...draft));
      expect(result.status).toBe(status);
      expect(result.headers.get("etag")).toBe('"draft-2"');
      expect((fetchMock.mock.lastCall![1].headers as Headers).get("If-Match")).toBe('"draft-1"');
    }
  });

  it("forwards UC-22 confirmation preconditions and the original report key", async () => {
    const draft = ["manager","training-score-evidence","previews","4f1c2a3b-0000-4000-8000-123456789abc","confirm"];
    const result = await POST(request(draft.join("/"), {
      method:"POST", body:"{}", headers:{ "If-Match":'"review:2"',"Idempotency-Key":"same-confirmation" },
    }), ctx(...draft));
    expect(result.status).toBe(200);
    const forwarded = fetchMock.mock.lastCall![1].headers as Headers;
    expect(forwarded.get("If-Match")).toBe('"review:2"');
    expect(forwarded.get("Idempotency-Key")).toBe("same-confirmation");
  });

  it("passes the browser's address on for the assistant's per-IP limit (specs/003 T039)", async () => {
    await POST(request("ai/chat", { method: "POST", body: "{}", headers: { Authorization: "Bearer u", "X-Forwarded-For": "203.0.113.7" } }), ctx("ai", "chat"));
    expect((fetchMock.mock.lastCall![1].headers as Headers).get("X-Forwarded-For")).toBe("203.0.113.7");
    await GET(request("hub/services", { headers: { Authorization: "Bearer u" } }), ctx("hub", "services"));
    expect((fetchMock.mock.lastCall![1].headers as Headers).get("X-Forwarded-For")).toBeNull();
  });

  it("passes the user's bearer on unchanged and never swaps in the dev token", async () => {
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "true");
    await GET(request("hub/services", { headers: { Authorization: "Bearer user-token" } }), ctx("hub", "services"));
    expect(sentAuthorization(fetchMock)).toBe("Bearer user-token");
    expect(warn).not.toHaveBeenCalled();
  });

  it("forwards only the mounted Requests slice, without falling back to a development bearer", async () => {
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "true");
    await GET(request("requests/filing-options?type=external_recognition"), ctx("requests", "filing-options"));
    expect(sentAuthorization(fetchMock)).toBeNull();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://backend:8080/api/v1/requests/filing-options?type=external_recognition");
    expect((await POST(request("requests/m-1", { method: "POST" }), ctx("requests", "m-1"))).status).toBe(405);
    expect((await GET(request("requests/m-1/revisions"), ctx("requests", "m-1", "revisions"))).status).toBe(405);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves Requests multipart, bearer, retry key and binary wire headers", async () => {
    const multipart = "--req-test\r\nContent-Disposition: form-data; name=\"operation\"\r\n\r\ncreate\r\n--req-test--\r\n";
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 201, headers: { ETag: '"1"', Location: "/api/v1/requests/m-1" } }));
    const staged = await POST(request("requests/evidence-uploads", { method: "POST", body: multipart, headers: {
      "Content-Type": "multipart/form-data; boundary=req-test", "Idempotency-Key": "stage-retry",
      "If-Match": '"1"', Authorization: "Bearer student", Cookie: "unrelated=private",
    } }), ctx("requests", "evidence-uploads"));
    const wire = fetchMock.mock.lastCall![1];
    expect(new TextDecoder().decode(wire.body)).toBe(multipart);
    expect(wire.headers.get("Content-Type")).toBe("multipart/form-data; boundary=req-test");
    expect(wire.headers.get("Idempotency-Key")).toBe("stage-retry");
    expect(wire.headers.get("If-Match")).toBe('"1"');
    expect(wire.headers.get("Authorization")).toBe("Bearer student");
    expect(wire.headers.has("Cookie")).toBe(false);
    expect(staged.headers.get("Location")).toBe("/api/v1/requests/m-1");
    expect(staged.headers.get("ETag")).toBe('"1"');
    const bytes = new Uint8Array([37, 80, 68, 70, 45, 255]);
    fetchMock.mockResolvedValueOnce(new Response(bytes, { headers: { "Content-Type": "application/pdf",
      "Content-Disposition": "inline", "Content-Length": "6", "X-Content-Type-Options": "nosniff" } }));
    const file = await GET(request("requests/m-1/evidence/1?disposition=inline"), ctx("requests", "m-1", "evidence", "1"));
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    expect(file.headers.get("Content-Disposition")).toBe("inline");
    expect(file.headers.get("Cache-Control")).toBe("private, no-store");
    expect(file.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("forwards lifecycle, Manager and Administrator mutations with their original preconditions", async () => {
    for (const [method,path,forward] of [
      ["POST","requests/m-1/replies",POST],
      ["POST","manager/appeals/m-1/actions",POST],
      ["PUT","manager/appeal-windows/F7/1",PUT],
    ] as const) {
      const headers = { "If-Match":'"1"', "Idempotency-Key":"exact-command", Authorization:"Bearer active-user" };
      const response = await forward(request(path,{method,headers,body:"{}"}),ctx(...path.split("/")));
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      const [url,wire] = fetchMock.mock.lastCall!;
      expect(url).toBe(`http://backend:8080/api/v1/${path}`);
      expect(wire.headers.get("If-Match")).toBe('"1"');
      expect(wire.headers.get("Idempotency-Key")).toBe("exact-command");
      expect(wire.headers.get("Authorization")).toBe("Bearer active-user");
    }
  });

  it("returns the canonical Requests error for a locally rejected upload", async () => {
    const res = await POST(request("requests/evidence-uploads", { method: "POST",
      headers: { "Content-Length": String(MAX_FORWARDED_BODY_BYTES + 1) }, body: "test",
    }), ctx("requests", "evidence-uploads"));
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ success: false, code: "FILE_TOO_LARGE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards without a token by default and lets the backend answer 401", async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"success":false}', { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="api"' } }));
    const res = await GET(request("hub/services"), ctx("hub", "services"));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(sentAuthorization(fetchMock)).toBeNull();
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe('Bearer realm="api"');
    expect(warn).not.toHaveBeenCalled();
  });

  it("uses DEV_BACKEND_TOKEN only with the opt-in, outside production, without Authorization, and warns each time", async () => {
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "true");
    await GET(request("hub/services"), ctx("hub", "services"));
    await GET(request("admin/services"), ctx("admin", "services"));
    expect(fetchMock.mock.calls.map(([, init]) => (init.headers as Headers).get("authorization"))).toEqual([
      "Bearer dev-token",
      "Bearer dev-token",
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]![0])).toContain("DEV_BACKEND_TOKEN used for GET /hub/services");
  });

  it.each([
    ["the opt-in is not exactly true", { ALLOW_DEV_BACKEND_TOKEN: "1" }],
    ["NODE_ENV is production", { ALLOW_DEV_BACKEND_TOKEN: "true", NODE_ENV: "production" }],
    ["no dev token is set", { ALLOW_DEV_BACKEND_TOKEN: "true", DEV_BACKEND_TOKEN: " " }],
  ])("does not use the dev token when %s", async (_label, env) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    await GET(request("hub/services"), ctx("hub", "services"));
    expect(sentAuthorization(fetchMock)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("never attaches the dev token to sign-in and session calls", async () => {
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "true");
    await POST(
      request("auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"email":"a"}' }),
      ctx("auth", "login"),
    );
    expect(sentAuthorization(fetchMock)).toBeNull();
    expect(fetchMock.mock.calls[0]![0]).toBe("http://backend:8080/api/v1/auth/login");
  });

  it("forwards the query, and passes back status and ETag only", async () => {
    const res = await GET(
      request("admin/services?includeInactive=true", { headers: { Authorization: "Bearer u" } }),
      ctx("admin", "services"),
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://backend:8080/api/v1/admin/services?includeInactive=true");
    expect(init.body).toBeUndefined();
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe('"2"');
    expect(res.headers.get("x-secret")).toBeNull();
  });

  it.each([409, 412, 428])("preserves Function 7 precondition status %s", async status => {
    const id = "4f1c2a3b-0000-4000-8000-123456789abc";
    const path = `manager/attendance-previews/${id}/confirm`;
    fetchMock.mockResolvedValueOnce(Response.json({ success: false, code: "PRECONDITION" }, { status }));
    const response = await POST(request(path, { method: "POST", headers: {
      "Content-Type": "application/json", "If-Match": '"revision"',
    }, body: '{"rowIds":["1"]}' }), ctx(...path.split("/")));
    expect(response.status).toBe(status);
    expect((fetchMock.mock.calls[0]![1].headers as Headers).get("If-Match")).toBe('"revision"');
  });

  it("preserves an attendance multipart boundary, bytes, preview Location and revision", async () => {
    const path = "manager/activities/F7-ACT/sessions/1/attendance/previews";
    const location = "/api/v1/manager/attendance-previews/4f1c2a3b-0000-4000-8000-123456789abc";
    const contentType = "multipart/form-data; boundary=f7-test";
    const body = '--f7-test\r\nContent-Disposition: form-data; name="intent"\r\n\r\nrecord\r\n--f7-test--\r\n';
    fetchMock.mockResolvedValueOnce(Response.json({ success: true }, { status: 201, headers: { ETag: '"revision"', Location: location } }));
    const response = await POST(request(path, { method: "POST", headers: { "Content-Type": contentType }, body }), ctx(...path.split("/")));
    expect(response.status).toBe(201);
    expect(response.headers.get("Location")).toBe(location);
    expect(response.headers.get("ETag")).toBe('"revision"');
    const [, forwarded] = fetchMock.mock.calls[0]!;
    expect((forwarded.headers as Headers).get("Content-Type")).toBe(contentType);
    expect(new TextDecoder().decode(forwarded.body)).toBe(body);
  });

  it("forwards the body, content type and If-Match on mutations", async () => {
    await PATCH(
      request("admin/services/3", {
        method: "PATCH",
        headers: { Authorization: "Bearer u", "Content-Type": "application/json; charset=utf-8", "If-Match": '"1"' },
        body: '{"name":"x"}',
      }),
      ctx("admin", "services", "3"),
    );
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.method).toBe("PATCH");
    // Bytes, not text, and the whole Content-Type (plan 006 step 7: multipart needs its boundary).
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe('{"name":"x"}');
    expect((init.headers as Headers).get("content-type")).toBe("application/json; charset=utf-8");
    expect((init.headers as Headers).get("if-match")).toBe('"1"');
  });

  it("reaches the paths the client uses and refuses everything else", async () => {
    await DELETE(request("admin/users/1", { method: "DELETE" }), ctx("admin", "users", "1"));
    expect(fetchMock).toHaveBeenCalledOnce();

    await POST(
      request("ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"message":"hi"}' }),
      ctx("ai", "chat"),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![0])).toBe("http://backend:8080/api/v1/ai/chat");

    const refused = await GET(request("ai/prompt"), ctx("ai", "prompt"));
    expect(refused.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers 502 when the backend cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const res = await GET(request("hub/services"), ctx("hub", "services"));
    expect(res.status).toBe(502);
  });

  it("answers 500 when BACKEND_API_URL is missing", async () => {
    vi.stubEnv("BACKEND_API_URL", "");
    const res = await GET(request("hub/services"), ctx("hub", "services"));
    expect(res.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("/api/backend forwarder: profile, multipart and binary (plan 006 step 7)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv("BACKEND_API_URL", "http://backend:8080/api/v1/");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEV_BACKEND_TOKEN", "");
    fetchMock = vi.fn().mockImplementation(async () => Response.json({ success: true, data: { avatarUrl: "/x" } }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function multipartRequest(bytes: Uint8Array) {
    const form = new FormData();
    form.append("avatar", new File([bytes as BlobPart], "me.png", { type: "image/png" }));
    // Let Request encode the multipart body, as a browser would, then forward it.
    const encoded = new Request("http://localhost:3000/api/backend/profile/avatar", { method: "POST", body: form });
    const contentType = encoded.headers.get("content-type")!;
    const raw = new Uint8Array(await encoded.arrayBuffer());
    return {
      contentType,
      raw,
      request: new NextRequest("http://localhost:3000/api/backend/profile/avatar", {
        method: "POST",
        headers: { Authorization: "Bearer u", "Content-Type": contentType, "Content-Length": String(raw.byteLength) },
        body: raw,
      }),
    };
  }

  it("forwards a multipart upload byte for byte, keeping the boundary", async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 128, 7]); // includes non-UTF-8 bytes
    const { contentType, raw, request: req } = await multipartRequest(png);
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);

    const res = await POST(req, ctx("profile", "avatar"));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://backend:8080/api/v1/profile/avatar");
    expect((init.headers as Headers).get("content-type")).toBe(contentType);
    expect((init.headers as Headers).get("authorization")).toBe("Bearer u");
    expect(new Uint8Array(init.body as Uint8Array)).toEqual(raw);

    // The backend can parse what it receives.
    const parsed = await new Request("http://x", { method: "POST", headers: { "Content-Type": contentType }, body: init.body as BodyInit }).formData();
    const file = parsed.get("avatar") as File;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(png);
  });

  it("rejects an upload body above 10 MiB + 64 KiB with 413 before calling the backend", async () => {
    const declared = new NextRequest("http://localhost:3000/api/backend/profile/avatar", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=x", "Content-Length": String(MAX_FORWARDED_BODY_BYTES + 1) },
      body: new Uint8Array(16),
    });
    const res = await POST(declared, ctx("profile", "avatar"));
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ success: false, statusCode: 413 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops reading a body that is larger than its Content-Length claims", async () => {
    const big = new Uint8Array(MAX_FORWARDED_BODY_BYTES + 1024);
    const lying = new NextRequest("http://localhost:3000/api/backend/profile/avatar", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=x", "Content-Length": "10" },
      body: big,
    });
    const res = await POST(lying, ctx("profile", "avatar"));
    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a body exactly at the limit", async () => {
    const atLimit = new NextRequest("http://localhost:3000/api/backend/profile/avatar", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=x" },
      body: new Uint8Array(MAX_FORWARDED_BODY_BYTES),
    });
    expect((await POST(atLimit, ctx("profile", "avatar"))).status).toBe(200);
    expect((fetchMock.mock.calls[0]![1].body as Uint8Array).byteLength).toBe(MAX_FORWARDED_BODY_BYTES);
  });

  it("passes image bytes and their headers through unchanged", async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 254, 1]);
    fetchMock.mockResolvedValueOnce(
      new Response(png, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(png.byteLength),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Set-Cookie": "leak=1",
        },
      }),
    );
    const res = await GET(
      new NextRequest("http://localhost:3000/api/backend/profile/avatar/files/a.png", { headers: { Authorization: "Bearer u" } }),
      ctx("profile", "avatar", "files", "a.png"),
    );
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses avatar file traversal and odd names", async () => {
    for (const segments of [["profile", "avatar", "files", ".."], ["profile", "avatar", "files", "a", "b.png"], ["profile", "avatar", "files", "../x"]]) {
      const res = await GET(new NextRequest(`http://localhost:3000/api/backend/${segments.join("/")}`), ctx(...segments));
      expect(res.status, segments.join("/")).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards GET /profile and DELETE /profile/avatar without a body", async () => {
    await GET(new NextRequest("http://localhost:3000/api/backend/profile", { headers: { Authorization: "Bearer u" } }), ctx("profile"));
    await DELETE(
      new NextRequest("http://localhost:3000/api/backend/profile/avatar", { method: "DELETE", headers: { Authorization: "Bearer u" } }),
      ctx("profile", "avatar"),
    );
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["http://backend:8080/api/v1/profile", "GET", undefined],
      ["http://backend:8080/api/v1/profile/avatar", "DELETE", undefined],
    ]);
  });
  it("passes a report file through byte for byte with its download headers (spec 007, UC-20 A6)", async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x2c, 0x62, 0x0d, 0x0a, 0xff, 0x00, 0x80]);
    fetchMock.mockResolvedValueOnce(
      new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="activity-report-registrations-department-2026-09-01_2026-12-01.csv"',
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Secret": "no",
        },
      }),
    );
    const res = await GET(
      request("manager/reports/registrations/export?scope=department&organizationId=1&from=2026-09-01&to=2026-12-01&format=csv", { headers: { Authorization: "Bearer m" } }),
      ctx("manager", "reports", "registrations", "export"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain('attachment; filename="activity-report-registrations');
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("x-secret")).toBeNull();
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...bytes]);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "http://backend:8080/api/v1/manager/reports/registrations/export?scope=department&organizationId=1&from=2026-09-01&to=2026-12-01&format=csv",
    );
  });

  it("preserves UC-21 PDF bytes, selected language, and private attachment headers", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.4\n");
    const filename = 'attachment; filename="participation-list-F7-ACT-v2.pdf"';
    fetchMock.mockResolvedValueOnce(new Response(bytes, { headers: {
      "Content-Type": "application/pdf", "Content-Language": "vi", "Content-Disposition": filename,
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } }));
    const route = ["manager", "attendance-result", "activities", "F7-ACT", "export"];
    const res = await GET(request(route.join("/") + "?language=vi", { headers: { Authorization: "Bearer m" } }), ctx(...route));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Language")).toBe("vi");
    expect(res.headers.get("Content-Disposition")).toBe(filename);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect(fetchMock.mock.calls[0]![0]).toBe(`http://backend:8080/api/v1/${route.join("/")}?language=vi`);
    expect(new Headers(fetchMock.mock.calls[0]![1].headers).get("Authorization")).toBe("Bearer m");
  });
});

it("rejects both removed manual request assignment methods before forwarding", async () => {
  const target = "admin/request-assignments/m-1";
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  try {
    for (const handler of [GET, PUT]) {
      const req = new NextRequest("http://localhost/api/backend/" + target, { method: handler === GET ? "GET" : "PUT" });
      const res = await handler(req, { params: Promise.resolve({ path: target.split("/") }) });
      expect(res.status).toBe(404);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { fetchSpy.mockRestore(); }
});
