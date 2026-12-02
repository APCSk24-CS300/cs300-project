/**
 * Backend paths the /api/backend forwarder may reach: exactly the operations this client calls
 * (no open proxy). `path` is relative to the backend's /api/v1 base, already URL-encoded per segment.
 *
 * - hub/services[/{id}]                               University Services Hub (UC-07)
 * - admin/services[/{id}]                             service-link administration (BR-ADM-01)
 * - auth/login | auth/logout | auth/me                UC-01 / UC-02 (003)
 * - profile/password                                  first-sign-in password change (003)
 * - admin/users[...] | admin/faculties | admin/roles[...]   account administration (UC-29, 003)
 * - activities/landing                                landing activities
 * - activities/* | registrations/* | manager/*         Activity Registration, UC-10..UC-14 (spec 006, shapes below)
 * - profile | profile/avatar | profile/avatar/files/{name}   UC-03 (plan 006); `profile/password` above
 * - ai/chat                                           UC-06 AI Student Assistant (BE mounts it at /api/v1/ai too)
 */
const EXACT = new Set([
  "auth/login",
  "auth/logout",
  "auth/me",
  "profile",
  "profile/password",
  "profile/avatar",
  "admin/faculties",
  "activities/landing",
  "activities",
  "activities/me/followed",
  "ai/chat",
]);
/** One avatar file name, as the BE makes them (`{uuid}.png|jpg`): no dots-only, no separators. */
const AVATAR_FILE = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?$/;
const PREFIXES = [["hub", "services"], ["admin", "services"], ["admin", "users"], ["admin", "roles"]];
/**
 * Activity Registration, UC-10..UC-14 (src/specs/006-activity-registration): exact shapes, `*` = one id segment.
 * activities/open | activities/{id}[/registrations] | registrations/me | registrations/{id}[/cancel]
 * manager/activities | manager/activities/{id}/registrations | manager/registrations/{id}/cancel
 */
const REGISTRATION_SHAPES = [
  ["activities", "*"], ["activities", "*", "registrations"], ["activities", "*", "follow"],
  ["registrations", "*"], ["registrations", "*", "cancel"],
  ["manager", "activities"], ["manager", "activities", "*", "registrations"], ["manager", "registrations", "*", "cancel"],
];
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

function matchesShape(segments: string[], shape: string[]): boolean {
  return segments.length === shape.length && shape.every((part, i) => (part === "*" ? ID_SEGMENT.test(segments[i]!) : segments[i] === part));
}

export function isAllowedBackendPath(path: string): boolean {
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === ".." || s.toLowerCase().includes("%2e%2e"))) {
    return false;
  }
  if (EXACT.has(path)) return true;
  if (segments.length === 4 && segments[0] === "profile" && segments[1] === "avatar" && segments[2] === "files") {
    return AVATAR_FILE.test(segments[3]!);
  }
  if (REGISTRATION_SHAPES.some((shape) => matchesShape(segments, shape))) return true;
  return PREFIXES.some((prefix) => prefix.every((part, i) => segments[i] === part));
}

/**
 * Largest request body the /api/backend forwarder passes on: the 10 MiB avatar (UC-03 A3, BR-ACC-10) plus
 * 64 KiB for the multipart framing, as the BE AvatarRoute allows. Larger bodies get 413 without calling
 * the backend; the BE still decides on the file itself (400 UNSUPPORTED_FILE). Bodies are buffered up to
 * this size (plan 006 R4; a production deployment would stream). Lives here because a Next route file
 * may only export its handlers.
 */
export const MAX_FORWARDED_BODY_BYTES = 10 * 1024 * 1024 + 64 * 1024;

/**
 * How long the forwarder waits for the backend. The AI assistant gets longer: the BE allows its Gemini
 * call 20 s (ai-chatbot-design §7.5 layer A), so a 10 s cut would turn slow answers into 502s.
 */
export function forwardTimeoutMs(path: string): number {
  return path === "ai/chat" ? 25_000 : 10_000;
}

/** Sign-in and session paths: the dev fallback token is never attached to them. */
export function isAuthPath(path: string): boolean {
  return path.split("/")[0] === "auth";
}
