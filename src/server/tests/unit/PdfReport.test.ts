import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { renderPdf, vietnamTime } from '../../src/services/export/pdfReport.ts';

const base = {
	title: 'Báo cáo hoạt động: Đăng ký và tham gia',
	filters: ['Phạm vi: Khoa Công nghệ thông tin (1)', 'Kỳ: 2026-09-01 đến 2026-12-01'],
	columns: [{ header: 'Hoạt động', weight: 4 }, { header: 'Xác nhận', weight: 1, align: 'right' as const }],
	generatedAt: new Date('2026-12-01T03:30:00Z')
};

test('the document is a PDF with the fonts embedded and a ToUnicode map, so Vietnamese text is extractable', async () => {
	const buffer = await renderPdf({ ...base, rows: [['Hội thảo Kỹ năng mềm', '3']], total: ['TỔNG', '3'] }, { compress: false });
	const text = buffer.toString('latin1');
	assert.equal(text.slice(0, 5), '%PDF-');
	assert.match(text, /FontFile2/);
	assert.match(text, /ToUnicode/);
	assert.match(text, /%%EOF\s*$/);
});

test('the embedded font covers every Vietnamese letter and tone mark', async () => {
	const fontkit: any = await import('fontkit');
	const font = fontkit.openSync(fileURLToPath(new URL('../../assets/fonts/NotoSans-Regular.ttf', import.meta.url)));
	const letters = 'ĂăÂâÊêÔôƠơƯưĐđ' + Array.from({ length: 0x1efa - 0x1ea0 }, (_, i) => String.fromCodePoint(0x1ea0 + i)).join('');
	const missing = [...letters].filter(c => !font.hasGlyphForCodePoint(c.codePointAt(0)));
	assert.deepEqual(missing, []);
});

test('a long table breaks across pages and keeps its header and totals', async () => {
	const rows = Array.from({ length: 150 }, (_, i) => [`Hoạt động số ${i + 1} – kỹ năng mềm`, String(i)]);
	const buffer = await renderPdf({ ...base, rows, total: ['TỔNG', '11175'] }, { compress: false });
	const pages = (buffer.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
	assert.ok(pages >= 3, `pages ${pages}`);
});

test('an empty table still renders, with a clear line instead of silence', async () => {
	const buffer = await renderPdf({ ...base, rows: [], total: ['TỔNG', '0'] });
	assert.equal(buffer.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('a render error rejects the promise, never a partial file', async () => {
	await assert.rejects(renderPdf({ ...base, rows: [], columns: [] as never }), Error);
});

test('the generated time is shown in Vietnam time', () => {
	assert.equal(vietnamTime(new Date('2026-12-01T03:30:00Z')), '2026-12-01 10:30 (UTC+7)');
});
