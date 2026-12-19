import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(process.cwd(), "src");
const css = readFileSync(path.join(root, "app/globals.css"), "utf8").replace(/\r\n/g, "\n");
const rule = (selector: string) => {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
};

describe("settings style rules", () => {
  it("changes the root size for Small and Large only (FR-006)", () => {
    expect(rule('html[data-text-size="small"] {')).toContain("font-size: 93.75%");
    expect(rule('html[data-text-size="large"] {')).toContain("font-size: 112.5%");
  });

  it("sizes no text in pixels, so Text size reaches all of it (D-021)", () => {
    const offenders = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
      .filter((file) => /text-\[\d+px\]/.test(readFileSync(path.join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("defines every theme the settings offer", () => {
    for (const theme of ["dark", "blossom", "mint"]) expect(rule(`:root[data-theme="${theme}"] {`)).toContain("--color-primary:");
  });

  it("tightens table cells only in compact density (FR-008)", () => {
    expect(rule(':root[data-density="compact"] table :where(th, td) {')).toContain("padding-block: 0.5rem");
    expect(rule(':root[data-density="compact"] table.text-sm :where(th, td) {')).toContain("padding-block: 0.25rem");
  });

  it("reduces motion for the user's own choice as well as the system's (FR-007)", () => {
    expect(rule(':root[data-motion="reduce"],')).toContain("animation-duration: 0.01ms !important");
    expect(css).toContain('&:where([data-motion="reduce"] *)');
  });
});
