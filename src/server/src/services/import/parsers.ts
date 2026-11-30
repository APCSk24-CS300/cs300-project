import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';

export interface ParseLimits {
	maxBytes: number,
	maxRows: number,
	maxColumns: number
}

export const DEFAULT_COLUMN_LIMIT = 20;

/** Rows of the first sheet or file: lowercase trimmed header names mapped to trimmed text values. */
export type ParsedRecord = Record<string, string>;

export type ParseResult =
	| { kind: 'ok', headers: string[], records: ParsedRecord[] }
	| { kind: 'unsupported', message: string };

const XLSX_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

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
	if (body.length > limits.maxRows) return { kind: 'unsupported', message: `The file has more than ${limits.maxRows} rows` };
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
	if (buffer.length > limits.maxBytes) return { kind: 'unsupported', message: 'The file is too large' };

	if (lower.endsWith('.xlsx')) {
		if (!buffer.subarray(0, 4).equals(XLSX_SIGNATURE)) return { kind: 'unsupported', message: 'The file is not a valid .xlsx workbook' };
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
