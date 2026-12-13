import { describe, expect, it } from "vitest";
import { COLLAPSE_SLACK, COLLAPSED_HEIGHT, collapseLimit, collapseState } from "./collapse";

describe("description collapse", () => {
  it("never cuts short or unmeasured content", () => {
    expect(collapseState(0, 560, false)).toEqual({ clamped: false, showToggle: false });
    expect(collapseState(300, 560, false)).toEqual({ clamped: false, showToggle: false });
    // A line or two over the limit is shown whole.
    expect(collapseState(560 + COLLAPSE_SLACK, 560, false)).toEqual({ clamped: false, showToggle: false });
  });

  it("cuts content that really overflows, and keeps the toggle once expanded", () => {
    expect(collapseState(1200, 560, false)).toEqual({ clamped: true, showToggle: true });
    expect(collapseState(1200, 560, true)).toEqual({ clamped: false, showToggle: true });
  });

  it("uses the desktop height for a wide text column and the phone height for a narrow one", () => {
    expect(collapseLimit(700)).toBe(COLLAPSED_HEIGHT.wide);
    expect(collapseLimit(320)).toBe(COLLAPSED_HEIGHT.narrow);
    expect(collapseState(400, collapseLimit(320), false).clamped).toBe(true);
    expect(collapseState(400, collapseLimit(700), false).clamped).toBe(false);
  });
});
