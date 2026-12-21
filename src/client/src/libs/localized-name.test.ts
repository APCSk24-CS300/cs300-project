import { describe, expect, it } from "vitest";
import { localizedName } from "@/libs/localized-name";

describe("localizedName", () => {
  const both = { vi: "Cơ sở Linh Trung", en: "Linh Trung Campus" };

  it("uses the preferred locale", () => {
    expect(localizedName(both, "en", "LT")).toBe("Linh Trung Campus");
    expect(localizedName(both, "vi", "LT")).toBe("Cơ sở Linh Trung");
  });

  it("falls back vi → en → code → legacy name", () => {
    expect(localizedName({ vi: "", en: "Only English" }, "vi", "X")).toBe("Only English");
    expect(localizedName({ vi: "Chỉ tiếng Việt", en: null }, "en", "X")).toBe("Chỉ tiếng Việt");
    expect(localizedName({ vi: " ", en: undefined }, "vi", "CODE", "Legacy")).toBe("CODE");
    expect(localizedName({}, "en", null, "Legacy")).toBe("Legacy");
    expect(localizedName({}, "en")).toBe("");
  });

  it("treats an unsupported locale as vi, so another locale can be added without touching callers", () => {
    expect(localizedName(both, "fr", "LT")).toBe("Cơ sở Linh Trung");
  });
});
