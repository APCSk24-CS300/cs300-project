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
 * - activities/* | registrations/* | manager/*         Activity Registration, UC-10..UC-14 (spec 009, shapes below)
 * - profile | profile/avatar | profile/avatar/files/{name}   UC-03 (plan 006); `profile/password` above
 * - admin/permissions | admin/audit-logs | admin/imports[...]          UC-29 (specs/010-system-admin)
 * - admin/activity-categories[...] | admin/score-criteria[...]         UC-30 (specs/010-system-admin)
 * - admin/reports/{overview,activities,registrations,training-scores}  UC-31 (specs/010-system-admin)
 * - admin/semesters | admin/organizations (read-only)                  select lookups (D-021)
 * - admin/organizations/{id}/members[/{membershipId}]                 UC-29 membership assignment (007 D-054)
 * - admin/organizations/{id}                                         organization update and removal (specs/020)
 * - admin/{programs,academic-years,campuses,buildings,rooms,term-calendars,terms,program-calendars}[/{id}], admin/term-calendars/{id}/next-year-draft   admin reference data (specs/020)
 * - lookups/{programs,locations,organizations,my-terms}               reference data for any signed-in account (specs/020)
 * - manager/activities[...] | manager/imports[...]                      UC-18 (specs/011-activity-management)
 * - manager/organizations | manager/faculties                          UC-18, UC-20 lookups (007)
 * - manager/reports/{activities,registrations,training-scores}[/export]  UC-20 (007)
 * - calendar | calendar/export                           UC-15 / UC-16 (008)
 * - activities/{id}                                                    student read of one activity (007, D-007, D-025)
 * - activities/{id}/attachments/{attachmentId}                         student download of a file or inline image (007, D-052)
 * - ai/chat | ai/me/quota                             UC-06 AI Student Assistant and its usage bars (BE mounts it at /api/v1/ai too)
 * - admin/ai/flags[/{flagId}]                         AI flag review (FR-033)
 * - admin/ai/{usage/summary,usage/series,usage/top-users,requests[/{uuid}],settings,users/{userId}/quota}  AI monitoring (FR-025 to FR-027)
 * - admin/ai/knowledge[/{sourceType}/{sourceId}]      AI knowledge documents (FR-037, T076)
 * - manager/training-sections[/suggestions]           training policy sections and their AI suggestions (spec 019)
 * - notifications[/unread-count|/preferences] | notifications/{id}/{read,target,delivery/retry}  UC-17
 */
const EXACT = new Set([
  "auth/login",
  "auth/logout",
  "auth/me",
  "profile",
  "profile/password",
  "profile/avatar",
  "admin/faculties",
  "admin/permissions",
  "admin/semesters",
  "admin/organizations",
  "lookups/programs",
  "lookups/locations",
  "lookups/organizations",
  "lookups/my-terms",
  "admin/audit-logs",
  "admin/reports/overview",
  "admin/reports/activities",
  "admin/reports/registrations",
  "admin/reports/training-scores",
  "activities/landing",
  "activities",
  "activities/me/followed",
  "ai/chat",
  "ai/me/quota",
  "admin/ai/flags",
  "admin/ai/usage/summary",
  "admin/ai/usage/series",
  "admin/ai/usage/top-users",
  "admin/ai/requests",
  "admin/ai/settings",
  "admin/ai/knowledge",
  "notifications",
  "notifications/unread-count",
  "notifications/preferences",
  "calendar",
  "calendar/export",
  "manager/organizations",
  "manager/faculties",
  "manager/categories",
  "manager/attendance-result/activities",
  "training-scores/me/policy-summary",
  "training-scores/me/current-policy-summary",
  "training-scores/me/policy-contributions",
  "manager/training-score-evidence/options",
  "manager/training-score-evidence/records",
  "manager/training-score-evidence/previews",
  "manager/training-score-evidence/assessment-context",
  "manager/semesters",
  "manager/training-sections",
  "manager/training-sections/suggestions",
  "manager/reports/activities",
  "manager/reports/registrations",
  "manager/reports/training-scores",
  "manager/reports/activities/export",
  "manager/reports/registrations/export",
  "manager/reports/training-scores/export",
]);
/**
 * One activity id (`ACT001`, `SEED-ACT-COMPLETED`) in `activities/{id}`: letters, digits, `_` and `-`, at most 64, and never the
 * word `landing`, which is its own operation and must not be read as an id (D-025).
 */
