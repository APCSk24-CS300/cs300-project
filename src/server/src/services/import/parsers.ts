import { inflateRawSync } from 'node:zlib';
import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';

export interface ParseLimits {
	maxBytes: number,
	maxRows: number,
	maxColumns: number,
	maxExpandedBytes?: number
}

export const DEFAULT_COLUMN_LIMIT = 20;

/** Rows of the first sheet or file: lowercase trimmed header names mapped to trimmed text values. */
export type ParsedRecord = Record<string, string>;

export type ParseResult =
	| { kind: 'ok', headers: string[], records: ParsedRecord[] }
	| { kind: 'unsupported', message: string, limit?: 'rows' | 'bytes' };

const XLSX_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

// Verify XLSX entry bounds and actual expansion before the shared reader opens the workbook.
function boundedWorkbook(buffer: Buffer, maxBytes: number): boolean {
	const min = Math.max(0, buffer.length - 65_557);
	for (let end = buffer.length - 22; end >= min; end--) {
		if (buffer.readUInt32LE(end) !== 0x06054b50 || end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length) continue;
		const entries = buffer.readUInt16LE(end + 10);
		let offset = buffer.readUInt32LE(end + 16);
		const centralEnd = offset + buffer.readUInt32LE(end + 12);
		if (centralEnd !== end || entries > 256 || buffer.readUInt32LE(end + 4) !== 0) return false;
		let expanded = 0;
		const ranges: [number, number][] = [];
		for (let i = 0; i < entries; i++) {
			if (offset + 46 > centralEnd || buffer.readUInt32LE(offset) !== 0x02014b50) return false;
			const flags = buffer.readUInt16LE(offset + 8);
			const method = buffer.readUInt16LE(offset + 10);
			const crc = buffer.readUInt32LE(offset + 16);
			const compressed = buffer.readUInt32LE(offset + 20);
			const size = buffer.readUInt32LE(offset + 24);
			const local = buffer.readUInt32LE(offset + 42);
			expanded += size;
			if (expanded > maxBytes || (flags & 1) || local + 30 > centralEnd || buffer.readUInt32LE(local) !== 0x04034b50) return false;
			if (buffer.readUInt16LE(local + 6) !== flags || buffer.readUInt16LE(local + 8) !== method) return false;
			const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
			let dataEnd = dataStart + compressed;
			if (dataEnd > buffer.readUInt32LE(end + 16)) return false;
			try {
				const data = buffer.subarray(dataStart, dataEnd);
				if (method === 0 ? data.length !== size
					: method !== 8 || inflateRawSync(data, { maxOutputLength: size + 1 }).length !== size) return false;
			} catch {
				return false;
			}
			if (flags & 8) {
				if (dataEnd + 4 <= end && buffer.readUInt32LE(dataEnd) === 0x08074b50) dataEnd += 4;
				if (dataEnd + 12 > end || buffer.readUInt32LE(dataEnd) !== crc ||
					buffer.readUInt32LE(dataEnd + 4) !== compressed || buffer.readUInt32LE(dataEnd + 8) !== size) return false;
				dataEnd += 12;
			} else if (buffer.readUInt32LE(local + 18) !== compressed || buffer.readUInt32LE(local + 22) !== size) return false;
			ranges.push([local, dataEnd]);
			offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
		}
		let previousEnd = 0;
		for (const [start, endOfEntry] of ranges.sort(([a], [b]) => a - b)) {
			if (start !== previousEnd) return false;
			previousEnd = endOfEntry;
		}
		return offset === centralEnd && previousEnd === buffer.readUInt32LE(end + 16);
	}
	return false;
}

const cellText = (value: unknown): string => {
	if (value === null || value === undefined) return '';
	if (value instanceof Date) return value.toISOString();
	return String(value).trim();
};

function toRecords(table: string[][], limits: ParseLimits): ParseResult {
	if (table.length === 0) return { kind: 'unsupported', message: 'The file is empty' };
	const headers = table[0].map(h => h.trim().toLowerCase());
	if (headers.length === 0 || headers.every(h => h === '')) return { kind: 'unsupported', message: 'The first row must contain the column names' };
	if (headers.length > limits.maxColumns) return { kind: 'unsupported', message: `The file has more than ${limits.maxColumns} columns` };
	const body = table.slice(1).filter(row => row.some(cell => cell !== ''));
	if (body.length > limits.maxRows) return { kind: 'unsupported', message: `The file has more than ${limits.maxRows} rows`, limit: 'rows' };
	return {
		kind: 'ok',
		headers,
		records: body.map(row => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])))
	};
}

/**
 * Reads a CSV or XLSX upload into records (first sheet only). Rejects, never guesses: wrong extension, extension and
 * content that disagree, binary content in a CSV, over the size, row or column limits, or a file that cannot be read.
 * Spreadsheet formulas are read as their stored values only; nothing is evaluated.
 *
 * @example <caption>Usage</caption>
 * const result = await parseUpload('users.csv', buffer, { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 });
 */
export async function parseUpload(fileName: string, buffer: Buffer, limits: ParseLimits): Promise<ParseResult> {
	const lower = fileName.trim().toLowerCase();
	if (buffer.length === 0) return { kind: 'unsupported', message: 'The file is empty' };
	if (buffer.length > limits.maxBytes) return { kind: 'unsupported', message: 'The file is too large', limit: 'bytes' };

	if (lower.endsWith('.xlsx')) {
		if (!buffer.subarray(0, 4).equals(XLSX_SIGNATURE)) return { kind: 'unsupported', message: 'The file is not a valid .xlsx workbook' };
		if (limits.maxExpandedBytes !== undefined && !boundedWorkbook(buffer, limits.maxExpandedBytes)) {
			return { kind: 'unsupported', message: 'The workbook is invalid or exceeds the expanded size limit' };
		}
		try {
			const sheet = await readSheet(buffer);
			return toRecords(sheet.map(row => row.map(cellText)), limits);
		} catch {
			return { kind: 'unsupported', message: 'The workbook could not be read' };
		}
	}

	if (lower.endsWith('.csv')) {
		if (buffer.subarray(0, 1024).includes(0)) return { kind: 'unsupported', message: 'The file is not a text CSV file' };
		try {
			const table = parse(buffer, { bom: true, skip_empty_lines: true, relax_column_count: false, trim: true }) as string[][];
			return toRecords(table.map(row => row.map(cellText)), limits);
		} catch {
			return { kind: 'unsupported', message: 'The CSV file could not be read' };
		}
	}

	return { kind: 'unsupported', message: 'Upload a .csv or .xlsx file' };
}
