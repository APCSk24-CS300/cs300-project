import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULTS, STORAGE_KEY, parsePreferences } from "./preferences";
import { applyPreferences, getPreferences, isStorageWorking, resetPreferences, subscribePreferences, updatePreferences } from "./store";
import { setSystemTheme } from "./test-utils";

const root = () => document.documentElement;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetPreferences();
  window.localStorage.clear();
});

describe("parsePreferences (FR-012, FR-015)", () => {
  it.each([null, "", "not json", "null", "42", '"dark"', "[]"])("falls back to the defaults for %j", (raw) => {
    expect(parsePreferences(raw)).toEqual(DEFAULTS);
  });

  it("keeps valid fields and replaces the others one by one", () => {
    const raw = JSON.stringify({ theme: "dark", textSize: "huge", motion: 1, density: "compact", extra: true });
    expect(parsePreferences(raw)).toEqual({ ...DEFAULTS, theme: "dark", density: "compact" });
  });
});

describe("preference store", () => {
  it("stores a change under one key and applies it to <html> at once (FR-011, FR-013)", () => {
    updatePreferences({ theme: "dark", textSize: "large", motion: "reduce", density: "compact" });
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ theme: "dark", textSize: "large" });
    expect(root().dataset).toMatchObject({ theme: "dark", textSize: "large", motion: "reduce", density: "compact" });
  });

  it("leaves no attribute but the theme at the defaults", () => {
    updatePreferences({ textSize: "small" });
    updatePreferences({ textSize: "default" });
    expect(root().hasAttribute("data-text-size")).toBe(false);
    expect(root().hasAttribute("data-motion")).toBe(false);
    expect(root().hasAttribute("data-density")).toBe(false);
    expect(root().dataset.theme).toBe("light");
  });

  it("restores the defaults by removing only its own record (FR-020)", () => {
    window.localStorage.setItem("other", "kept");
    updatePreferences({ theme: "dark" });
    resetPreferences();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem("other")).toBe("kept");
    expect(getPreferences()).toEqual(DEFAULTS);
  });

  it("keeps choices for the visit and reports it when storage refuses them (FR-016)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    updatePreferences({ theme: "dark" });
    expect(getPreferences().theme).toBe("dark");
    expect(root().dataset.theme).toBe("dark");
    expect(isStorageWorking()).toBe(false);
  });

  it("follows another tab (FR-017)", () => {
    const listener = vi.fn();
    const stop = subscribePreferences(listener);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: "dark" }));
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    expect(listener).toHaveBeenCalled();
    expect(root().dataset.theme).toBe("dark");
    stop();
  });

  it("follows the operating system only while the theme is System (FR-005)", () => {
    const system = setSystemTheme("light");
    const stop = subscribePreferences(() => {});
    applyPreferences();
    system.change("dark");
    expect(root().dataset.theme).toBe("dark");
    updatePreferences({ theme: "light" });
    system.change("dark");
    expect(root().dataset.theme).toBe("light");
    stop();
  });
});
