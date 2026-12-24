import { unwrapServiceResponse, type ServiceResponseEnvelope } from "@/libs/api-client";
import { isApiError } from "@/libs/api-client";
import {
  CHAT_LIMITS,
  type ActivityRecommendation,
  type AssistantActivity,
  type AssistantLimit,
  type AssistantQuota,
  type AssistantReply,
  type AssistantSource,
  type ChatMessage,
  type RegistrationOutcome,
  type UsageBar,
} from "@/features/assistant/types/assistant";
import type { ActionResultDTO, ChatReplyDTO, ChatRequestDTO, ChatTurnDTO } from "@/features/assistant/types/assistant.dto";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The reason a card was recommended, or undefined when it has none or it is malformed. */
function mapRecommendation(value: unknown): ActivityRecommendation | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "missing_points") {
    const section = value.section;
    return typeof section === "number" && Number.isInteger(section) && section >= 1 && section <= 6
      ? { kind: "missing_points", section }
      : undefined;
  }
  return value.kind === "preference" || value.kind === "suggestion" ? { kind: value.kind } : undefined;
}

/** Maps the activity cards; entries without an id or title are dropped, so a bad entry never breaks the answer. */
export function mapChatActivities(value: unknown): AssistantActivity[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).flatMap((a) => {
    if (typeof a.activity_id !== "string" || a.activity_id === "" || typeof a.title !== "string" || a.title === "") return [];
    const recommendation = mapRecommendation(a.recommendation);
    return [{
      id: a.activity_id,
      title: a.title,
      category: text(a.category),
      organization: text(a.organization),
      seatsLeft: typeof a.seats_left === "number" ? a.seats_left : null,
      registrationClosesAt: toDate(a.registration_closes_at),
      startsAt: toDate(a.starts_at),
      location: typeof a.location === "string" && a.location !== "" ? a.location : null,
      sessions: Array.isArray(a.sessions)
        ? a.sessions.filter(isRecord).flatMap((s) => {
            const startsAt = toDate(s.starts_at);
            const endsAt = toDate(s.ends_at);
            return startsAt && endsAt ? [{ startsAt, endsAt }] : [];
          })
        : [],
      ...(recommendation ? { recommendation } : {}),
      ...(typeof a.not_counting_toward_section === "string" && /^[1-6](\.\d{1,2}){0,2}$/.test(a.not_counting_toward_section)
        ? { notCountingTowardSection: a.not_counting_toward_section } : {}),
    }];
  });
}

const MAX_SOURCES = 6;

