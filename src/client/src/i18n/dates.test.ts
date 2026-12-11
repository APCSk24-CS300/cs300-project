import { describe, expect, it } from "vitest";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { formatDateTime, formatSpan } from "@/features/registrations/mappers/registration.format";
import { formatActivityTime } from "@/libs/format";

const START = new Date("2026-12-05T08:00:00Z");
const END = new Date("2026-12-05T10:30:00Z");

/** FR-010: month names follow the language; numeric dates stay dd/MM/yyyy, 24-hour, Vietnam time. */
describe("dates in both languages", () => {
  it("writes month names in the interface language", () => {
    expect(vnDateTime(START.toISOString(), "en")).toBe("5 Dec 2026, 15:00");
    expect(vnDateTime(START.toISOString(), "vi")).toBe("15:00 5 thg 12, 2026");
  });

  it("keeps numeric dates day-first with a 24-hour clock", () => {
    expect(formatDateTime(START, "en")).toBe("05/12/2026, 15:00");
    expect(formatDateTime(START, "vi")).toBe("15:00 05/12/2026");
  });

  it("writes a time span the same way in both languages", () => {
    expect(formatActivityTime(START, END)).toBe("05/12/2026, 15:00 - 17:30");
    expect(formatActivityTime(START, END, { locale: "vi" })).toBe("05/12/2026, 15:00 - 17:30");
  });

  it("says an invalid date in the caller's words", () => {
    const invalid = new Date("invalid");
    expect(formatActivityTime(invalid, END, { locale: "en", invalid: "Invalid date" })).toBe("Invalid date");
    expect(formatActivityTime(invalid, END, { locale: "vi", invalid: "Ngày không hợp lệ" })).toBe("Ngày không hợp lệ");
    expect(formatSpan(invalid, END)).toContain("common.invalidDate");
  });
});
