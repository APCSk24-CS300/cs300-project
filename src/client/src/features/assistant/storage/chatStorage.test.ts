import { describe, expect, it } from "vitest";
import { clearAllChats, loadChat, saveChat } from "@/features/assistant/storage/chatStorage";
import type { ChatMessage } from "@/features/assistant/types/assistant";

const activity = {
  id: "A1", title: "Green Summer", category: "Volunteering", organization: "Union", seatsLeft: 3,
  registrationClosesAt: new Date("2026-12-10T10:00:00Z"), startsAt: null, location: null, sessions: [],
};
const messages: ChatMessage[] = [
  { id: "m0", role: "user", text: "Register me for Green Summer" },
  { id: "m1", role: "assistant", text: "Confirm below.", blocked: false, signature: "sig", proposal: [activity],
    outcomes: [{ activityId: "A1", title: "Green Summer", outcome: "confirmed" }] },
];

describe("chatStorage", () => {
  it("round-trips a conversation per user, with dates and checklist results", () => {
    saveChat("S1", messages);
    expect(loadChat("S2")).toEqual([]);
    const loaded = loadChat("S1");
    expect(loaded).toEqual(messages);
    const reply = loaded[1] as Extract<ChatMessage, { role: "assistant" }>;
    expect(reply.proposal?.[0]?.registrationClosesAt).toBeInstanceOf(Date);
  });

  it("ignores broken or old data, removes an empty chat, and clears every chat on sign-out", () => {
    window.sessionStorage.setItem("myhcmus.assistant.chat.S1", "{not json");
    expect(loadChat("S1")).toEqual([]);
    window.sessionStorage.setItem("myhcmus.assistant.chat.S1", JSON.stringify({ v: 0, messages }));
    expect(loadChat("S1")).toEqual([]);
    saveChat("S1", messages);
    saveChat("S1", []);
    expect(window.sessionStorage.getItem("myhcmus.assistant.chat.S1")).toBeNull();
    saveChat("S1", messages);
    saveChat("S2", messages);
    window.sessionStorage.setItem("other", "kept");
    clearAllChats();
    expect(loadChat("S1")).toEqual([]);
    expect(loadChat("S2")).toEqual([]);
    expect(window.sessionStorage.getItem("other")).toBe("kept");
  });
});
