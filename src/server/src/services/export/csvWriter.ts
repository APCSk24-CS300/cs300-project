// CSV files for report export and the import template (UC-20 A6, UC-18 A11): UTF-8 with a byte order mark so spreadsheets
// open Vietnamese text correctly, CRLF line endings, English header names, and no cell that a spreadsheet could run as a formula.

export const BOM = '\uFEFF';

/** One cell: numbers and booleans as plain text, dates as ISO 8601, text quoted when needed and made safe against formulas. */
export function csvCell(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	let text = value instanceof Date ? value.toISOString() : String(value);
	// A cell that starts with = + - @ (or a control character) would be read as a formula; a leading apostrophe makes it text.
	if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The whole file as bytes: BOM, header, rows, and an optional final TOTAL row. */
export function toCsv(headers: string[], rows: unknown[][], total?: unknown[]): Buffer {
	const lines = [headers, ...rows, ...(total ? [total] : [])].map(r => r.map(csvCell).join(','));
	return Buffer.from(BOM + lines.join('\r\n') + '\r\n', 'utf8');
}
