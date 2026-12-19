import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resetPreferences, updatePreferences } from "@/features/settings/store";
import { useReducedMotion } from "@/hooks/useReducedMotion";

afterEach(() => resetPreferences());

describe("useReducedMotion (FR-007)", () => {
  it("follows the Settings choice while the page is open", () => {
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => updatePreferences({ motion: "reduce" }));
    expect(result.current).toBe(true);
    act(() => updatePreferences({ motion: "system" }));
    expect(result.current).toBe(false);
  });
});
