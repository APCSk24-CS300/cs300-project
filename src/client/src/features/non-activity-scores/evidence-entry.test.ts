import { describe, expect, it } from "vitest";
import { toInput, validProofReference, type Entry } from "./evidence-entry";
import type { EvidenceGroup, ProofBinding } from "./non-activity-score-api";

const ruleKey = "5.2.other-prize";
const group = { groupKey: "5.2", occurrenceKind: "activity", rules: [{ ruleKey, proofFacts: [] }] } as unknown as EvidenceGroup;
const binding = { packageDigest: "a".repeat(64), lane: "reviewed_activity", populationRef: "school-wide" } as ProofBinding;
const entry: Entry = { studentNumber: "S1", groupKey: "5.2", choice: "rule:" + ruleKey,
  sourceReference: "award-evidence", sourceRevision: "1", proofOccurrence: "event", reason: "Reviewed",
  action: "record", points: "", status: "" };

describe("structured manager proof entry", () => {
  it("sends reviewed second prize and university level for server valuation", () => {
    const prize = { ...group, occurrenceKind: "prize", rules: [{ ...group.rules[0], proofFacts: [
      { id: "competition.prizeLevel", type: "enum", values: ["second"] },
      { id: "event.organizingLevel", type: "enum", values: ["university"] },
    ] }] } satisfies EvidenceGroup;
    const value = toInput({ ...entry, achievement: "award-2", eligible: "true",
      facts: { "competition.prizeLevel": "second", "event.organizingLevel": "university" } }, prize, binding, "event");
    expect(value?.policyProof).toMatchObject({
      achievementRef: "award-2", eligible: true, unit: { occurrenceKind: "prize", occurrenceRef: "event" },
      facts: { "competition.prizeLevel": { status: "verified", value: "second" },
        "event.organizingLevel": { status: "verified", value: "university" } },
    });
    expect(value).not.toHaveProperty("value");
  });

  it("requires a real nonblank achievement reference for 5.2 before preview", () => {
    for (const achievement of [undefined, "  ", "x".repeat(201), "x\u0000y"]) {
      expect(toInput({ ...entry, achievement }, group, binding, "event")).toBeUndefined();
    }
    const value = toInput({ ...entry, achievement: " award-2 " }, group, binding, "event");
    expect(value?.policyProof?.achievementRef).toBe("award-2");
    expect(value?.policyProof?.eligible).toBeNull();
  });
  it("preserves unknown eligibility and revoke, and validates source references", () => {
    expect(toInput({ ...entry, achievement: "award-2", sourceRevision: "x".repeat(201) }, group, binding, "event")).toBeUndefined();
    const value = toInput({ ...entry, action: "revoke", recordId: "record-1", expectedRevision: 1 }, group, binding, "event");
    expect(value?.action).toBe("revoke");
    expect(value?.policyProof).toBeUndefined();
    expect(validProofReference("a".repeat(200))).toBe(true);
    expect(validProofReference("a\u200Bb")).toBe(false);
  });
  it("does not carry an old achievement into semester-scoped proof", () => {
    const semesterGroup = { groupKey: "2.2", rules: [{ ruleKey: "2.2.fixture", proofFacts: [] }] } as unknown as EvidenceGroup;
    const value = toInput({ ...entry, groupKey: "2.2", achievement: "old-award" }, semesterGroup, binding);
    expect(value?.policyProof?.unit).toEqual({ kind: "semester" });
    expect(value?.policyProof?.achievementRef).toBeUndefined();
  });
});
