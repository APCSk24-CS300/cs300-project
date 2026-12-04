import { describe, expect, it } from "vitest";
import { formatSemesterName } from "./semester";

describe("formatSemesterName", () => {
  it("formats current and legacy database semester names", () => {
    expect(formatSemesterName("1/2026")).toBe("Semester 1 / 2026");
    expect(formatSemesterName(" 3 / 2027 ")).toBe("Semester 3 / 2027");
    expect(formatSemesterName("12026")).toBe("Semester 1 / 2026");
    expect(formatSemesterName("Semester 2, 2026-2027")).toBe("Semester 2 / 2026");
  });

  it("leaves non-code names and IDs unchanged", () => {
    expect(formatSemesterName("Current semester")).toBe("Current semester");
    expect(formatSemesterName("20261")).toBe("20261");
  });
});
