/**
 * A small CSV reader for the mock import (the mock accepts CSV only, spec FR-035 exception): comma separated, double quotes
 * for cells that contain commas or quotes, a BOM and blank lines ignored. Returns rows of text, or null when a quote is
 * left open or the rows do not all have the same number of cells.
 */
export function parseCsv(text: string): string[][] | null {
  const input = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) return null;
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  const width = rows[0]?.length ?? 0;
  return rows.every((r) => r.length === width) ? rows : null;
}
