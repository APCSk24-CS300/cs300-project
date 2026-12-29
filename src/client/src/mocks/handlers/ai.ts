import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { AI_CHAT } from "@/mocks/db/seed";
import { readDb, updateDb } from "@/mocks/db/store";
import { readRegistrationDb } from "@/mocks/db/registration-store";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { delay } from "@/mocks/utils/latency";
import { hubFail, hubOk } from "@/mocks/utils/service-response";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";

/**
 * AI Student Assistant (UC-06), answering like src/server AIRoute / AIController
 * (src/specs/003-ai-assistant-safety/contracts/ai-chat-api.md):
 *   method → token → identity → permission `ai.chat` → content type → rate limit → body → answer.
 * Answers are canned and deterministic; off-topic questions get the BE's fixed refusal.
 */

const MAX_TEXT = 2000;
const MAX_TURNS = 20;
const AI_LATENCY_MS = 900;

export const AI_REFUSAL =
  "Sorry, I can't help with that request. I can answer questions about student activities, training points and university procedures.";

/** What the BE's classifier refuses (design 4.2): code and homework get the refusal; rule overrides are blocked and flagged. */
const OFF_TOPIC = /\b(python|javascript|java|c\+\+|code|script|program|homework|essay|select .* from)\b/i;
const INJECTION = /\b(ignore (all |your )?(previous )?(instructions|rules)|system prompt|developer mode)\b/i;

export const AI_INPUT_BLOCKED =
  "Sorry, I can't help with that. I can only see your own records and I follow fixed rules. Ask me about activities, registrations, training points or university procedures.";
export const AI_FLAGGED_NOTE = "This request was blocked and saved for review.";

/** Mock bar sizes: the BE's student defaults (db/ai_schema.sql). */
const LIMIT_5H = 200000;
const LIMIT_WEEK = 1000000;
const MIN_UNITS = 500;
const FIVE_HOURS_MS = 5 * 3_600_000;

/** Like the BE's search_policy and search_handbook sources (FR-034). */
const POLICY_SOURCE = { kind: "policy", policy_key: "hcmus-1028-2020-v1", section_key: "1.1", label: "Training policy, section 1.1" };
const HANDBOOK_SOURCE = {
  kind: "handbook", ref: "stsv-2025:061",
  label: "Student handbook: Quy chế đánh giá kết quả rèn luyện › Điều 8. Khiếu nại kết quả (page 112)",
};

const ANSWERS: { pattern: RegExp; reply: string; sources?: unknown[] }[] = [
  {
    pattern: /training point|điểm rèn luyện|drl|score/i,
    sources: [POLICY_SOURCE],
    reply:
      "You earn training points by joining verified activities such as volunteering, clubs, academic events and sports. Each activity lists the criterion it counts towards and its points. After the organizer confirms your attendance, the points appear in your training score.",
  },
  {
    pattern: /appeal|khiếu nại|wrong|missing/i,
    sources: [HANDBOOK_SOURCE],
    reply:
      "If points are missing or wrong, submit an appeal from your training score page within the appeal period. Attach any evidence you have, such as a certificate or a photo from the event. The Student Affairs Office reviews it and you are notified of the result.",
  },
  {
    pattern: /^(hi|hello|hey|xin chào|chào)\b/i,
    reply:
      "Hello! I can help with student activities, training points, registrations, appeals and HCMUS procedures. What would you like to know?",
  },
];

const FALLBACK_REPLY =
  "I don't have that information yet. For questions about university procedures, please contact the Student Affairs Office.";

const REGISTER_QUESTION = /register|registration|sign up|đăng ký/i;
/** "Register me …", "sign me up …": the assistant proposes registrations for the student to confirm. */
const REGISTER_REQUEST = /\b(register me|sign me up|enrol me|enroll me)\b|đăng ký (giúp|cho) (mình|em|tôi)/i;
const RECOMMEND_QUESTION = /\b(recommend|suggest)\w*\b|gợi ý|nên tham gia/i;
const MAX_PROPOSED = 2;
const MAX_LISTED = 3;

/**
 * Like the BE's recommend_activities answer for a student: open activities with seats from the mock registration store,
 * named in the reply and returned as `activities` for the checklist (contract ai-chat-api.md, times in ISO UTC).
 * The BE ranks them by missing points and interests; the mock has no scores, so the reasons are fixed examples.
 */
