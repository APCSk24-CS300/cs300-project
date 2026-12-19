import { describe, expect, it } from "vitest";
import { formatQuarterName } from "./semester";

describe("formatQuarterName", () => {
  it("maps month and compact quarter codes to calendar quarter labels", () => {
    expect(formatQuarterName("1/2026")).toBe("Q1/2026");
    expect(formatQuarterName(" 3 / 2027 ")).toBe("Q1/2027");
    expect(formatQuarterName("12026")).toBe("Q1/2026");
    expect(formatQuarterName("Semester 5, 2026-2027")).toBe("Q2/2026");
    expect(formatQuarterName("12/2026")).toBe("Q4/2026");
    expect(formatQuarterName("Q32026")).toBe("Q3/2026");
  });

  it("leaves non-code names and IDs unchanged", () => {
    expect(formatQuarterName("Current semester")).toBe("Current semester");
    expect(formatQuarterName("20261")).toBe("20261");
  });
});
