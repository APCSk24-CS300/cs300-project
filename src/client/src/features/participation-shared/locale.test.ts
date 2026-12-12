import { describe, expect, it } from "vitest";
import { participationInstant, participationLocale } from "./locale";

describe("Function 7 locale fallback", () => {
  it("uses Vietnamese by default and accepts supported English language tags", () => {
    expect(participationLocale()).toBe("vi");
    expect(participationLocale("fr-FR")).toBe("vi");
    expect(participationLocale("vi-VN")).toBe("vi");
    expect(participationLocale("EN-GB")).toBe("en");
  });

  it("renders the same instant in Vietnam time with each language's date format", () => {
    const instant = "2026-12-06T20:15:00.000Z";
    expect(participationInstant(instant, "en")).toMatch(/7 Dec 2026.*03:15/);
    expect(participationInstant(instant, "vi")).toMatch(/03:15.*7 thg 12, 2026/);
    expect(participationInstant(null, "vi")).toBe("—");
  });
});