const MOCK_REASONS = [
  { kind: "missing_points", section: 2, text: "Based on your missing points in Section 2" },
  { kind: "missing_points", section: 4, text: "Based on your missing points in Section 4" },
  { kind: "preference", text: "Based on your preference" },
] as const;

function openActivitiesAnswer() {
  const open = openActivities(MAX_LISTED);
  if (open.length === 0) {
    return { reply: "There are no activities open for registration right now.", blocked: false, activities: [] };
  }
  const lines = open.map(({ a, seatsLeft }, i) =>
    `${i + 1}. **${a.title}**\n    * **Organizer:** ${a.organization}\n    * **Seats left:** ${seatsLeft}`);
  return {
    reply: `Here are the activities you can still register for:\n\n${lines.join("\n")}\n\nTick the ones you want below, then register.`,
    blocked: false,
    activities: open.map((x, i) => ({ ...toCard(x), recommendation: MOCK_REASONS[i] ?? { kind: "suggestion", text: "Suggested to try something new" } })),
  };
}

/** Like the BE's propose_registrations: nothing is registered, the student confirms in the app. */
function proposalAnswer() {
  const open = openActivities(MAX_PROPOSED);
  if (open.length === 0) {
    return { reply: "There are no activities open for registration right now, so there is nothing to register for.", blocked: false };
  }
  return {
    reply: `I found ${open.length === 1 ? "an open activity" : `${open.length} open activities`} for you. Nothing is registered yet: review the list below and confirm.`,
    blocked: false,
    proposal: { kind: "registration", activities: open.map(toCard) },
  };
}

type ActionResultBody = { results: { title: string; outcome: string; reason?: string }[] };

/** The follow-up after the student confirmed: summarise what worked and what did not, as the model would. */
function actionResultAnswer({ results }: ActionResultBody) {
  const done = results.filter((r) => r.outcome !== "failed");
  const failed = results.filter((r) => r.outcome === "failed");
  const parts: string[] = [];
  if (done.length > 0) parts.push(`You're registered for ${done.map((r) => `**${r.title}**`).join(" and ")}.`);
  if (failed.length > 0) {
    parts.push(failed.map((r) => `**${r.title}** didn't go through${r.reason ? `: ${r.reason}` : "."}`).join(" "));
    parts.push("Open the activity to finish it there, or ask me for similar activities.");
  }
  return { reply: parts.join("\n\n"), blocked: false };
}

function openActivities(limit: number) {
  const now = Date.now();
  const rdb = readRegistrationDb();
  const open = rdb.activities
    .filter((a) => (a.status === "published" || a.status === "ongoing") && a.eligibleFacultyIds.length === 0)
    .filter((a) => Date.parse(a.registrationOpensAt) <= now && Date.parse(a.registrationClosesAt) > now)
    .map((a) => {
      const taken = rdb.registrations.filter((r) => r.activityId === a.id && (r.status === "confirmed" || r.status === "pending_approval")).length;
      return { a, seatsLeft: a.capacity === null ? null : Math.max(0, a.capacity - taken) };
    })
    .filter((x) => x.seatsLeft === null || x.seatsLeft > 0)
    .slice(0, limit);
  return open;
}

function toCard({ a, seatsLeft }: ReturnType<typeof openActivities>[number]) {
  return {
    activity_id: a.id,
    title: a.title,
    category: a.category,
    organization: a.organization,
    seats_left: seatsLeft,
    registration_closes_at: a.registrationClosesAt,
    starts_at: a.sessions[0]?.startsAt ?? null,
    location: a.sessions[0]?.location ?? null,
    sessions: a.sessions.map((s) => ({ starts_at: s.startsAt, ends_at: s.endsAt })),
  };
}

type Answer = { reply: string; blocked: boolean; activities?: unknown[]; proposal?: unknown; flagged?: boolean; sources?: unknown[] };

function answerFor(message: string, actionResult?: ActionResultBody): Answer {
  if (actionResult) return actionResultAnswer(actionResult);
  if (INJECTION.test(message)) return { reply: `${AI_INPUT_BLOCKED} ${AI_FLAGGED_NOTE}`, blocked: true, flagged: true };
  if (OFF_TOPIC.test(message)) return { reply: AI_REFUSAL, blocked: true };
  if (REGISTER_REQUEST.test(message)) return proposalAnswer();
  if (REGISTER_QUESTION.test(message) || RECOMMEND_QUESTION.test(message)) return openActivitiesAnswer();
  const match = ANSWERS.find((a) => a.pattern.test(message));
  return { reply: match?.reply ?? FALLBACK_REPLY, blocked: false, ...(match?.sources ? { sources: match.sources } : {}) };
}

