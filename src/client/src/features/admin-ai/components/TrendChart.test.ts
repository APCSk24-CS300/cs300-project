import { describe, expect, it } from "vitest";
import { fillDays } from "@/features/admin-ai/components/TrendChart";

describe("fillDays", () => {
  const today = new Date("2026-12-23T08:00:00Z");

  it("always returns the last 30 days ending today, with zero for days without requests", () => {
    const days = fillDays([{ key: "2026-12-22", requests: 15, costUsd: 0, blocked: 0 }], 30, today);
    expect(days).toHaveLength(30);
    expect(days[0]!.key).toBe("2026-11-24");
    expect(days.at(-1)!.key).toBe("2026-12-23");
    expect(days.filter((d) => d.requests > 0)).toEqual([{ key: "2026-12-22", requests: 15, costUsd: 0, blocked: 0 }]);
  });

  it("ends at the newest point when it is later than today", () => {
    const days = fillDays([{ key: "2026-12-25", requests: 1, costUsd: 0, blocked: 0 }], 30, today);
    expect(days.at(-1)!.key).toBe("2026-12-25");
  });
});
