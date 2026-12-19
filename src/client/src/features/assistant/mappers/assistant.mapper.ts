import { unwrapServiceResponse, type ServiceResponseEnvelope } from "@/libs/api-client";
import {
  CHAT_LIMITS,
  type ActivityRecommendation,
  type AssistantActivity,
  type AssistantReply,
  type ChatMessage,
  type RegistrationOutcome,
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
    }];
  });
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
    activities: dto.blocked ? [] : mapChatActivities(dto.activities),
    proposal: proposalOf(dto),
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
      turns.push({ role: "assistant", text: message.text, signature: message.signature });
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
