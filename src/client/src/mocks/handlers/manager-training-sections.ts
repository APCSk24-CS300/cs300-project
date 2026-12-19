import { http } from "msw";
import { readDb } from "@/mocks/db/store";
import { categoryOf, MOCK_POLICY_KEY, MOCK_TRAINING_SECTIONS, type MockTrainingSection } from "@/mocks/db/training-sections";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";

/**
 * Training policy sections and their AI suggestions (src/specs/010-rag-section-suggestions, contracts/section-suggestions-api.md), with the
 * same check order and codes as the server's ManagerTrainingSectionsRoute: token, `activity.manage`, `ai.chat.manager_tools`, content type,
 * rate limit, validation, then the answer. There is no model here: the ranking is a deterministic word overlap with the section text, so
 * mock mode and the tests can show every state. Failure switches give the 429 and the 503.
 */

const MIN_DESCRIPTION = 20;
const MAX_DESCRIPTION = 5000;
const MAX_TITLE = 200;
const MATCH_THRESHOLD = 0.35;
const HIGH_CONFIDENCE = 0.25;
const MAX_SUGGESTIONS = 3;
const MOCK_RETRY_SECONDS = 42;
export const MOCK_SUGGESTION_NOTICE = "Suggestions only. Check the section against the policy before you save; Student Affairs confirms it.";

const guarded = (op: Parameters<typeof withFailureSwitch>[0], resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch(op, withAuth(resolver, { requireRole: "manager" }));
const forbidden = () => fail(403, "FORBIDDEN", "You do not have permission to perform this operation.");
const STOP = new Set(["the", "and", "for", "with", "per", "are", "from", "that", "this", "của", "và", "cho", "các", "những", "một", "được", "tham", "gia"]);

const words = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w)));

/** A stand-in for the cosine distance: whole keyword phrases count three, shared words one. Smaller is closer. */
function distanceOf(section: MockTrainingSection, text: string, tokens: Set<string>): number {
  const lower = text.toLowerCase();
  const phrases = section.keywords.split(",").map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 4 && lower.includes(k)).length;
  const shared = [...words(`${section.title} ${section.summary} ${section.keywords}`)].filter((w) => tokens.has(w)).length;
  return Math.round(Math.max(0.08, 0.62 - 0.03 * shared - 0.09 * phrases) * 1000) / 1000;
}

const confidenceOf = (distance: number) => (distance <= HIGH_CONFIDENCE ? "high" : distance <= MATCH_THRESHOLD ? "medium" : "low");

function validate(body: unknown): { field: string; code: string; message: string }[] {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return [{ field: "description", code: "REQUIRED", message: "Type the activity description first" }];
  const out: { field: string; code: string; message: string }[] = [];
  const { title, description, ...rest } = body as Record<string, unknown>;
  for (const key of Object.keys(rest)) out.push({ field: key, code: "INVALID_VALUE", message: `${key} cannot be set` });
  if (title !== undefined && (typeof title !== "string" || title.length > MAX_TITLE)) out.push({ field: "title", code: "INVALID_RANGE", message: `Use at most ${MAX_TITLE} characters` });
  if (typeof description !== "string" || description.trim() === "") out.push({ field: "description", code: "REQUIRED", message: "Type the activity description first" });
  else if (description.trim().length < MIN_DESCRIPTION || description.length > MAX_DESCRIPTION) {
    out.push({ field: "description", code: "INVALID_RANGE", message: `Type at least ${MIN_DESCRIPTION} characters of description (at most ${MAX_DESCRIPTION})` });
  }
  return out;
}

export const managerTrainingSectionHandlers = [
  http.get(apiUrl("/manager/training-sections"), guarded("listTrainingSections", async () => {
    await delay();
    return ok({
      policyKey: MOCK_POLICY_KEY,
      items: MOCK_TRAINING_SECTIONS.map((s) => ({ policyKey: MOCK_POLICY_KEY, sectionKey: s.sectionKey, category: categoryOf(s.sectionKey), title: s.title, summary: s.summary })),
    });
  })),

  http.post(apiUrl("/manager/training-sections/suggestions"), guarded("suggestTrainingSections", async ({ request }, { db, user }: AuthContext) => {
    if (!permissionsOf(db, user).includes("ai.chat.manager_tools")) return forbidden();
    if ((request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() !== "application/json") {
      return fail(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json");
    }
    const failures = readDb().failures;
    if (failures.includes("suggestTrainingSections:rate-limited")) {
      return new Response(JSON.stringify({ success: false, code: "AI_QUOTA_EXCEEDED", message: "The AI is busy. Try again shortly, or choose the section from the list.", retryAfterSeconds: MOCK_RETRY_SECONDS }), {
        status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(MOCK_RETRY_SECONDS) },
      });
    }
    const body = (await request.json().catch(() => undefined)) as unknown;
    const errors = validate(body);
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    await delay();
    if (failures.includes("suggestTrainingSections:unavailable")) {
      return fail(503, "AI_UNAVAILABLE", "AI suggestions are not available right now. Choose the section from the list.");
    }
    const { title, description } = body as { title?: string; description: string };
    const text = `${title ?? ""} ${description}`;
    const tokens = words(text);
    const ranked = MOCK_TRAINING_SECTIONS.map((s) => ({ s, distance: distanceOf(s, text, tokens) }))
      .sort((a, b) => a.distance - b.distance || a.s.sectionKey.localeCompare(b.s.sectionKey, undefined, { numeric: true }))
      .slice(0, MAX_SUGGESTIONS);
    const suggestions = ranked.map(({ s, distance }) => ({
      policyKey: MOCK_POLICY_KEY, sectionKey: s.sectionKey, category: categoryOf(s.sectionKey), title: s.title,
      reason: `The description matches ${s.title.toLowerCase()}: ${s.summary.split(/[.(]/)[0]!.trim()}.`.slice(0, 300),
      distance, confidence: confidenceOf(distance),
    }));
    return ok({
      requestId: crypto.randomUUID(),
      status: suggestions.some((s) => s.distance <= MATCH_THRESHOLD) ? "ok" : "no_match",
      grounded: true,
      suggestions,
      notice: MOCK_SUGGESTION_NOTICE,
    });
  })),
];
