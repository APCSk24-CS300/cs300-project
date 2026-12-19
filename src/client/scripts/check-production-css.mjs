import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const staticDirectory = path.resolve(".next/static");
async function stylesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const contents = await Promise.all(entries.map((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? stylesIn(file) : entry.name.endsWith(".css") ? readFile(file, "utf8") : "";
  }));
  return contents.join("\n");
}

const css = await stylesIn(staticDirectory);
// A successful Next.js build alone does not prove Tailwind processed globals.css.
assert(css.length > 0, "Production build emitted no CSS");
assert(!/@theme\s*(?:inline\s*)?\{/.test(css), "Tailwind @theme directives were not compiled");
for (const utility of ["flex", "grid", "min-h-screen", "bg-primary", "text-heading", "rounded-lg"]) {
  assert(css.includes(`.${utility}{`) || css.includes(`.${utility} {`), `Missing production Tailwind utility: ${utility}`);
}
console.log("Production CSS contains compiled Tailwind layout and theme utilities.");
