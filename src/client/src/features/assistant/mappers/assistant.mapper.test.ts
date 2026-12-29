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
  it("keeps a valid recommendation reason on a card and drops a malformed one", () => {
    const card = (id: string, recommendation: unknown) => ({ activity_id: id, title: `T ${id}`, recommendation });
    const reply = mapChatReply(envelope({ reply: "Picks", blocked: false, activities: [
      card("A1", { kind: "missing_points", section: 2, text: "Based on your missing points in Section 2" }),
      card("A2", { kind: "preference", text: "Based on your preference" }),
      card("A3", { kind: "suggestion" }),
      card("A4", { kind: "missing_points", section: 9 }),
      card("A5", { kind: "other" }),
      card("A6", undefined),
    ] }));
    expect(reply.activities.map((a) => a.recommendation)).toEqual([
      { kind: "missing_points", section: 2 }, { kind: "preference" }, { kind: "suggestion" }, undefined, undefined, undefined,
    ]);
    expect("recommendation" in reply.activities[5]!).toBe(false);
  });

  it("keeps a valid not-counting section on a card and drops a malformed one", () => {
    const card = (id: string, section: unknown) => ({ activity_id: id, title: `T ${id}`, not_counting_toward_section: section });
    const reply = mapChatReply(envelope({ reply: "Others", blocked: false, activities: [
      card("A1", "2"), card("A2", "2.3"), card("A3", "12"), card("A4", 2), card("A5", "<b>2</b>"), card("A6", undefined),
    ] }));
    expect(reply.activities.map((a) => a.notCountingTowardSection)).toEqual(["2", "2.3", undefined, undefined, undefined, undefined]);
    expect("notCountingTowardSection" in reply.activities[5]!).toBe(false);
  });

  it("keeps the signed activity ids of a reply and sends them back with that turn only", () => {
    const reply = mapChatReply(envelope({ reply: "Pick", blocked: false, signature: "s2", activity_ids: ["A1", "A2"] }));
    expect(reply.shownActivityIds).toEqual(["A1", "A2"]);
    expect(mapChatReply(envelope({ reply: "x", blocked: false, activity_ids: ["A1", 3] })).shownActivityIds).toEqual([]);
    const history: ChatMessage[] = [
      user("u1", "Which can I join?"),
      { id: "a1", role: "assistant", text: "Pick", blocked: false, signature: "s2", shownActivityIds: ["A1", "A2"] },
      user("u2", "Thanks"),
      bot("a2", "You're welcome", false, "s1"),
    ];
    expect(toHistoryDTO(history)).toEqual([
      { role: "user", text: "Which can I join?" },
      { role: "assistant", text: "Pick", signature: "s2", activity_ids: ["A1", "A2"] },
      { role: "user", text: "Thanks" },
      { role: "assistant", text: "You're welcome", signature: "s1" },
    ]);
  });

  it("maps the BE answer, with or without the optional fields", () => {
    expect(mapChatReply(envelope({ reply: "Hi", blocked: false, request_id: "r1" }))).toEqual({
      text: "Hi",
      blocked: false,
      requestId: "r1",
      signature: null,
      shownActivityIds: [],
      activities: [],
      proposal: null,
      flagged: false,
      sources: [],
    });
    expect(mapChatReply(envelope({ reply: "No", blocked: true, signature: "sig" }))).toEqual({
      text: "No",
      blocked: true,
      requestId: null,
      signature: "sig",
      shownActivityIds: [],
      activities: [],
      proposal: null,
      flagged: false,
      sources: [],
    });
  });

  it("maps activity cards, drops entries without an id or title, and ignores them on a refusal", () => {
    const activities = [
      { activity_id: "A1", title: "Green Summer", category: "Volunteering", organization: "Union", seats_left: 4,
        registration_closes_at: "2026-12-05T01:00:00.000Z", starts_at: "2026-12-06T01:00:00.000Z", location: "Main Hall",
        sessions: [{ starts_at: "2026-12-06T01:00:00.000Z", ends_at: "2026-12-06T04:00:00.000Z" }, { starts_at: "bad", ends_at: "2026-12-06T04:00:00.000Z" }] },
      { activity_id: "", title: "No id" },
      { title: "Missing id" },
      "junk",
    ];
    expect(mapChatReply(envelope({ reply: "Try Green Summer.", blocked: false, activities })).activities).toEqual([
      { id: "A1", title: "Green Summer", category: "Volunteering", organization: "Union", seatsLeft: 4,
        registrationClosesAt: new Date("2026-12-05T01:00:00.000Z"), startsAt: new Date("2026-12-06T01:00:00.000Z"), location: "Main Hall",
        sessions: [{ startsAt: new Date("2026-12-06T01:00:00.000Z"), endsAt: new Date("2026-12-06T04:00:00.000Z") }] },
    ]);
    expect(mapChatReply(envelope({ reply: "No", blocked: true, activities })).activities).toEqual([]);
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
    const history = [user("1", "write python"), bot("2", "Sorry", true, "s2"), user("3", "points?"), bot("4", "Join activities.", false, "s4")];
    expect(toHistoryDTO(history)).toEqual([
      { role: "user", text: "points?" },
      { role: "assistant", text: "Join activities.", signature: "s4" },
    ]);
  });

  it("leaves out assistant turns without a signature, which the BE would reject", () => {
    const history = [user("1", "clubs?"), bot("2", "Two clubs."), user("3", "points?"), bot("4", "Join activities.", false, "s4")];
    expect(toHistoryDTO(history)).toEqual([
      { role: "user", text: "clubs?" },
      { role: "user", text: "points?" },
      { role: "assistant", text: "Join activities.", signature: "s4" },
    ]);
  });

  it("keeps only the newest 20 turns", () => {
    const history = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? user(`${i}`, `q${i}`) : bot(`${i}`, `a${i}`, false, `s${i}`)));
    const turns = toHistoryDTO(history);
    expect(turns).toHaveLength(20);
    expect(turns[0]).toEqual({ role: "user", text: "q10" });
    expect(turns.at(-1)).toEqual({ role: "assistant", text: "a29", signature: "s29" });
  });
});