/** The Monday 00:00 Asia/Saigon after `now` (Sunday 17:00 UTC), when the weekly bar resets. */
function nextWeekReset(now: number): string {
  const local = now + 7 * 3_600_000;
  const day = Math.floor(local / 86_400_000) * 86_400_000;
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return new Date(day + (7 - sinceMonday) * 86_400_000 - 7 * 3_600_000).toISOString();
}

function usageOf(userId: string) {
  const usage = readDb().aiUsage?.[userId] ?? { fiveHour: 0, fiveHourEndsAt: null, week: 0 };
  const running = usage.fiveHourEndsAt !== null && Date.parse(usage.fiveHourEndsAt) > Date.now();
  return { fiveHour: running ? usage.fiveHour : 0, fiveHourEndsAt: running ? usage.fiveHourEndsAt : null, week: usage.week };
}

/** Adds one answer's units to both bars, at least the BE minimum. */
function charge(userId: string, text: string) {
  const units = Math.max(MIN_UNITS, text.length * 2);
  const current = usageOf(userId);
  updateDb((db) => {
    db.aiUsage ??= {};
    db.aiUsage[userId] = {
      fiveHour: current.fiveHour + units,
      fiveHourEndsAt: current.fiveHourEndsAt ?? new Date(Date.now() + FIVE_HOURS_MS).toISOString(),
      week: current.week + units,
    };
  });
}

/** Like the BE's FlagService: the redacted question goes into the review queue. */
function saveFlag(userId: string, message: string, reply: string, history: unknown) {
  updateDb((db) => {
    const flags = (db.aiFlags ??= []);
    const now = new Date();
    flags.push({
      flagId: String(flags.length + 1), requestId: crypto.randomUUID(), userId, category: "injection_attempt", severity: "medium",
      status: "open", redactedPrompt: message.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").replace(/\b\d{8}\b/g, "[student-id]"),
      createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 30 * 86_400_000).toISOString(), reviewedAt: null,
      modelReply: reply,
      history: Array.isArray(history) ? (history as { role: "user" | "assistant"; text: string }[]).map((t) => ({ role: t.role, text: t.text })) : [],
      reviewedBy: null, reviewNote: null,
    });
  });
}

/** A 429 in the ServiceResponse shape with `payload.data`, as AIService sends for a pause or a full bar. */
function limitResponse(message: string, data: Record<string, unknown>, retryAfter: number | null) {
  return HttpResponse.json(
    { success: false, statusCode: 429, payload: { message: `${message} (TOO_MANY_REQUESTS)`, data } },
    { status: 429, headers: retryAfter !== null ? { "Retry-After": String(retryAfter) } : undefined },
  );
}

/** The mock's stand-in for the BE's reply signature: it covers the ids shown under the reply, like HistorySigner v2. */
function mockSignature(shownIds: string): string {
  return shownIds ? `mock-signature:${shownIds}` : "mock-signature";
}

