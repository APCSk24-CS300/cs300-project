import { describe, expect, it } from "vitest";

// Rich content is rendered as React elements only (spec 007 D-048): no file of the client may set raw HTML.
describe("no raw HTML", () => {
  it("no source file under src uses dangerouslySetInnerHTML", () => {
    const sources = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/types/openapi.gen.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const offenders = Object.entries(sources).filter(([, text]) => /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML/.test(text)).map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
