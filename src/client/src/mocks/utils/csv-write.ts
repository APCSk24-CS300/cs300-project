/**
 * CSV writing for the mock export (spec 007, UC-20 A6): a client copy of `src/server/src/services/export/csvWriter.ts`, kept equal by the same
 * test vectors. UTF-8 with a byte order mark, CRLF, quoting where needed, and a leading apostrophe on a text cell that starts with = + - or @.
 */
const BOM = "﻿";

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The whole file as bytes: BOM, header, rows and an optional final TOTAL row. */
export function toCsv(headers: string[], rows: unknown[][], total?: unknown[]): Uint8Array {
  const lines = [headers, ...rows, ...(total ? [total] : [])].map((r) => r.map(csvCell).join(","));
  return new TextEncoder().encode(BOM + lines.join("\r\n") + "\r\n");
}
