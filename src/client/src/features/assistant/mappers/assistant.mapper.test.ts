import { describe, expect, it } from "vitest";
import { mapChatReply, toChatRequestDTO, toHistoryDTO } from "@/features/assistant/mappers/assistant.mapper";
import type { ChatMessage } from "@/features/assistant/types/assistant";

const envelope = (data: unknown) => ({ success: true, statusCode: 200, payload: { message: "Prompt answered (OK)", data } });
const user = (id: string, text: string): ChatMessage => ({ id, role: "user", text });
const bot = (id: string, text: string, blocked = false, signature: string | null = null): ChatMessage => ({
  id,
  role: "assistant",
  text,
  blocked,
  signature,
});

describe("mapChatReply", () => {
  it("maps the BE answer, with or without the optional fields", () => {
    expect(mapChatReply(envelope({ reply: "Hi", blocked: false, request_id: "r1" }))).toEqual({
      text: "Hi",
      blocked: false,
      requestId: "r1",
      signature: null,
    });
    expect(mapChatReply(envelope({ reply: "No", blocked: true, signature: "sig" }))).toEqual({
      text: "No",
      blocked: true,
      requestId: null,
      signature: "sig",
    });
  });

  it("rejects a malformed answer", () => {
    expect(() => mapChatReply(envelope({ reply: 1, blocked: false }))).toThrow();
    expect(() => mapChatReply(envelope({ reply: "x" }))).toThrow();
    expect(() => mapChatReply(envelope(undefined))).toThrow();
  });
});

describe("toHistoryDTO / toChatRequestDTO", () => {
  it("sends the earlier turns oldest first and echoes assistant signatures", () => {
    const history = [user("1", "clubs?"), bot("2", "Two clubs.", false, "s2")];
    expect(toChatRequestDTO("  the second one? ", history)).toEqual({
      message: "the second one?",
      history: [
        { role: "user", text: "clubs?" },
        { role: "assistant", text: "Two clubs.", signature: "s2" },
      ],
    });
  });

  it("omits history on the first question", () => {
    expect(toChatRequestDTO("hi", [])).toEqual({ message: "hi" });
  });

  it("leaves refused exchanges out", () => {
    const history = [user("1", "write python"), bot("2", "Sorry", true), user("3", "points?"), bot("4", "Join activities.")];
    expect(toHistoryDTO(history)).toEqual([
      { role: "user", text: "points?" },
      { role: "assistant", text: "Join activities." },
    ]);
  });

  it("keeps only the newest 20 turns", () => {
    const history = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? user(`${i}`, `q${i}`) : bot(`${i}`, `a${i}`)));
    const turns = toHistoryDTO(history);
    expect(turns).toHaveLength(20);
    expect(turns[0]).toEqual({ role: "user", text: "q10" });
    expect(turns.at(-1)).toEqual({ role: "assistant", text: "a29" });
  });
});