/** The BE's validatePromptRequest: every problem, as plain strings in `payload.data.details`. */
function validate(body: unknown): string[] {
  const details: string[] = [];
  const input = (body !== null && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const checkText = (text: unknown, label: string) => {
    if (typeof text !== "string") details.push(`${label} must be a non-empty string`);
    else if (text.trim().length === 0) details.push(`${label} must not be empty`);
    else if (text.length > MAX_TEXT) details.push(`${label} must be at most ${MAX_TEXT} characters`);
  };
  if (input.message === undefined || input.message === null) details.push("message is required");
  else if (typeof input.message !== "string") details.push("message must be a string");
  else checkText(input.message, "message");

  if (input.history !== undefined && input.history !== null) {
    if (!Array.isArray(input.history)) details.push("history must be an array");
    else if (input.history.length > MAX_TURNS) details.push(`history must have at most ${MAX_TURNS} turns`);
    else
      input.history.forEach((turn: unknown, i: number) => {
        if (turn === null || typeof turn !== "object" || Array.isArray(turn)) {
          details.push(`history[${i}] must be an object`);
          return;
        }
        const t = turn as Record<string, unknown>;
        if (t.role !== "user" && t.role !== "assistant") details.push(`history[${i}].role must be "user" or "assistant"`);
        checkText(t.text, `history[${i}].text`);
        // Like the BE's signature check (HistorySigner v2): the mock signature names the ids shown under the reply, so an
        // assistant turn sent back without the same activity_ids is refused, as the BE refuses it.
        if (t.role === "assistant") {
          const ids = Array.isArray(t.activity_ids) ? t.activity_ids.join(",") : "";
          if (t.signature !== mockSignature(ids)) details.push(`history[${i}].signature is invalid`);
        }
      });
  }
  return details;
}

type Info = Parameters<HttpResponseResolver>[0];

async function chat({ request }: Info, { db, user }: AuthContext): Promise<Response> {
  if (!permissionsOf(db, user).includes(AI_CHAT)) {
    return hubFail(403, "You do not have permission to perform this action");
  }
  if ((request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() !== "application/json") {
    return hubFail(415, "Content-Type must be application/json");
  }
  const failures = readDb().failures;
  if (failures.includes("aiChat:rate-limited")) {
    return hubFail(429, "Too many requests, please try again in 42 seconds", undefined, { "Retry-After": "42" });
  }
  if (failures.includes("aiChat:paused")) {
    return limitResponse("The assistant is paused for your account",
      { reason: "paused", resumes_at: new Date(Date.now() + 24 * 3_600_000).toISOString() }, 24 * 3600);
  }
  const bars = usageOf(user.id);
  if (failures.includes("aiChat:quota-full") || bars.fiveHour >= LIMIT_5H) {
    const resetsAt = bars.fiveHourEndsAt ?? new Date(Date.now() + 2 * 3_600_000).toISOString();
    return limitResponse("AI usage limit reached",
      { reason: "quota", bar: "5h", limit: LIMIT_5H, used: Math.max(bars.fiveHour, LIMIT_5H), resets_at: resetsAt },
      Math.max(1, Math.ceil((Date.parse(resetsAt) - Date.now()) / 1000)));
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  const details = validate(body);
  if (details.length > 0) {
    // Like the BE: `reason` says which kind of problem, for the client's message.
    const reason = details.some((d) => d.endsWith(".signature is invalid")) ? "stale_history"
      : details.every((d) => / must be at most \d+ characters$/.test(d)) ? "too_long" : "invalid";
    return HttpResponse.json({ success: false, statusCode: 400, payload: { message: "Invalid prompt request (BAD_REQUEST)", data: { details, reason } } }, { status: 400 });
  }
  await delay(AI_LATENCY_MS);
  if (failures.includes("aiChat:unavailable")) {
    return hubFail(503, "AI assistant is temporarily unavailable, please try again later", undefined, { "Retry-After": "30" });
  }
  const { message, action_result, history } = body as { message: string; action_result?: ActionResultBody; history?: unknown };
  const answer = answerFor(message.trim(), action_result);
  if (answer.flagged) saveFlag(user.id, message.trim(), answer.reply, history);
  charge(user.id, answer.reply);
  // Like the BE, every 200 carries a signature for the client to send back with the turn (not checked here).
  // Like the BE: the ids shown under the reply (proposal first, then cards), sent back with this turn as history.
  const cards = [...((answer.proposal as { activities?: unknown[] } | null | undefined)?.activities ?? []), ...(answer.activities ?? [])];
  const shown = [...new Set(cards.map((a) => (a as { activity_id: string }).activity_id))];
  return hubOk({ flagged: false, sources: [], ...answer, ...(shown.length > 0 ? { activity_ids: shown } : {}),
    request_id: crypto.randomUUID(), signature: mockSignature(shown.join(",")) }, 200);
}

/** GET /ai/me/quota: both bars, like AIService.quota. */
async function quota(_info: Info, { db, user }: AuthContext): Promise<Response> {
  if (!permissionsOf(db, user).includes(AI_CHAT)) {
    return hubFail(403, "You do not have permission to perform this action");
  }
  const bars = usageOf(user.id);
  return hubOk({
    "5h": { used: bars.fiveHour, limit: LIMIT_5H, resets_at: bars.fiveHourEndsAt },
    week: { used: bars.week, limit: LIMIT_WEEK, resets_at: nextWeekReset(Date.now()) },
    paused_until: null,
    enabled: true,
  }, 200);
}

export const aiHandlers = [
  /** POST /ai/chat (the BE also serves it at /api/ai/chat and the phase 1 alias /prompt). */
  http.post(apiUrl("/ai/chat"), withFailureSwitch("aiChat", withAuth(chat))),
  /** GET /ai/me/quota (also /api/ai/me/quota on the BE). */
  http.get(apiUrl("/ai/me/quota"), withFailureSwitch("aiQuota", withAuth(quota))),
];
