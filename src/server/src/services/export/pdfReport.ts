import PDFDocument from 'pdfkit';

// The PDF of a report export (UC-20 A6, FR-054): A4, a title, the filters, the time it was generated, a table with a repeated header and
// a totals row, page numbers. Fonts are Noto Sans (SIL OFL 1.1) embedded from src/server/assets/fonts so Vietnamese text is correct. No images,
// no remote resources, the signed-in manager's name is not printed, and the document metadata holds the title only.

const FONT_REGULAR = new URL('../../../assets/fonts/NotoSans-Regular.ttf', import.meta.url);
const FONT_BOLD = new URL('../../../assets/fonts/NotoSans-Bold.ttf', import.meta.url);

export interface PdfColumn {
	header: string,
	/** Relative width; the table fills the page. */
	weight: number,
	align?: 'left' | 'right'
}

export interface PdfReportInput {
	title: string,
	/** One line per filter: "Scope: Department", "Period: 2026-09-01 to 2026-12-01". */
	filters: string[],
	columns: PdfColumn[],
	rows: string[][],
	total?: string[],
	generatedAt?: Date,
	emptyMessage?: string,
	pageLabel?: (page: number, total: number) => string,
	textFeatures?: Record<string, boolean>
}

const fileOf = (u: URL) => decodeURIComponent(u.pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** The generated time in Vietnam time, for the header of the document. */
export function vietnamTime(d: Date): string {
	return `${new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')} (UTC+7)`;
}

/**
 * Builds the whole document in memory and resolves with its bytes; any failure (a missing font, a render error) rejects, so the caller
 * can answer with an error and never with a partial file (FR-055).
 */
export function renderPdf(input: PdfReportInput, options: { compress?: boolean } = {}): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		try {
			const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: input.title }, font: fileOf(FONT_REGULAR), compress: options.compress ?? true });
			doc.registerFont('regular', fileOf(FONT_REGULAR));
			doc.registerFont('bold', fileOf(FONT_BOLD));
			const chunks: Buffer[] = [];
			doc.on('data', (c: Buffer) => chunks.push(c));
			doc.on('error', reject);
			doc.on('end', () => resolve(Buffer.concat(chunks)));

			const left = doc.page.margins.left;
			const width = doc.page.width - left - doc.page.margins.right;
			const bottom = () => doc.page.height - doc.page.margins.bottom - 16;
			const total = input.columns.reduce((s, c) => s + c.weight, 0);
			const widths = input.columns.map(c => (c.weight / total) * width);
			// PDFKit forwards feature maps to Fontkit. Its types only declare feature arrays.
			const features = input.textFeatures as PDFKit.Mixins.TextOptions['features'];

			doc.font('bold').fontSize(16).text(input.title, left, doc.y, { width, features });
			doc.moveDown(0.4).font('regular').fontSize(10);
			for (const line of input.filters) doc.text(line, { width, features });
			if (input.generatedAt) doc.text(`Generated: ${vietnamTime(input.generatedAt)}`, { width });
			doc.moveDown(0.8);

			const drawRow = (cells: string[], bold: boolean) => {
				doc.font(bold ? 'bold' : 'regular').fontSize(9);
				const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i]! - 8, features }))) + 8;
				if (doc.y + height > bottom()) {
					doc.addPage();
					drawHeader();
					doc.font(bold ? 'bold' : 'regular').fontSize(9);
				}
				const top = doc.y;
				let x = left;
				cells.forEach((cell, i) => {
					doc.text(cell, x + 4, top + 4, { width: widths[i]! - 8, align: input.columns[i]!.align ?? 'left', features });
					x += widths[i]!;
				});
				doc.moveTo(left, top + height).lineTo(left + width, top + height).strokeColor('#cccccc').lineWidth(0.5).stroke();
				doc.y = top + height;
			};
			const drawHeader = () => drawRow(input.columns.map(c => c.header), true);

			drawHeader();
			if (input.rows.length === 0) {
				if (input.emptyMessage) doc.moveDown(0.5).font('regular').text(input.emptyMessage, left + 4, doc.y, { width: width - 8, features });
				else drawRow(['No data for this period', ...input.columns.slice(1).map(() => '')], false);
			}
			for (const row of input.rows) drawRow(row, false);
			if (input.total) drawRow(input.total, true);

			const range = doc.bufferedPageRange();
			for (let i = 0; i < range.count; i++) {
				doc.switchToPage(range.start + i);
				// the footer sits inside the bottom margin; without this pdfkit would start a new page for it
				doc.page.margins.bottom = 0;
				const label = input.pageLabel?.(i + 1, range.count) ?? `Page ${i + 1} of ${range.count}`;
				doc.font('regular').fontSize(8).text(label, left, doc.page.height - 30, { width, align: 'center', lineBreak: false });
			}
			doc.end();
		} catch (err) {
			reject(err);
		}
	});
}
