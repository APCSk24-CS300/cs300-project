import type { AssistantActivity, ChatMessage } from "@/features/assistant/types/assistant";

/**
 * Keeps the open conversation in this browser tab's sessionStorage, so it survives going to an activity
 * page and back. The server still stores no chats (design 7.1). sessionStorage is per tab and is cleared
 * when the tab closes; the key includes the user id, and sign-out clears every saved chat.
 * Storage can be missing or full (private windows, blocked site data): every call is best effort.
 */
const PREFIX = "myhcmus.assistant.chat.";
const VERSION = 1;

type StoredActivity = Omit<AssistantActivity, "registrationClosesAt" | "startsAt" | "sessions"> & {
  registrationClosesAt: string | null;
  startsAt: string | null;
  sessions?: { startsAt: string; endsAt: string }[];
};

const toDate = (value: unknown): Date | null => {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const reviveActivities = (list: unknown): AssistantActivity[] | undefined =>
  Array.isArray(list)
    ? (list as StoredActivity[]).map((a) => ({
        ...a,
        registrationClosesAt: toDate(a.registrationClosesAt),
        startsAt: toDate(a.startsAt),
        sessions: (a.sessions ?? []).flatMap((s) => {
          const startsAt = toDate(s.startsAt);
          const endsAt = toDate(s.endsAt);
          return startsAt && endsAt ? [{ startsAt, endsAt }] : [];
        }),
      }))
    : undefined;

function isMessage(value: unknown): value is ChatMessage {
  const m = value as Partial<ChatMessage> | null;
  return !!m && typeof m.id === "string" && typeof m.text === "string" && (m.role === "user" || m.role === "assistant");
}

export function loadChat(userId: string): ChatMessage[] {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + userId);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; messages?: unknown };
    if (parsed.v !== VERSION || !Array.isArray(parsed.messages)) return [];
    return parsed.messages.filter(isMessage).map((m) => {
      if (m.role === "user") return m;
      const activities = reviveActivities(m.activities);
      const proposal = reviveActivities(m.proposal);
      return { ...m, ...(activities ? { activities } : {}), ...(proposal ? { proposal } : {}) };
    });
  } catch {
    return [];
  }
}

export function saveChat(userId: string, messages: readonly ChatMessage[]): void {
  try {
    if (messages.length === 0) window.sessionStorage.removeItem(PREFIX + userId);
    else window.sessionStorage.setItem(PREFIX + userId, JSON.stringify({ v: VERSION, messages }));
  } catch {
    /* storage unavailable or full: the chat still works, it just won't survive leaving the page */
  }
}

/** Removes every saved chat in this tab (on sign-out). */
export function clearAllChats(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    /* nothing to clear */
  }
}
