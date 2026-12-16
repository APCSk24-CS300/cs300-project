import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import { buildGuides } from "@/features/landing/config/guides";

describe("buildGuides", () => {
  it("links every landing guide to its public help page", () => {
    expect(buildGuides(en.landing)).toEqual([
      expect.objectContaining({ id: "getting-started", href: "/help/getting-started", available: true }),
      expect.objectContaining({ id: "activities", href: "/help/activities", available: true }),
      expect.objectContaining({ id: "training-score", href: "/help/training-score", available: true }),
      expect.objectContaining({ id: "faq", href: "/help/faq", available: true }),
    ]);
  });
});