const ACTIVITY_ID = /^(?!landing$)[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const isActivityIdSegment = (segment: string): boolean => ACTIVITY_ID.test(segment);
/** One avatar file name, as the BE makes them (`{uuid}.png|jpg`): no dots-only, no separators. */
const AVATAR_FILE = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?$/;
/** A database identity (an organization or a membership). */
const NUMERIC_ID = /^[0-9]{1,18}$/;
const PREFIXES = [
  ["hub", "services"], ["admin", "services"], ["admin", "users"], ["admin", "roles"],
  ["admin", "imports"], ["admin", "activity-categories"], ["admin", "score-criteria"],
  ["manager", "activities"], ["manager", "imports"],
];
/**
 * Activity Registration, UC-10..UC-14 (src/specs/009-activity-registration): exact shapes, `*` = one id segment.
 * activities/open | activities/{id}[/registrations] | registrations/me | registrations/{id}[/cancel]
 * manager/activities | manager/activities/{id}/registrations | manager/registrations/{id}/cancel
 */
const REGISTRATION_SHAPES = [
  ["activities", "*"], ["activities", "*", "registrations"], ["activities", "*", "follow"],
  ["registrations", "*"], ["registrations", "*", "cancel"],
  ["manager", "activities"], ["manager", "activities", "*", "registrations"], ["manager", "registrations", "*", "cancel"],
  ["manager", "registrations", "activities"],
];
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

/** Admin reference data (specs/020): a collection, an item by numeric id, and the next-year draft of a calendar. */
const REFERENCE_COLLECTION = /^admin\/(?:programs|academic-years|campuses|buildings|rooms|term-calendars|terms|program-calendars)(?:\/[1-9][0-9]{0,8})?$/;
const REFERENCE_DRAFT = /^admin\/term-calendars\/[1-9][0-9]{0,8}\/next-year-draft$/;

const REQUEST_ID = /^(?:m-)?[1-9][0-9]{0,18}$/;
const REQUEST_EVIDENCE_ID = /^[1-9][0-9]{0,18}$/;

export function isRequestApiPath(path: string) {
  return /^(requests|manager\/(appeals|appeal-windows))(\/|$)/.test(path);
}

export function requestForwardMethods(path: string): readonly string[] {
  if (path === "requests") return ["GET", "POST"];
  if (path === "requests/filing-options") return ["GET"];
  if (path === "requests/evidence-uploads") return ["POST"];
  if (path === "manager/appeals" || path === "manager/appeal-windows") return ["GET"];
  if (/^manager\/appeal-windows\/[A-Za-z0-9_-]{1,64}\/[1-9][0-9]{0,9}$/.test(path)) return ["GET","PUT"];
  const staff = /^manager\/appeals\/([^/]+)(?:\/([^/]+))?$/.exec(path);
  if (staff && REQUEST_ID.test(staff[1])) {
    if (staff[2] === "review-context") return ["GET", "POST"];
    if (staff[2] === "open" || staff[2] === "actions") return ["POST"];
    return [];
  }
  const [area, requestId, resource, evidenceId, ...extra] = path.split("/");
  if (area !== "requests" || !REQUEST_ID.test(requestId ?? "")) return [];
  if (evidenceId === undefined && ["revisions","replies","withdrawal"].includes(resource ?? "")) return ["POST"];
  return resource === undefined || (resource === "evidence" && REQUEST_EVIDENCE_ID.test(evidenceId ?? "") && !extra.length)
    ? ["GET"] : [];
}

function matchesShape(segments: string[], shape: string[]): boolean {
  return segments.length === shape.length && shape.every((part, i) => (part === "*" ? ID_SEGMENT.test(segments[i]!) : segments[i] === part));
}

export function isAllowedBackendPath(path: string): boolean {
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === ".." || s.toLowerCase().includes("%2e%2e"))) {
    return false;
  }
  if (isRequestApiPath(path)) return requestForwardMethods(path).length > 0;
  if (EXACT.has(path)) return true;
  if (REFERENCE_COLLECTION.test(path) || REFERENCE_DRAFT.test(path) || /^admin\/organizations\/[1-9][0-9]{0,8}$/.test(path)) return true;
  if (/^admin\/training-authority\/(?:manager-faculties\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}|semesters\/[1-9][0-9]{0,9}\/(?:policy|roster(?:\/[A-Za-z0-9_-]{1,128})?))$/.test(path)) return true;
  if (/^manager\/training-score-evidence\/activities\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\/finalization$/.test(path)) return true;
  if (/^manager\/training-score-evidence\/previews\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/confirm)?$/i.test(path)) return true;
  if (/^manager\/attendance-result\/previews\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/confirm)?$/i.test(path)) return true;
  if (segments[0] === "manager" && segments[1] === "attendance-result" && segments[2] === "activities") {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(segments[3] ?? "")) return false;
    if (segments.length === 4 || (segments.length === 5 && ["history", "proposal", "versions", "export"].includes(segments[4]!))) return true;
    if (segments[4] === "versions") return segments.length === 6 && /^[1-9][0-9]{0,9}$/.test(segments[5] ?? "");
    return segments[4] === "sessions" && /^[1-9][0-9]{0,18}$/.test(segments[5] ?? "") &&
      (segments.length === 6 || (segments.length === 7 && ["previews", "delete-list"].includes(segments[6]!)));
  }
  if (/^manager\/attendance-previews\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/confirm)?$/i.test(path)) return true;
  if (/^manager\/non-activity-score-previews\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/confirm)?$/i.test(path)) return true;
  if (/^manager\/non-activity-scores\/(?:faculties|semesters|criteria|previews)$/.test(path)) return true;
  if (/^admin\/ai\/flags\/[1-9][0-9]{0,17}$/.test(path)) return true;
  if (/^admin\/ai\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(path)) return true;
  // Same source types and id rule as the BE (AdminAiKnowledgeService).
  if (/^admin\/ai\/knowledge\/(?:procedure|faq|hosting_rule|venue_list)\/[a-z0-9][a-z0-9._-]{0,99}$/.test(path)) return true;
  if (/^admin\/ai\/users\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}\/quota$/.test(path)) return true;
  if (/^participation\/me(?:\/[1-9][0-9]{0,18})?$/.test(path)) return true;
  if (/^training-scores\/me(?:\/semesters|\/criteria\/[1-9][0-9]{0,18}\/contributions)?$/.test(path)) return true;
  if (segments[0] === "manager" && segments[1] === "activities" && segments[3] === "participation-review") {
    return isActivityIdSegment(segments[2]!) && (segments.length === 4 ||
      (segments.length === 5 && segments[4] === "verify") ||
      (segments.length === 6 && segments[4] === "verifications" && ID_SEGMENT.test(segments[5]!)));
  }
  if (segments[0] === "manager" && segments[1] === "activities" && segments[3] === "participation-export") {
    return segments.length === 4 && isActivityIdSegment(segments[2]!);
  }
  if (segments[0] === "manager" && segments[1] === "activities" && segments[3] === "sessions" && segments[5] === "attendance") {
    return isActivityIdSegment(segments[2]!) && /^[1-9][0-9]{0,18}$/.test(segments[4]!) &&
      (segments.length === 6 || (segments.length === 7 && segments[6] === "previews"));
  }
  if (segments[0] === "notifications" && NUMERIC_ID.test(segments[1] ?? "")) {
    return (segments.length === 3 && ["read", "target"].includes(segments[2]!))
      || (segments.length === 4 && segments[2] === "delivery" && segments[3] === "retry");
  }
  if (segments.length === 2 && segments[0] === "activities") return isActivityIdSegment(segments[1]!);
  if (segments.length === 4 && segments[0] === "activities" && segments[2] === "attachments") return isActivityIdSegment(segments[1]!) && NUMERIC_ID.test(segments[3]!);
  if ((segments.length === 4 || segments.length === 5) && segments[0] === "admin" && segments[1] === "organizations" && segments[3] === "members") {
    return NUMERIC_ID.test(segments[2]!) && (segments.length === 4 || NUMERIC_ID.test(segments[4]!));
  }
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

/** Paths that call Gemini: the assistant and the section suggestions (an embedding plus one generation, spec 019). */
const AI_PATHS = new Set(["ai/chat", "manager/training-sections/suggestions"]);

/**
 * How long the forwarder waits for the backend. The AI paths get longer: the BE allows its Gemini
 * call 20 s (ai-chatbot-design §7.5 layer A), so a 10 s cut would turn slow answers into 502s.
 */
export function forwardTimeoutMs(path: string): number {
  // A knowledge upload embeds up to ~120 pieces in batches of 50 (each embedding call may take 15 s).
  if (path === "admin/ai/knowledge") return 90_000;
  return AI_PATHS.has(path) ? 25_000 : 10_000;
}

/** Sign-in and session paths: the dev fallback token is never attached to them. */
export function isAuthPath(path: string): boolean {
  return path.split("/")[0] === "auth";
}
