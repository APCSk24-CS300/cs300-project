// Gemini relay for the backend (issue #151): see src/libs/gemini-relay.ts. Not used by the browser.
import type { NextRequest } from "next/server";
import { GEMINI_UPSTREAM, MAX_RELAY_BODY_BYTES, RELAY_TIMEOUT_MS, isAllowedGeminiPath, relaySecretMatches } from "@/libs/gemini-relay";

export const runtime = "nodejs";
// A US region Google serves Gemini to; the backend's own region is refused.
export const preferredRegion = "iad1";
export const maxDuration = 30;

type Context = { params: Promise<{ path: string[] }> };

const notFound = () => Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });

export async function POST(request: NextRequest, context: Context): Promise<Response> {
  // Unknown callers and paths get the same 404, so the relay does not advertise itself.
  if (!relaySecretMatches(request.headers.get("x-relay-secret"), process.env.GEMINI_RELAY_SECRET)) return notFound();
  const path = ((await context.params).path ?? []).join("/");
  if (!isAllowedGeminiPath(path)) return notFound();
  const key = request.headers.get("x-goog-api-key");
  if (!key) return Response.json({ error: { status: "UNAUTHENTICATED" } }, { status: 401 });

  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_RELAY_BODY_BYTES) {
    return Response.json({ error: { status: "PAYLOAD_TOO_LARGE" } }, { status: 413 });
  }
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_RELAY_BODY_BYTES) {
    return Response.json({ error: { status: "PAYLOAD_TOO_LARGE" } }, { status: 413 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${GEMINI_UPSTREAM}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  } catch {
    return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 502 });
  }
  // Status and JSON body as Google sent them, so the backend's error handling is unchanged.
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
  });
}
