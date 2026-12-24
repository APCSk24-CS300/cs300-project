import { describe, expect, it } from "vitest";
import { ApiError } from "@/libs/api-client";
import { limitOf, mapChatReply, mapChatSources, mapQuota } from "@/features/assistant/mappers/assistant.mapper";

const envelope = (data: unknown) => ({ success: true, statusCode: 200, payload: { message: "OK", data } });
const tooMany = (data: unknown) => new ApiError({ status: 429, code: "UNKNOWN", body: { success: false, payload: { message: "x", data } } });

describe("mapChatSources (FR-034)", () => {
  it("keeps well-formed policy and handbook sources, drops duplicates, and stops at 6", () => {
    const policy = (section: string) => ({ kind: "policy", policy_key: "p1", section_key: section, label: `Training policy, section ${section}` });
    const sources = mapChatSources([
      policy("1.1"), policy("1.1"), { kind: "handbook", ref: "stsv#ch2", label: "Student handbook: Chapter 2" },
      { kind: "handbook", ref: "", label: "x" }, { kind: "other" }, "junk",
      policy("1.2"), policy("1.3"), policy("1.4"), policy("1.5"), policy("1.6"),
    ]);
    expect(sources).toHaveLength(6);
    expect(sources[0]).toEqual({ kind: "policy", sectionKey: "1.1", label: "Training policy, section 1.1" });
    expect(sources[1]).toEqual({ kind: "handbook", ref: "stsv#ch2", label: "Student handbook: Chapter 2" });
    expect(mapChatSources(undefined)).toEqual([]);
  });

  it("drops sources from a blocked reply", () => {
    const reply = mapChatReply(envelope({ reply: "No.", blocked: true, flagged: true, sources: [{ kind: "policy", policy_key: "p", section_key: "1", label: "x" }] }));
    expect(reply).toMatchObject({ blocked: true, flagged: true, sources: [] });
  });
});

describe("mapQuota (FR-018)", () => {
  it("maps both bars and the pause", () => {
    const quota = mapQuota(envelope({
      "5h": { used: 12, limit: 40, resets_at: "2026-12-21T05:00:00.000Z" },
      week: { used: 50, limit: 200, resets_at: "2026-12-27T17:00:00.000Z" },
      paused_until: null,
      enabled: true,
    }));
    expect(quota.fiveHour).toEqual({ used: 12, limit: 40, resetsAt: new Date("2026-12-21T05:00:00.000Z") });
    expect(quota.week.limit).toBe(200);
    expect(quota.pausedUntil).toBeNull();
    expect(quota.enabled).toBe(true);
  });

  it("rejects a response without both bars", () => {
    expect(() => mapQuota(envelope({ "5h": { used: 1, limit: 2 } }))).toThrow();
  });
});

describe("limitOf (FR-017, FR-020)", () => {
  it("reads a pause and a full bar from a 429 body", () => {
    expect(limitOf(tooMany({ reason: "paused", resumes_at: "2026-12-22T09:00:00.000Z" }))).toEqual({ kind: "paused", resumesAt: new Date("2026-12-22T09:00:00.000Z") });
    expect(limitOf(tooMany({ reason: "paused", resumes_at: null }))).toEqual({ kind: "paused", resumesAt: null });
    expect(limitOf(tooMany({ reason: "quota", bar: "week", limit: 200, used: 200, resets_at: "2026-12-27T17:00:00.000Z" }))).toEqual({
      kind: "quota", bar: "week", resetsAt: new Date("2026-12-27T17:00:00.000Z"),
    });
  });

  it("is null for other errors, such as the per-minute limit", () => {
    expect(limitOf(tooMany(null))).toBeNull();
    expect(limitOf(new ApiError({ status: 503, code: "UNKNOWN" }))).toBeNull();
    expect(limitOf(new Error("x"))).toBeNull();
  });
});
