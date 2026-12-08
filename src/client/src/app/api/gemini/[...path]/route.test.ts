// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });

function request(path: string, headers: Record<string, string>, body = '{"contents":[]}') {
  return new NextRequest(`http://localhost:3000/api/gemini/${path}`, { method: "POST", headers: new Headers(headers), body });
}

const good = { "x-relay-secret": "relay-secret", "x-goog-api-key": "user-key", "Content-Type": "application/json" };

describe("/api/gemini relay (issue #151)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv("GEMINI_RELAY_SECRET", "relay-secret");
    fetchMock = vi.fn().mockImplementation(async () => Response.json({ candidates: [] }, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("forwards a generateContent call to Google with the key, body and status unchanged", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: { status: "FAILED_PRECONDITION" } }, { status: 400 }));
    const res = await POST(request("models/gemini-x:generateContent", good), ctx("models", "gemini-x:generateContent"));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent");
    expect(init.headers["x-goog-api-key"]).toBe("user-key");
    expect(init.headers["x-relay-secret"]).toBeUndefined();
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe('{"contents":[]}');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { status: "FAILED_PRECONDITION" } });
  });

  it("forwards the decisions call", async () => {
    await POST(request("decisions", good), ctx("decisions"));
    expect(fetchMock.mock.calls[0]![0]).toBe("https://generativelanguage.googleapis.com/v1beta/decisions");
  });

  it.each([
    ["a wrong secret", { ...good, "x-relay-secret": "nope" }],
    ["no secret", { "x-goog-api-key": "user-key" }],
  ])("answers 404 without calling Google for %s", async (_label, headers) => {
    const res = await POST(request("decisions", headers), ctx("decisions"));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is off (404) when GEMINI_RELAY_SECRET is not set", async () => {
    vi.stubEnv("GEMINI_RELAY_SECRET", "");
    expect((await POST(request("decisions", good), ctx("decisions"))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [["models", "gemini-x:streamGenerateContent"]],
    [["models"]],
    [["files"]],
    [["models", "..", "decisions"]],
  ])("refuses other paths: %j", async (segments) => {
    expect((await POST(request(segments.join("/"), good), ctx(...segments))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 401 without an API key and 413 for a body over 1 MiB", async () => {
    expect((await POST(request("decisions", { "x-relay-secret": "relay-secret" }), ctx("decisions"))).status).toBe(401);
    const big = "x".repeat(1024 * 1024 + 1);
    expect((await POST(request("decisions", good, big), ctx("decisions"))).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 502 when Google cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await POST(request("decisions", good), ctx("decisions"))).status).toBe(502);
  });
});
