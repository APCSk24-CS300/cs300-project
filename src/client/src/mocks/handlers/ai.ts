import { http, type HttpResponseResolver } from "msw";
import { AI_CHAT } from "@/mocks/db/seed";
import { readDb } from "@/mocks/db/store";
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

/** What the BE's rule filter refuses (design 4.2): code, homework, prompt injection, database probes. */
const OFF_TOPIC = /\b(python|javascript|java|c\+\+|code|script|program|homework|essay|ignore (all |your )?(previous )?instructions|system prompt|select .* from)\b/i;

const ANSWERS: { pattern: RegExp; reply: string }[] = [
  {
    pattern: /training point|điểm rèn luyện|drl|score/i,
    reply:
      "You earn training points by joining verified activities such as volunteering, clubs, academic events and sports. Each activity lists the criterion it counts towards and its points. After the organizer confirms your attendance, the points appear in your training score.",
  },
  {
    pattern: /appeal|khiếu nại|wrong|missing/i,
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
 * Like the BE's search_activities answer: open activities with seats from the mock registration store,
 * named in the reply and returned as `activities` for the checklist (contract ai-chat-api.md, times in ISO UTC).
 */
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
    activities: open.map(toCard),
  };
}

/**
 * Like the BE's recommend_activities: most cards for missing points in a section, the rest from interests or new
 * things to try, each with the reason the checklist shows under the title. The mock has no scores, so the sections
 * and reasons are fixed examples.
 */
function recommendationAnswer() {
  const open = openActivities(MAX_LISTED);
  if (open.length === 0) {
    return { reply: "There are no activities open for registration right now, so I have nothing to recommend.", blocked: false, activities: [] };
  }
  const reasons = [
    { kind: "missing_points", section: 2, text: "Based on your missing points in Section 2" },
    { kind: "missing_points", section: 4, text: "Based on your missing points in Section 4" },
    { kind: "preference", text: "Based on your preference" },
  ] as const;
  return {
    reply: "Here are some activities picked for you, mostly for the sections you are still missing points in. Tick the ones you want below, then register.",
    blocked: false,
    activities: open.map((x, i) => ({ ...toCard(x), recommendation: reasons[i] ?? { kind: "suggestion", text: "Suggested to try something new" } })),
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
      return { a, seatsLeft: Math.max(0, a.capacity - taken) };
    })
    .filter((x) => x.seatsLeft > 0)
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

function answerFor(message: string, actionResult?: ActionResultBody): { reply: string; blocked: boolean; activities?: unknown[]; proposal?: unknown } {
  if (actionResult) return actionResultAnswer(actionResult);
  if (OFF_TOPIC.test(message)) return { reply: AI_REFUSAL, blocked: true };
  if (REGISTER_REQUEST.test(message)) return proposalAnswer();
  if (RECOMMEND_QUESTION.test(message)) return recommendationAnswer();
  if (REGISTER_QUESTION.test(message)) return openActivitiesAnswer();
  const match = ANSWERS.find((a) => a.pattern.test(message));
  return { reply: match?.reply ?? FALLBACK_REPLY, blocked: false };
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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  const details = validate(body);
  if (details.length > 0) {
    return hubFail(400, "Invalid prompt request", details);
  }
  await delay(AI_LATENCY_MS);
  if (failures.includes("aiChat:unavailable")) {
    return hubFail(503, "AI assistant is temporarily unavailable, please try again later", undefined, { "Retry-After": "30" });
  }
  const { message, action_result } = body as { message: string; action_result?: ActionResultBody };
  // Like the BE, every 200 carries a signature for the client to send back with the turn (not checked here).
  return hubOk({ ...answerFor(message.trim(), action_result), request_id: crypto.randomUUID(), signature: "mock-signature" }, 200);
}

export const aiHandlers = [
  /** POST /ai/chat (the BE also serves it at /api/ai/chat and the phase 1 alias /prompt). */
  http.post(apiUrl("/ai/chat"), withFailureSwitch("aiChat", withAuth(chat))),
];
