import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY, parsePreferences } from "./preferences";
import { applyPreferences } from "./store";
import { setSystemTheme } from "./test-utils";

const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const script = read("public/settings-boot.js");

const NAMES = ["data-theme", "data-text-size", "data-motion", "data-density"];
const attributes = () => Object.fromEntries(NAMES.map((n) => [n, document.documentElement.getAttribute(n)]));
const clear = () => NAMES.forEach((n) => document.documentElement.removeAttribute(n));
const run = () => new Function(script)();

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  clear();
});

describe("before-paint script (FR-014, FR-015)", () => {
  const stored = [
    null,
    "garbage",
    "null",
    "[]",
    '{"theme":"dark"}',
    '{"theme":"blossom"}',
    '{"theme":"mint","density":"compact"}',
    '{"theme":"light","textSize":"large","motion":"reduce","density":"compact"}',
    '{"theme":"neon","textSize":"small","motion":false}',
  ];

  it.each(stored.flatMap((raw) => [[raw, "light"] as const, [raw, "dark"] as const]))(
    "sets the same attributes as the app for %j on a %s system",
    (raw, system) => {
      setSystemTheme(system);
      if (raw !== null) window.localStorage.setItem(STORAGE_KEY, raw);
      applyPreferences(parsePreferences(raw));
      const expected = attributes();
      clear();
      run();
      expect(attributes()).toEqual(expected);
    },
  );

  it("shows the stored dark theme on a light system", () => {
    setSystemTheme("light");
    window.localStorage.setItem(STORAGE_KEY, '{"theme":"dark"}');
    run();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("still follows the system when storage is blocked", () => {
    setSystemTheme("dark");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(run).not.toThrow();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("stays small", () => {
    expect(new TextEncoder().encode(script).length).toBeLessThan(2048);
  });

  it("is a blocking script in <head> of the root layout, before the body", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).toMatch(/<head>[\s\S]*<script src="\/settings-boot\.js" \/>\s*<\/head>\s*<body/);
    expect(layout).toContain("suppressHydrationWarning");
  });
});