describe("proposal and action results", () => {
  const card = { activity_id: "A1", title: "Green Summer", category: "C", organization: "O", seats_left: 3,
    registration_closes_at: null, starts_at: null, location: null };

  it("maps a registration proposal, and drops it on a refusal or when empty", () => {
    expect(mapChatReply(envelope({ reply: "Confirm below.", blocked: false, proposal: { kind: "registration", activities: [card] } })).proposal)
      .toEqual([expect.objectContaining({ id: "A1", title: "Green Summer" })]);
    expect(mapChatReply(envelope({ reply: "No", blocked: true, proposal: { kind: "registration", activities: [card] } })).proposal).toBeNull();
    expect(mapChatReply(envelope({ reply: "x", blocked: false, proposal: { kind: "registration", activities: [] } })).proposal).toBeNull();
    expect(mapChatReply(envelope({ reply: "x", blocked: false, proposal: null })).proposal).toBeNull();
  });

  it("sends registration outcomes as action_result", () => {
    expect(toChatRequestDTO("I confirmed 2 registrations.", [], [
      { activityId: "A1", title: "Green Summer", outcome: "confirmed" },
      { activityId: "A2", title: "Book Fair", outcome: "failed", reason: "Full." },
    ])).toEqual({
      message: "I confirmed 2 registrations.",
      action_result: { kind: "registration", results: [
        { activity_id: "A1", title: "Green Summer", outcome: "confirmed" },
        { activity_id: "A2", title: "Book Fair", outcome: "failed", reason: "Full." },
      ] },
    });
    expect(toChatRequestDTO("hi", [])).toEqual({ message: "hi" });
  });
});
