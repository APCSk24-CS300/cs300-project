import { http, type HttpResponseResolver } from "msw";
import { AI_CHAT } from "@/mocks/db/seed";
import { readDb } from "@/mocks/db/store";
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
    pattern: /register|registration|sign up|đăng ký/i,
    reply:
      "Here are the activities you can still register for:\n\n1. **Effective Presentation Techniques**\n    * **Organizer:** English Speaking Club\n    * **Seats left:** 45\n2. **Campus Clean-Up Day**\n    * **Organizer:** Student Volunteer Network\n    * **Seats left:** 100\n\nOpen **Activities** and select **Register** on the one you want.",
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

function answerFor(message: string): { reply: string; blocked: boolean } {
  if (OFF_TOPIC.test(message)) return { reply: AI_REFUSAL, blocked: true };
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
  const { message } = body as { message: string };
  return hubOk({ ...answerFor(message.trim()), request_id: crypto.randomUUID() }, 200);
}

export const aiHandlers = [
  /** POST /ai/chat (the BE also serves it at /api/ai/chat and the phase 1 alias /prompt). */
  http.post(apiUrl("/ai/chat"), withFailureSwitch("aiChat", withAuth(chat))),
];
