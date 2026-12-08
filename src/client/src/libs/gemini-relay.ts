import { timingSafeEqual } from "node:crypto";

/**
 * Gemini relay (issue #151). Google refuses Gemini calls from the backend's host region (HTTP 400
 * FAILED_PRECONDITION), so the backend can send them through this web app instead, whose functions run in
 * a region Google serves. Only the two operations the backend uses pass, and only with the shared secret.
 */
export const GEMINI_UPSTREAM = "https://generativelanguage.googleapis.com/v1beta";

/** Largest request body passed on: a chat turn with history and tool results is well under this. */
export const MAX_RELAY_BODY_BYTES = 1024 * 1024;

/** The backend allows a Gemini call 20 s; a little more here so its own timeout fires first. */
export const RELAY_TIMEOUT_MS = 25_000;

const MODEL_CALL = /^models\/[A-Za-z0-9._-]{1,80}:generateContent$/;

/** `path` relative to v1beta, decoded: `models/<model>:generateContent` or `decisions`. */
export function isAllowedGeminiPath(path: string): boolean {
  return path === "decisions" || MODEL_CALL.test(path);
}

/** True only when the relay is configured and `given` equals the secret (constant-time compare). */
export function relaySecretMatches(given: string | null, expected: string | undefined): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
