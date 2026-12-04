import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allowedTransitions, canTransition, computeCancellationDeadline, publishReadiness, validateDraft, type Draft } from "@/mocks/utils/activity-rules";

// The same cases the server tests read (specs/007-activity-management/samples/rule-cases.json, D-021): the two copies of the rules cannot drift.
const fixtures = JSON.parse(readFileSync(path.resolve(process.cwd(), "../specs/007-activity-management/samples/rule-cases.json"), "utf8"));
const semesters = fixtures.semesters.map((s: { id: string; startsAt: string }) => ({ id: s.id, startsAt: s.startsAt }));

function build(patch: Record<string, unknown>): Draft {
  const merged: Record<string, unknown> = { ...fixtures.base, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === null && k !== "secondSemesterId") delete merged[k];
  return merged as Draft;
}
const summary = (errors: { field: string; code: string }[]) => errors.map((e) => `${e.field}:${e.code}`).sort();

describe("activity rules (client copy, shared fixtures)", () => {
  it("validateDraft follows every draftCase", () => {
    for (const c of fixtures.draftCases) {
      const got = summary(validateDraft(build(c.patch), semesters));
      expect(got, c.id).toEqual(c.expect.valid ? [] : summary(c.expect.errors));
    }
  });

  it("publishReadiness follows every publishCase", () => {
    for (const c of fixtures.publishCases) {
      const got = summary(publishReadiness(build(c.patch), semesters));
      expect(got, c.id).toEqual(c.expect.publishable ? [] : summary(c.expect.errors));
    }
  });

  it("transitions and the cancellation deadline follow the fixtures", () => {
    for (const c of fixtures.transitionCases) expect(canTransition(c.from, c.to), `${c.from} -> ${c.to}`).toBe(c.allowed);
    expect(allowedTransitions("completed")).toEqual([]);
    for (const c of fixtures.deadlineCases) {
      const got = computeCancellationDeadline(c.sessions);
      if (c.expect === null) expect(got, c.id).toBeNull();
      else expect(Date.parse(got as string), c.id).toBe(Date.parse(c.expect));
    }
  });
});
