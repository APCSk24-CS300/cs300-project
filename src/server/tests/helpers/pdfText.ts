// Reads the text back out of a PDF made by pdfkit (embedded TrueType subsets with a ToUnicode map), so a test can compare the figures of an
// exported PDF with the screen. Not a general PDF reader: it handles what `renderPdf` writes (Flate streams, Tf and TJ).
import { inflateSync } from 'node:zlib';

interface PdfObject { dict: string, stream: Buffer | null }

function objects(pdf: Buffer): Map<number, PdfObject> {
	const text = pdf.toString('latin1');
	const out = new Map<number, PdfObject>();
	for (const m of text.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) {
		const body = m[2]!;
		const at = body.indexOf('stream\n');
		if (at < 0) {
			out.set(Number(m[1]), { dict: body, stream: null });
			continue;
		}
		const dict = body.slice(0, at);
		const raw = Buffer.from(body.slice(at + 7, body.lastIndexOf('\nendstream')), 'latin1');
		out.set(Number(m[1]), { dict, stream: dict.includes('/FlateDecode') ? inflateSync(raw) : raw });
	}
	return out;
}

const fromUtf16 = (hex: string): string => (hex.match(/.{4}/g) ?? []).map(h => String.fromCharCode(parseInt(h, 16))).join('');

/** glyph id → text, from a ToUnicode CMap. */
function cmapOf(source: string): Map<number, string> {
	const map = new Map<number, string>();
	for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
		for (const line of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[\s\S]*?\]|<[0-9a-fA-F]+>)/g)) {
			const from = parseInt(line[1]!, 16);
			const to = parseInt(line[2]!, 16);
			if (line[3]!.startsWith('[')) {
				const items = [...line[3]!.matchAll(/<([0-9a-fA-F ]*)>/g)].map(x => x[1]!.replace(/ /g, '')); // a ligature lists several codes, spaced
				items.forEach((hex, i) => map.set(from + i, fromUtf16(hex)));
			} else {
				const start = parseInt(line[3]!.slice(1, -1), 16);
				for (let g = from; g <= to; g++) map.set(g, String.fromCharCode(start + g - from));
			}
		}
	}
	for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
		for (const line of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(line[1]!, 16), fromUtf16(line[2]!));
	}
	return map;
}

/** The text runs of a pdfkit document, page by page, in drawing order. */
export function pdfTextRuns(pdf: Buffer): string[] {
	const all = objects(pdf);
	const fonts = new Map<string, Map<number, string>>();
	for (const obj of all.values()) {
		for (const res of obj.dict.matchAll(/\/Font\s*<<([\s\S]*?)>>/g)) {
			for (const ref of res[1]!.matchAll(/\/(F\d+)\s+(\d+) 0 R/g)) {
				const toUnicode = /\/ToUnicode\s+(\d+) 0 R/.exec(all.get(Number(ref[2]))?.dict ?? '');
				const stream = toUnicode ? all.get(Number(toUnicode[1]))?.stream : null;
				if (stream) fonts.set(ref[1]!, cmapOf(stream.toString('latin1')));
			}
		}
	}
	const runs: string[] = [];
	for (const obj of all.values()) {
		const content = obj.stream?.toString('latin1');
		if (!content || !/\bBT\b/.test(content) || content.includes('beginbfrange')) continue;
		let font = '';
		for (const op of content.matchAll(/\/(F\d+)\s+[\d.]+\s+Tf|\[([\s\S]*?)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g)) {
			if (op[1]) { font = op[1]; continue; }
			const hexes = op[3] ? [op[3]] : [...op[2]!.matchAll(/<([0-9a-fA-F]+)>/g)].map(x => x[1]!);
			const map = fonts.get(font);
			runs.push(hexes.join('').match(/.{4}/g)!.map(h => map?.get(parseInt(h, 16)) ?? '?').join(''));
		}
	}
	return runs;
}

/** All text of the document with white space removed, so that a wrapped cell or a spaced run still matches. */
export const pdfSquashed = (pdf: Buffer): string => pdfTextRuns(pdf).join('').replace(/\s+/g, '');