/** Maps the sources of an answer; malformed or duplicate entries are dropped, at most 6 are kept. */
export function mapChatSources(value: unknown): AssistantSource[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: AssistantSource[] = [];
  for (const s of value.filter(isRecord)) {
    const label = typeof s.label === "string" ? s.label.trim() : "";
    let source: AssistantSource | null = null;
    if (s.kind === "policy" && typeof s.section_key === "string" && s.section_key !== "") {
      source = { kind: "policy", sectionKey: s.section_key, label };
    } else if (s.kind === "handbook" && typeof s.ref === "string" && s.ref !== "" && label !== "") {
      source = { kind: "handbook", ref: s.ref, label };
    }
    if (!source) continue;
    const key = source.kind === "policy" ? `p:${typeof s.policy_key === "string" ? s.policy_key : ""}:${source.sectionKey}` : `h:${source.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(source);
    if (out.length === MAX_SOURCES) break;
  }
  return out;
}

function mapBar(value: unknown): UsageBar | null {
  if (!isRecord(value) || typeof value.used !== "number" || typeof value.limit !== "number") return null;
  return { used: Math.max(0, value.used), limit: Math.max(0, value.limit), resetsAt: toDate(value.resets_at) };
}

/** Maps `payload.data` of `GET /ai/me/quota`; rejects anything malformed. */
export function mapQuota(envelope: ServiceResponseEnvelope<unknown> | undefined): AssistantQuota {
  const data = unwrapServiceResponse(envelope);
  const fiveHour = isRecord(data) ? mapBar(data["5h"]) : null;
  const week = isRecord(data) ? mapBar(data.week) : null;
  if (!isRecord(data) || !fiveHour || !week) throw new Error("The usage response is invalid");
  return { fiveHour, week, pausedUntil: toDate(data.paused_until), enabled: data.enabled !== false };
}

/** The pause or full bar a 429 answer reports in `payload.data`, or null for any other error (e.g. the per-minute limit). */
export function limitOf(error: unknown): AssistantLimit | null {
  if (!isApiError(error) || error.status !== 429) return null;
  const payload = isRecord(error.body.payload) ? error.body.payload : null;
  const data = payload && isRecord(payload.data) ? payload.data : null;
  if (data?.reason === "paused") return { kind: "paused", resumesAt: toDate(data.resumes_at) };
  if (data?.reason === "quota" && (data.bar === "5h" || data.bar === "week")) {
    return { kind: "quota", bar: data.bar, resetsAt: toDate(data.resets_at) };
  }
  return null;
}

/** Maps `payload.data` of a 200 answer; rejects anything malformed. */
export function mapChatReply(envelope: ServiceResponseEnvelope<unknown> | undefined): AssistantReply {
  const data = unwrapServiceResponse(envelope);
  if (!isRecord(data) || typeof data.reply !== "string" || typeof data.blocked !== "boolean") {
    throw new Error("The assistant response is invalid");
  }
  const dto = data as ChatReplyDTO;
  return {
    text: dto.reply,
    blocked: dto.blocked,
    requestId: typeof dto.request_id === "string" ? dto.request_id : null,
    signature: typeof dto.signature === "string" ? dto.signature : null,
    shownActivityIds: Array.isArray(dto.activity_ids) && dto.activity_ids.every((id) => typeof id === "string")
      ? dto.activity_ids.slice(0, 15) : [],
    activities: dto.blocked ? [] : mapChatActivities(dto.activities),
    proposal: proposalOf(dto),
    flagged: dto.flagged === true,
    sources: dto.blocked ? [] : mapChatSources(dto.sources),
  };
}

function proposalOf(dto: ChatReplyDTO): AssistantActivity[] | null {
  if (dto.blocked || !isRecord(dto.proposal) || dto.proposal.kind !== "registration") return null;
  const activities = mapChatActivities(dto.proposal.activities);
  return activities.length > 0 ? activities : null;
}

/** The registration results in the wire shape of `action_result`. */
export function toActionResultDTO(outcomes: readonly RegistrationOutcome[]): ActionResultDTO {
  return {
    kind: "registration",
    results: outcomes.map((o) => ({
      activity_id: o.activityId,
      title: o.title.slice(0, 200),
      outcome: o.outcome,
      ...(o.reason ? { reason: o.reason.slice(0, 200) } : {}),
    })),
  };
}

/**
 * The conversation as the BE expects it (the server keeps no chats, so every request carries it).
 * Refused exchanges are left out: the refusal adds nothing and the question was not in scope.
 * Unsigned assistant turns are left out too, since the BE would reject them.
 * Only the newest turns that fit the BE limit are sent.
 */
export function toHistoryDTO(messages: readonly ChatMessage[]): ChatTurnDTO[] {
  const turns: ChatTurnDTO[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    const next = messages[i + 1];
    if (message.role === "user" && next?.role === "assistant" && next.blocked) {
      i++;
      continue;
    }
    if (message.role === "assistant") {
      // The BE rejects an assistant turn without its signature (contract R6), for example one saved before
      // replies were signed: leave it out rather than fail every follow-up of the conversation.
      if (message.blocked || !message.signature) continue;
      turns.push({ role: "assistant", text: message.text, signature: message.signature,
        ...(message.shownActivityIds && message.shownActivityIds.length > 0 ? { activity_ids: message.shownActivityIds } : {}) });
    } else {
      turns.push({ role: "user", text: message.text });
    }
  }
  return turns
    .filter((t) => t.text.trim().length > 0 && t.text.length <= CHAT_LIMITS.maxMessageLength)
    .slice(-CHAT_LIMITS.maxHistoryTurns);
}

/** Body of POST /ai/chat. `history` is omitted on the first question. */
export function toChatRequestDTO(
  message: string,
  history: readonly ChatMessage[],
  outcomes?: readonly RegistrationOutcome[],
): ChatRequestDTO {
  const turns = toHistoryDTO(history);
  return {
    message: message.trim(),
    ...(turns.length > 0 ? { history: turns } : {}),
    ...(outcomes && outcomes.length > 0 ? { action_result: toActionResultDTO(outcomes) } : {}),
  };
}
