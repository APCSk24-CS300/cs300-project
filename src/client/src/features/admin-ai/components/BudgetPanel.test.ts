import { describe, expect, it } from "vitest";
import { budgetTone, forecastMonthEnd } from "@/features/admin-ai/components/BudgetPanel";

describe("forecastMonthEnd", () => {
  it("keeps this month's daily rate until the month ends (UTC)", () => {
    expect(forecastMonthEnd(1, new Date("2026-12-10T12:00:00Z"))).toBeCloseTo(3.1);
    expect(forecastMonthEnd(2.8, new Date("2026-02-28T00:00:00Z"))).toBeCloseTo(2.8);
  });
});

describe("budgetTone", () => {
  it("turns gold from 75 % and red from 90 %", () => {
    expect(budgetTone(0)).toBe("ok");
    expect(budgetTone(74.9)).toBe("ok");
    expect(budgetTone(75)).toBe("warn");
    expect(budgetTone(89.9)).toBe("warn");
    expect(budgetTone(90)).toBe("danger");
    expect(budgetTone(130)).toBe("danger");
  });
});
