import { parseCsv } from "@/mocks/utils/csv";

type Parsed = { source: "csv" | "xlsx"; studentNumbers: string[] };
type Rejected = { status: number; code: string };

export function boundedMockWorkbook(bytes: ArrayBuffer) {
  const zip = new DataView(bytes);
  for (let end = zip.byteLength - 22; end >= Math.max(0, zip.byteLength - 65_557); end--) {
    if (zip.getUint32(end, true) !== 0x06054b50 || end + 22 + zip.getUint16(end + 20, true) !== zip.byteLength) continue;
    const entries = zip.getUint16(end + 10, true);
    if (entries > 256) return false;
    let offset = zip.getUint32(end + 16, true);
    let expanded = 0;
    for (let entry = 0; entry < entries; entry++) {
      if (offset + 46 > end || zip.getUint32(offset, true) !== 0x02014b50) return false;
      expanded += zip.getUint32(offset + 24, true);
      if (expanded > 16 * 1024 * 1024) return false;
      offset += 46 + zip.getUint16(offset + 28, true) + zip.getUint16(offset + 30, true) + zip.getUint16(offset + 32, true);
    }
    return offset === end;
  }
  return false;
}

export async function parseMockAttendanceFile(request: Request): Promise<Parsed | Rejected> {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string" || [...form.keys()].length !== 1) {
    return { status: 400, code: "VALIDATION_FAILED" };
  }
  if (file.size > 2 * 1024 * 1024) return { status: 413, code: "FILE_TOO_LARGE" };
  const ext = file.name.trim().toLowerCase().split(".").at(-1);
  const unreadable = { status: 400, code: "UNSUPPORTED_FILE" };
  if (!file.size || (ext !== "csv" && ext !== "xlsx")) return unreadable;
  let table: string[][] | null;
  try {
    if (ext === "csv") {
      const text = await file.text();
      table = text.slice(0, 1024).includes("\0") ? null : parseCsv(text);
    } else {
      const bytes = await file.arrayBuffer();
      if (!boundedMockWorkbook(bytes)) return unreadable;
      const { readSheet } = await import("read-excel-file/universal");
      const cells = await readSheet(new Uint8Array(bytes));
      table = cells.map(row => row.map(value => value === null ? "" : String(value).trim()));
    }
  } catch {
    return unreadable;
  }
  if (!table?.length) return unreadable;
  const [header, ...body] = table;
  const rows = body.filter(row => row.some(Boolean));
  if (header.length !== 1 || header[0]?.toLowerCase() !== "studentnumber" || !rows.length) {
    return { status: 400, code: "VALIDATION_FAILED" };
  }
  if (rows.length > 5000) return { status: 422, code: "VALIDATION_FAILED" };
  return { source: ext, studentNumbers: rows.map(([studentNumber]) => studentNumber) };
}
